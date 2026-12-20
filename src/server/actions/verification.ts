"use server";

import { z } from "zod";
import { abnHeldByVerifiedOrganisation, verificationStatus } from "@/lib/abn/legitimacy";
import { assessVerificationEvidence, dualSignalAutoVerifyEligible } from "@/lib/verification/assess";
import type {
  Organisation,
  OrganisationVerification,
  VerificationDocType,
  VerificationEvidenceFile,
  VerificationMethod,
  VerificationSubmission,
} from "@/lib/domain/types";
import { consumeVerificationEmailCode, issueVerificationEmailCode } from "@/server/auth/verification-code";
import { requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { loadOrganisationById, saveOrganisationVerification } from "@/server/queries/live-org";
import { audit } from "@/server/services/audit";
import { storeDocument, UploadError } from "@/server/services/storage";
import { newId } from "@/server/util/ids";
import { rateLimit } from "@/server/util/rate-limit";
import { run, UserFacingError, type ActionResult } from "./result";

const methodSchema = z.enum(["domain_email", "business_documents", "director_identity", "address_proof", "manual_review"]);
const docTypeSchema = z.enum([
  "asic_extract",
  "certificate_of_registration",
  "ato_correspondence",
  "bank_letter",
  "utility_bill",
  "commercial_lease",
  "liability_insurance",
  "industry_licence",
  "franchise_agreement",
  "government_id",
]);

function softDomainLooksCorporate(email: string, org: Organisation): boolean {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (!domain || domain.includes("gmail.") || domain.includes("yahoo.") || domain.includes("hotmail.") || domain.includes("outlook.") || domain.includes("icloud.") || domain.endsWith(".demo")) {
    // Allow *.demo in this product's demo personas; block consumer freemail.
    if (domain.endsWith(".demo")) return true;
    return false;
  }
  const slug = org.slug.replace(/-/g, "");
  const tokens = [org.name, org.legalName, org.tradingName, org.verification?.confirmedName]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 2);
  if (tokens.some((t) => domain.includes(t))) return true;
  if (slug.length >= 4 && domain.includes(slug.slice(0, Math.min(8, slug.length)))) return true;
  // Soft pass: non-freemail corporate-looking domain is acceptable for demo.
  return domain.includes(".com") || domain.includes(".com.au") || domain.includes(".net") || domain.includes(".org");
}

function baseVerification(org: Organisation, now: string): OrganisationVerification {
  return (
    org.verification ?? {
      status: "unverified",
      source: "manual",
      checkedAt: now,
      identityCheck: { status: "not_started" },
      authorityCheck: { status: "not_started" },
    }
  );
}

/** Send a demo OTP to a company-domain work email for Fully verify. */
export async function sendFullyVerifyEmailCode(emailRaw: string): Promise<ActionResult<{ demoCode?: string }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (!rateLimit(`fully-verify-email:${ctx.org.id}`, 8, 10 * 60_000).ok) throw new UserFacingError("Too many codes requested. Please wait a few minutes.");
    const email = emailRaw.trim().toLowerCase();
    if (!z.string().email().safeParse(email).success) throw new UserFacingError("Enter a valid work email address.");
    if (!softDomainLooksCorporate(email, ctx.org)) {
      throw new UserFacingError("Use a company-domain work email (not a personal Gmail/Yahoo/Hotmail address).");
    }
    const code = issueVerificationEmailCode(ctx.org.id, email);
    return { demoCode: code };
  });
}

/** Confirm the company-domain OTP and record domainEmailVerifiedAt. */
export async function confirmFullyVerifyEmailCode(emailRaw: string, codeRaw: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer();
    const email = emailRaw.trim().toLowerCase();
    const code = codeRaw.replace(/\s/g, "");
    const result = consumeVerificationEmailCode(ctx.org.id, email, code);
    if (result === "ok") {
      const org = dataMode() === "supabase" ? await loadOrganisationById(ctx.org.id) : db().organisations.find((o) => o.id === ctx.org.id);
      if (!org) throw new UserFacingError("Organisation not found.");
      const now = new Date().toISOString();
      const v = baseVerification(org, now);
      org.verification = {
        ...v,
        domainEmail: email,
        domainEmailVerifiedAt: now,
        authorityCheck: { status: v.authorityCheck?.status === "passed" ? "passed" : "pending", method: "domain_email", updatedAt: now },
      };
      audit({ orgId: org.id, actorId: ctx.user.id, action: "organisation.verification_email_confirmed", targetType: "organisation", targetId: org.id, detail: email });
      if (dataMode() === "supabase") await saveOrganisationVerification(org);
      else commit();
      return undefined;
    }
    const messages = {
      mismatch: "That code doesn't match.",
      expired: "That code has expired. Request a new one.",
      missing: "Request a verification code for this email first.",
      locked: "Too many incorrect attempts. Request a new code.",
    } as const;
    throw new UserFacingError(messages[result]);
  });
}

const evidenceItemSchema = z.object({
  docType: docTypeSchema,
  fileName: z.string().min(1).max(120),
  storageKey: z.string().max(200).optional(),
  mimeType: z.string().max(80).optional(),
  sizeBytes: z.number().int().min(0).max(5_000_000).optional(),
  declaredName: z.string().max(120).optional(),
  declaredAbn: z.string().max(20).optional(),
  declaredAddress: z.string().max(200).optional(),
});

