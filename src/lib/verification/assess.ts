import { normaliseAbn } from "@/lib/abn/format";
import { compareNames, nameSimilarity, normaliseName } from "@/lib/abn/name-match";
import type {
  Organisation,
  VerificationAiAssessment,
  VerificationAiFieldMatch,
  VerificationAiRecommendation,
  VerificationEvidenceFile,
  VerificationMethod,
  VerificationSubmission,
} from "@/lib/domain/types";

export interface AssessInput {
  org: Pick<Organisation, "name" | "legalName" | "tradingName" | "workplaces" | "verification" | "abn">;
  method: VerificationMethod;
  evidence: VerificationEvidenceFile[];
  domainEmailVerified: boolean;
  officerName?: string;
  accountOwnerName?: string;
  now?: Date;
}

function addressOverlap(a: string, b: string): number {
  const ta = new Set(normaliseName(a).split(" ").filter((t) => t.length > 1));
  const tb = new Set(normaliseName(b).split(" ").filter((t) => t.length > 1));
  if (!ta.size || !tb.size) return 0;
  const shared = [...ta].filter((t) => tb.has(t)).length;
  return shared / Math.max(ta.size, tb.size);
}

function bestOrgNames(org: AssessInput["org"]): string[] {
  return [org.legalName, org.name, org.tradingName, org.verification?.confirmedName, ...(org.verification?.abr?.businessNames ?? [])].filter(
    (n): n is string => !!n?.trim(),
  );
}

function expectedAbn(org: AssessInput["org"]): string | undefined {
  return org.abn ?? org.verification?.checkedAbn;
}

/**
 * Deterministic demo “AI” scorer: compares declared document fields to ABR / org details.
 * Never returns approve on weak evidence. Dual-signal auto-verify is applied by the caller.
 */