/** Submit a Fully-verify pack, run AI assessment, maybe dual-signal auto-verify. */
export async function submitFullyVerifyPack(input: {
  method: VerificationMethod;
  evidence?: z.input<typeof evidenceItemSchema>[];
  officerName?: string;
  declarationAccepted?: boolean;
  note?: string;
}): Promise<ActionResult<{ recommendation: string; autoVerified: boolean }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (!rateLimit(`fully-verify-submit:${ctx.org.id}`, 12, 60 * 60_000).ok) throw new UserFacingError("Too many verification submissions. Please wait before trying again.");
    const method = methodSchema.parse(input.method);
    const status = verificationStatus(ctx.org);
    if (status === "business_verified") throw new UserFacingError("This organisation is already fully verified.");
    if (status === "restricted") throw new UserFacingError("This account is restricted. Contact Matchbase Support.");

    const org = dataMode() === "supabase" ? await loadOrganisationById(ctx.org.id) : db().organisations.find((o) => o.id === ctx.org.id);
    if (!org) throw new UserFacingError("Organisation not found.");
    const now = new Date().toISOString();
    const evidenceParsed = z.array(evidenceItemSchema).max(8).parse(input.evidence ?? []);
    const evidence: VerificationEvidenceFile[] = evidenceParsed.map((e) => ({
      id: newId("vev"),
      docType: e.docType as VerificationDocType,
      fileName: e.fileName,
      storageKey: e.storageKey,
      mimeType: e.mimeType,
      sizeBytes: e.sizeBytes,
      declaredName: e.declaredName?.trim() || undefined,
      declaredAbn: e.declaredAbn?.trim() || undefined,
      declaredAddress: e.declaredAddress?.trim() || undefined,
    }));

    if (method === "director_identity" && !input.declarationAccepted) {
      throw new UserFacingError("Accept the declaration that you are authorised to represent this business.");
    }
    if ((method === "business_documents" || method === "address_proof" || method === "director_identity") && evidence.length === 0) {
      throw new UserFacingError("Upload at least one document, or choose another verification method.");
    }

    const domainEmailVerified = !!org.verification?.domainEmailVerifiedAt;
    const assessment = assessVerificationEvidence({
      org,
      method,
      evidence,
      domainEmailVerified,
      officerName: input.officerName,
      accountOwnerName: ctx.user.name,
    });

    const submission: VerificationSubmission = {
      id: newId("vsub"),
      method,
      submittedAt: now,
      submittedBy: ctx.user.id,
      evidence,
      domainEmail: org.verification?.domainEmail,
      declarationAccepted: input.declarationAccepted,
      officerName: input.officerName?.trim() || undefined,
      aiAssessment: assessment,
      note: input.note?.trim() || undefined,
    };

    const prev = baseVerification(org, now);
    const auto = dualSignalAutoVerifyEligible(assessment, domainEmailVerified);

    if (auto) {
      const checkedAbn = org.abn ?? prev.checkedAbn;
      const held = checkedAbn
        ? dataMode() === "supabase"
          ? await getHiringRepo().abnHeldByVerifiedOrganisation(checkedAbn, org.id)
          : abnHeldByVerifiedOrganisation(db().organisations, checkedAbn, org.id)
        : false;
      if (!org.abn && checkedAbn && !held) org.abn = checkedAbn;
      org.verification = {
        ...prev,
        status: "business_verified",
        source: "manual",
        checkedAt: now,
        reason: "Fully verify completed: company-domain email and matching business documents (dual-signal).",
        domainEmailVerifiedAt: prev.domainEmailVerifiedAt,
        domainEmail: prev.domainEmail,
        aiAssessment: assessment,
        submissions: [...(prev.submissions ?? []), submission],
        authorityCheck: { status: "passed", method: "dual_signal_email_docs", updatedAt: now },
        identityCheck:
          method === "director_identity"
            ? { status: "passed", updatedAt: now, note: input.officerName }
            : prev.identityCheck ?? { status: "not_started" },
      };
      audit({
        orgId: org.id,
        actorId: ctx.user.id,
        action: "organisation.verification_auto_verified",
        targetType: "organisation",
        targetId: org.id,
        detail: `dual-signal score ${assessment.score}`,
      });
      if (dataMode() === "supabase") await saveOrganisationVerification(org);
      else commit();
      return { recommendation: assessment.recommendation, autoVerified: true };
    }

    org.verification = {
      ...prev,
      status: "pending_review",
      source: prev.source === "abr" ? "abr" : "manual",
      checkedAt: now,
      reason: assessment.summary,
      aiAssessment: assessment,
      submissions: [...(prev.submissions ?? []), submission],
      authorityCheck: { status: assessment.recommendation === "reject_for_review" ? "manual_review" : "pending", method, updatedAt: now },
      identityCheck:
        method === "director_identity"
          ? { status: "pending", updatedAt: now, note: input.officerName }
          : prev.identityCheck ?? { status: "not_started" },
    };
    audit({
      orgId: org.id,
      actorId: ctx.user.id,
      action: "organisation.verification_submitted",
      targetType: "organisation",
      targetId: org.id,
      detail: `${method}; AI ${assessment.recommendation} (${assessment.score})`,
    });
    if (dataMode() === "supabase") await saveOrganisationVerification(org);
    else commit();
    return { recommendation: assessment.recommendation, autoVerified: false };
  });
}

/** Store a verification PDF/DOCX and return metadata for the client pack. */
export async function uploadFullyVerifyDocument(formData: FormData): Promise<ActionResult<{ storageKey: string; fileName: string; mimeType: string; sizeBytes: number }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (!rateLimit(`fully-verify-upload:${ctx.org.id}`, 20, 60 * 60_000).ok) throw new UserFacingError("Too many uploads. Please wait a few minutes.");
    const file = formData.get("file");
    if (!(file instanceof File)) throw new UserFacingError("Choose a PDF or DOCX file to upload.");
    try {
      const stored = await storeDocument(file, { orgId: ctx.org.id });
      return stored;
    } catch (err) {
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }
  });
}