export function assessVerificationEvidence(input: AssessInput): VerificationAiAssessment {
  const now = (input.now ?? new Date()).toISOString();
  const fields: VerificationAiFieldMatch[] = [];
  const checklist: string[] = [];
  const names = bestOrgNames(input.org);
  const abn = expectedAbn(input.org);
  const workplaces = (input.org.workplaces ?? []).map((w) => w.label).join(" ");

  if (input.method === "manual_review") {
    return {
      score: 40,
      recommendation: "need_more_info",
      fields: [{ field: "method", status: "partial", detail: "Manual review requested — a Matchbase reviewer will follow up." }],
      summary: "You've asked for a Matchbase review. Keep drafts only until a reviewer finishes.",
      checklist: ["Watch for an email from Matchbase Support", "Have ASIC or bank proof ready if asked"],
      assessedAt: now,
    };
  }

  if (input.method === "domain_email") {
    fields.push({
      field: "domain_email",
      status: input.domainEmailVerified ? "matched" : "missing",
      detail: input.domainEmailVerified ? "Company-domain email verified with a one-time code." : "Verify a company-domain email to strengthen this submission.",
    });
    if (!input.domainEmailVerified) checklist.push("Complete the company work email code");
    const score = input.domainEmailVerified ? 55 : 20;
    return {
      score,
      recommendation: input.domainEmailVerified ? "need_more_info" : "need_more_info",
      fields,
      summary: input.domainEmailVerified
        ? "Email verified. Upload matching business documents as a second signal to finish Fully verify."
        : "Company email not verified yet.",
      checklist: checklist.length ? checklist : ["Upload ASIC or bank proof that matches your ABN"],
      assessedAt: now,
    };
  }

  if (!input.evidence.length) {
    checklist.push("Upload at least one accepted business document");
    return {
      score: 10,
      recommendation: "need_more_info",
      fields: [{ field: "documents", status: "missing", detail: "No documents were uploaded." }],
      summary: "We need supporting documents before we can assess your business.",
      checklist,
      assessedAt: now,
    };
  }

  let nameHits = 0;
  let abnHits = 0;
  let addressHits = 0;
  let weakDocs = 0;

  for (const doc of input.evidence) {
    if (doc.docType === "ato_correspondence" && !doc.declaredAbn && !doc.declaredName) {
      weakDocs += 1;
      fields.push({ field: doc.fileName, status: "mismatch", detail: "ATO/ABR-style files need a declared name and ABN — public ABR printouts alone are not enough." });
      continue;
    }

    const declaredName = doc.declaredName?.trim() ?? "";
    if (declaredName && names.length) {
      const best = Math.max(...names.map((n) => Math.max(nameSimilarity(normaliseName(declaredName), normaliseName(n)), compareNames(declaredName, n) === "none" ? 0 : 0.85)));
      if (best >= 0.8) {
        nameHits += 1;
        fields.push({ field: `name:${doc.fileName}`, status: "matched", detail: `Document name matches organisation records (~${Math.round(best * 100)}%).` });
      } else if (best >= 0.5) {
        fields.push({ field: `name:${doc.fileName}`, status: "partial", detail: `Document name is only partly similar (~${Math.round(best * 100)}%).` });
      } else {
        fields.push({ field: `name:${doc.fileName}`, status: "mismatch", detail: "Document name does not match your organisation or ABR legal name." });
      }
    } else {
      checklist.push(`Add the business name shown on ${doc.fileName}`);
      fields.push({ field: `name:${doc.fileName}`, status: "missing", detail: "No business name declared on this document." });
    }

    const declaredAbn = doc.declaredAbn ? normaliseAbn(doc.declaredAbn) : "";
    if (abn) {
      if (declaredAbn && declaredAbn === normaliseAbn(abn)) {
        abnHits += 1;
        fields.push({ field: `abn:${doc.fileName}`, status: "matched", detail: "ABN on the document matches the checked ABN." });
      } else if (declaredAbn) {
        fields.push({ field: `abn:${doc.fileName}`, status: "mismatch", detail: "ABN on the document does not match the ABN checked at signup." });
      } else {
        checklist.push(`Add the ABN shown on ${doc.fileName}`);
        fields.push({ field: `abn:${doc.fileName}`, status: "missing", detail: "No ABN declared on this document." });
      }
    }

    const declaredAddress = doc.declaredAddress?.trim() ?? "";
    if (declaredAddress && (workplaces || names.length)) {
      const overlap = Math.max(addressOverlap(declaredAddress, workplaces), ...names.map((n) => addressOverlap(declaredAddress, n)));
      if (overlap >= 0.4) {
        addressHits += 1;
        fields.push({ field: `address:${doc.fileName}`, status: "matched", detail: "Address tokens overlap with workplace or registered details." });
      } else if (declaredAddress) {
        fields.push({ field: `address:${doc.fileName}`, status: "partial", detail: "Address only weakly overlaps known workplaces." });
      }
    } else if (input.method === "address_proof") {
      checklist.push("Declare the address printed on your utility bill or lease");
      fields.push({ field: `address:${doc.fileName}`, status: "missing", detail: "Address proof needs a declared street address." });
    }
  }

  if (input.method === "director_identity") {
    if (input.officerName && input.accountOwnerName) {
      const kind = compareNames(input.officerName, input.accountOwnerName);
      fields.push({
        field: "officer",
        status: kind === "none" ? "partial" : "matched",
        detail: kind === "none" ? "Officer name differs from the account owner — a reviewer will confirm authority." : "Officer name aligns with the account owner.",
      });
    } else {
      checklist.push("Name the director or authorised officer and accept the declaration");
      fields.push({ field: "officer", status: "missing", detail: "Director/officer declaration incomplete." });
    }
    if (!input.evidence.some((e) => e.docType === "government_id")) {
      checklist.push("Upload a government-issued photo ID");
    }
  }

  if (input.domainEmailVerified) {
    fields.push({ field: "domain_email", status: "matched", detail: "Company-domain email already verified." });
  }

  const docScore = Math.min(100, nameHits * 30 + abnHits * 30 + addressHits * 15 + (input.domainEmailVerified ? 20 : 0) - weakDocs * 20);
  let recommendation: VerificationAiRecommendation;
  if (weakDocs && nameHits === 0 && abnHits === 0) recommendation = "reject_for_review";
  else if (docScore >= 60 && nameHits >= 1 && abnHits >= 1) recommendation = "approve";
  else if (docScore >= 35) recommendation = "need_more_info";
  else recommendation = "reject_for_review";

  if (recommendation === "approve" && !input.domainEmailVerified) {
    checklist.push("Verify a company-domain work email for dual-signal auto-verify (or wait for a Matchbase reviewer)");
  }
  if (recommendation !== "approve") {
    if (nameHits < 1) checklist.push("Upload a document that clearly shows your legal or trading name");
    if (abnHits < 1 && abn) checklist.push("Upload a document that shows your ABN");
  }

  const summary =
    recommendation === "approve"
      ? `Documents look consistent with your ABR details (score ${docScore}/100).`
      : recommendation === "need_more_info"
        ? `We need clearer proof before Fully verify can finish (score ${docScore}/100).`
        : `Evidence did not match closely enough (score ${docScore}/100). A reviewer can still assess your pack.`;

  return {
    score: Math.max(0, Math.min(100, docScore)),
    recommendation,
    fields,
    summary,
    checklist: [...new Set(checklist)],
    assessedAt: now,
  };
}

/** Dual-signal rule: AI approve + domain email OTP → eligible for business_verified. */
export function dualSignalAutoVerifyEligible(assessment: VerificationAiAssessment, domainEmailVerified: boolean): boolean {
  return assessment.recommendation === "approve" && domainEmailVerified;
}

export function latestSubmission(org: Pick<Organisation, "verification">): VerificationSubmission | undefined {
  const list = org.verification?.submissions ?? [];
  return list.length ? list[list.length - 1] : undefined;
}
