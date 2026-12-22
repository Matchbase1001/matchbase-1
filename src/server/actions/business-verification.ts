"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import type { AbnLookup } from "@/lib/abn/types";
import { abnFormatError, formatAbn } from "@/lib/abn/format";
import { verificationStatus } from "@/lib/abn/legitimacy";
import type { BusinessVerificationApplication, Organisation, OrganisationAccessRequest } from "@/lib/domain/types";
import {
  ACCESS_ROLES,
  ABN_IS_NOT_AUTHORITY,
  authorityNote,
  authorityPathway,
  canDecideAccessRequest,
  canSubmitApplication,
  SUBMISSION_STATUS,
  relationshipOptions,
} from "@/lib/verification/business";
import { env } from "@/config/env";
import { requireEmployer } from "@/server/auth/session";
import { createAbrClient, lookupAbn } from "@/server/abr/client";
import { dataMode, getHiringRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { loadOrganisationById, saveOrganisationVerification } from "@/server/queries/live-org";
import { audit, notify } from "@/server/services/audit";
import { getIdentityProvider } from "@/server/verification/providers";
import { newId } from "@/server/util/ids";
import { rateLimit } from "@/server/util/rate-limit";
import { run, UserFacingError, type ActionResult } from "./result";

const WINDOW_MS = 10 * 60 * 1000;

const personSchema = z.object({
  legalName: z.string().trim().min(2, "Enter your full legal name.").max(120),
  title: z.string().trim().min(2, "Enter your position.").max(80),
  workEmail: z.string().trim().email("Enter a work email address.").max(120),
  phone: z.string().trim().min(6, "Enter a contact phone number.").max(30),
  relationship: z.enum(["owner", "director", "sole_trader", "manager", "hr", "authorised_representative", "other"]),
});

async function liveOrg(orgId: string): Promise<Organisation> {
  const org = dataMode() === "supabase" ? await loadOrganisationById(orgId) : db().organisations.find((item) => item.id === orgId);
  if (!org) throw new UserFacingError("That organisation no longer exists.");
  return org;
}

async function persistOrg(org: Organisation) {
  if (dataMode() === "supabase") await saveOrganisationVerification(org);
  else commit();
}

/** The ABN confirmed at signup. Verify does not ask for it again. */
function businessFromSignup(org: Organisation): BusinessVerificationApplication["business"] | undefined {
  const abr = org.verification?.abr;
  const abn = org.verification?.checkedAbn;
  if (!abn || abr?.result !== "active") return undefined;
  return {
    abn,
    tradingName: org.tradingName ?? "",
    address: "",
    confirmed: true,
    lookupResult: "active",
    legalName: abr.legalName ?? org.legalName,
    entityType: abr.entityType,
    abnStatus: abr.abnStatus,
    businessNames: abr.businessNames,
  };
}

function ensureApplication(org: Organisation): BusinessVerificationApplication {
  org.verification ??= {
    status: verificationStatus(org),
    source: "manual",
    checkedAt: new Date().toISOString(),
  };
  org.verification.application ??= { step: 2, updatedAt: new Date().toISOString() };
  const application = org.verification.application;
  if (!application.business?.confirmed || application.business.lookupResult !== "active") {
    const business = businessFromSignup(org);
    if (business) application.business = { ...business, address: application.business?.address ?? "" };
  }
  return application;
}

function touch(application: BusinessVerificationApplication, step: BusinessVerificationApplication["step"]) {
  application.step = step;
  application.updatedAt = new Date().toISOString();
}

function abnOf(lookup: AbnLookup) {
  return lookup.result === "active" || lookup.result === "inactive" ? lookup.record.abn : lookup.abn;
}

async function verifiedOrgForAbn(abn: string, exceptOrgId: string) {
  if (dataMode() === "supabase") {
    const held = await getHiringRepo().abnHeldByVerifiedOrganisation(abn, exceptOrgId);
    return held ? { id: "held", name: "another verified organisation" } : undefined;
  }
  return db().organisations.find((org) => org.id !== exceptOrgId && org.abn === abn && verificationStatus(org) === "business_verified");
}

async function clientIp() {
  return (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/** Live ABR lookup. A missing GUID is unavailable — it is not a successful check. */
export async function lookupBusinessAbn(abn: string): Promise<ActionResult<{ lookup: Awaited<ReturnType<typeof lookupAbn>>; heldBy?: { id: string; name: string } }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (ctx.org.suspendedAt) throw new UserFacingError("This employer account is suspended. Verification is paused.");
    const format = abnFormatError(abn);
    if (format) throw new UserFacingError(format);
    const ip = await clientIp();
    if (!rateLimit(`business-abn:${ctx.user.id}:${ip}`, 20, WINDOW_MS).ok) {
      throw new UserFacingError("Too many ABN checks. Wait a few minutes and try again.");
    }
    const lookup = await lookupAbn(abn, createAbrClient(env.ABR_GUID));
    const held = lookup.result === "active" ? await verifiedOrgForAbn(lookup.record.abn, ctx.org.id) : undefined;
    return { lookup, heldBy: held ? { id: held.id, name: held.name } : undefined };
  });
}

export async function saveBusinessDetails(input: { abn: string; tradingName: string; address: string; confirmed: boolean }): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (ctx.org.suspendedAt) throw new UserFacingError("This employer account is suspended. Verification is paused.");
    const tradingName = input.tradingName.trim().slice(0, 120);
    const address = input.address.trim().slice(0, 200);
    const lookup = await lookupAbn(input.abn, createAbrClient(env.ABR_GUID));
    const org = await liveOrg(ctx.org.id);
    const application = ensureApplication(org);
    const base = {
      abn: abnOf(lookup),
      tradingName,
      address,
      confirmed: false,
      lookupResult: lookup.result,
      unavailableReason: lookup.result === "unavailable" ? lookup.reason : undefined,
    };
    if (lookup.result !== "active") {
      application.business = base;
      touch(application, 1);
      org.verification!.checkedAbn = lookup.result === "format_invalid" ? undefined : abnOf(lookup);
      if (lookup.result === "not_found") org.verification!.abr = { result: "not_found" };
      if (lookup.result === "unavailable") org.verification!.abr = { result: "unavailable" };
      if (lookup.result === "inactive") {
        org.verification!.abr = {
          result: "inactive",
          legalName: lookup.record.legalName,
          entityType: lookup.record.entityType,
          abnStatus: lookup.record.abnStatus,
          businessNames: lookup.record.businessNames,
        };
        org.verification!.reason = `ABN ${formatAbn(lookup.record.abn)} is ${lookup.record.abnStatus}. An inactive ABN cannot be verified.`;
      }
      await persistOrg(org);
      throw new UserFacingError(
        lookup.result === "inactive"
          ? `This ABN is ${lookup.record.abnStatus}. Matchbase does not verify inactive or cancelled ABNs.`
          : lookup.result === "not_found"
            ? "The Australian Business Register has no record for that ABN."
            : lookup.result === "unavailable"
              ? "The Australian Business Register is not available. Add ABR_GUID on the server (register a free GUID at abr.business.gov.au) and try again. This was not treated as a successful lookup."
              : "That ABN is not valid.",
      );
    }
    if (!input.confirmed) throw new UserFacingError("Confirm that the registered business details are yours before continuing.");
    application.business = {
      ...base,
      confirmed: true,
      lookupResult: "active",
      legalName: lookup.record.legalName,
      entityType: lookup.record.entityType,
      abnStatus: lookup.record.abnStatus,
      businessNames: lookup.record.businessNames,
      gst: lookup.record.gst,
      registeredFrom: lookup.record.registeredFrom,
    };
    touch(application, 2);
    const status = verificationStatus(org);
    org.verification = {
      ...org.verification!,
      status: status === "business_verified" || status === "pending_review" ? status : "abn_validated",
      source: "abr",
      checkedAt: new Date().toISOString(),
      checkedAbn: lookup.record.abn,
      confirmedName: lookup.record.legalName,
      reason: ABN_IS_NOT_AUTHORITY,
      abr: {
        result: "active",
        legalName: lookup.record.legalName,
        entityType: lookup.record.entityType,
        abnStatus: lookup.record.abnStatus,
        businessNames: lookup.record.businessNames,
      },
      application,
    };
    if (tradingName) org.tradingName = tradingName;
    audit({
      orgId: org.id,
      actorId: ctx.user.id,
      action: "organisation.abn_checked",
      targetType: "organisation",
      targetId: org.id,
      detail: `ABR active ${formatAbn(lookup.record.abn)} ${lookup.record.legalName}. Authority is not established.`,
    });
    await persistOrg(org);
    revalidatePath("/employer/verification");
    return undefined;
  });
}

export async function savePersonDetails(input: z.input<typeof personSchema>): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer();
    const parsed = personSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check your details.");
    const org = await liveOrg(ctx.org.id);
    const application = ensureApplication(org);
    if (!application.business?.confirmed) throw new UserFacingError("This account has no ABN confirmed at signup, so verification cannot continue.");
    const allowed = relationshipOptions(application.business.entityType);
    if (!allowed.includes(parsed.data.relationship)) throw new UserFacingError("That relationship does not apply to this type of business.");
    application.person = parsed.data;
    touch(application, 3);
    await persistOrg(org);
    revalidatePath("/employer/verification");
    return undefined;
  });
}

/** Starts a real identity check. An unconfigured provider stays unavailable and is not a pass. */
export async function startBusinessIdentity(): Promise<ActionResult<{ status: string; note: string }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    const org = await liveOrg(ctx.org.id);
    const application = ensureApplication(org);
    if (!application.person) throw new UserFacingError("Add your personal details before the identity check.");
    const provider = getIdentityProvider();
    const capabilities = provider.capabilities();
    const result = capabilities.configured
      ? await provider.startCheck({
          userId: ctx.user.id,
          fullName: application.person.legalName,
          email: application.person.workEmail,
          country: "AU",
        })
      : { status: "unavailable" as const, reason: capabilities.blocker };
    const status = result.status === "passed" ? "passed" : result.status === "failed" ? "failed" : result.status === "pending" ? "pending" : "unavailable";
    const note =
      result.status === "passed"
        ? "The identity provider confirmed this check."
        : result.status === "failed"
          ? result.reason
          : result.status === "pending"
            ? "The identity provider has the check. Matchbase has not treated it as passed."
            : result.reason;
    application.identity = {
      status,
      providerId: provider.id,
      providerRef: "providerRef" in result ? result.providerRef : undefined,
      note,
      updatedAt: new Date().toISOString(),
    };
    org.verification!.identityCheck = {
      status: status === "passed" ? "passed" : status === "failed" ? "failed" : status === "pending" ? "pending" : "manual_review",
      providerRef: application.identity.providerRef,
      updatedAt: application.identity.updatedAt,
      note,
    };
    touch(application, 4);
    audit({
      orgId: org.id,
      actorId: ctx.user.id,
      action: "organisation.identity_started",
      targetType: "organisation",
      targetId: org.id,
      detail: `${provider.id}: ${status}. ${note}`,
    });
    await persistOrg(org);
    revalidatePath("/employer/verification");
    return { status, note };
  });
}

export async function saveAuthority(evidenceNote: string): Promise<ActionResult<{ pathway: string; note: string }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    const org = await liveOrg(ctx.org.id);
    const application = ensureApplication(org);
    const business = application.business;
    const person = application.person;
    if (!business?.confirmed) throw new UserFacingError("This account has no ABN confirmed at signup, so verification cannot continue.");
    if (!person) throw new UserFacingError("Add your personal details before describing your authority.");
    const note = evidenceNote.trim().slice(0, 1000);
    const held = await verifiedOrgForAbn(business.abn, org.id);
    const pathway = authorityPathway({
      entityType: business.entityType,
      relationship: person.relationship,
      existingVerifiedOrgId: held?.id,
    });
    if (pathway !== "existing_org" && note.length < 8) {
      throw new UserFacingError("Describe your connection to the business in a sentence or two.");
    }
    application.authority = {
      pathway,
      status: "manual_review",
      note: authorityNote(pathway, held?.name),
      existingOrgId: held?.id,
      existingOrgName: held?.name,
      evidenceNote: note || undefined,
    };
    org.verification!.authorityCheck = {
      status: "manual_review",
      method: pathway,
      updatedAt: new Date().toISOString(),
      note: application.authority.note,
    };
    touch(application, 5);
    await persistOrg(org);
    revalidatePath("/employer/verification");
    return { pathway, note: application.authority.note };
  });
}

export async function submitBusinessVerification(): Promise<ActionResult<{ accessRequest: boolean }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (ctx.org.suspendedAt) throw new UserFacingError("This employer account is suspended, so the application cannot be submitted.");
    const org = await liveOrg(ctx.org.id);
    const application = org.verification?.application;
    const held = application?.business?.abn ? await verifiedOrgForAbn(application.business.abn, org.id) : undefined;
    const decision = canSubmitApplication(application, held?.id);
    if (!decision.ok) throw new UserFacingError(decision.error);
    const now = new Date().toISOString();
    application!.submittedAt = now;
    application!.authority = {
      ...application!.authority!,
      pathway: decision.pathway,
      status: "manual_review",
      note: authorityNote(decision.pathway, held?.name),
      existingOrgId: held?.id,
      existingOrgName: held?.name,
    };
    let accessRequest = false;
    if (decision.pathway === "existing_org" && held && dataMode() === "demo") {
      const state = db();
      state.organisationAccessRequests ??= [];
      const open = state.organisationAccessRequests.find(
        (request) => request.targetOrgId === held.id && request.requesterUserId === ctx.user.id && request.status === "pending",
      );
      const request: OrganisationAccessRequest = open ?? {
        id: newId("oar"),
        abn: application!.business!.abn,
        targetOrgId: held.id,
        requesterUserId: ctx.user.id,
        requesterOrgId: org.id,
        relationship: application!.person!.relationship,
        legalName: application!.person!.legalName,
        workEmail: application!.person!.workEmail,
        status: "pending",
        createdAt: now,
      };
      if (!open) state.organisationAccessRequests.push(request);
      application!.authority.accessRequestId = request.id;
      accessRequest = true;
      for (const member of state.members.filter((item) => item.orgId === held.id && (item.role === "owner" || item.role === "admin"))) {
        notify({
          userId: member.userId,
          kind: "system",
          title: "Someone requested access to your organisation",
          body: `${request.legalName} asked to join ${held.name}. Approving adds them as a member. It does not give them ownership.`,
          href: "/employer/verification",
        });
      }
    }
    org.verification = {
      ...org.verification!,
      status: SUBMISSION_STATUS,
      source: "abr",
      checkedAt: now,
      reason: application!.authority.note,
      authorityCheck: { status: "manual_review", method: decision.pathway, updatedAt: now, note: application!.authority.note },
      application: application!,
    };
    audit({
      orgId: org.id,
      actorId: ctx.user.id,
      action: "organisation.verification_submitted",
      targetType: "organisation",
      targetId: org.id,
      detail: accessRequest ? `Access request for ${held?.name}. Not verified.` : "Queued for manual review. Not verified.",
    });
    await persistOrg(org);
    revalidatePath("/employer/verification");
    revalidatePath("/admin/businesses");
    return { accessRequest };
  });
}

export async function decideOrganisationAccess(requestId: string, decision: "approved" | "rejected", role: (typeof ACCESS_ROLES)[number] = "recruiter"): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("team:manage");
    if (dataMode() === "supabase") throw new UserFacingError("Access requests are reviewed from the live organisation record.");
    const state = db();
    const request = (state.organisationAccessRequests ?? []).find((item) => item.id === requestId);
    if (!request || request.status !== "pending") throw new UserFacingError("That access request is no longer open.");
    const allowed = canDecideAccessRequest({
      actorUserId: ctx.user.id,
      actorRole: ctx.member.role,
      actorOrgId: ctx.org.id,
      requesterUserId: request.requesterUserId,
      targetOrgId: request.targetOrgId,
    });
    if (!allowed.ok) throw new UserFacingError(allowed.error);
    if (!ACCESS_ROLES.includes(role)) throw new UserFacingError("Choose administrator, recruiter, or hiring manager. Ownership is not granted from an access request.");
    const now = new Date().toISOString();
    request.status = decision;
    request.decidedBy = ctx.user.id;
    request.decidedAt = now;
    if (decision === "approved") {
      request.grantedRole = role;
      const existing = state.members.find((member) => member.orgId === request.targetOrgId && member.userId === request.requesterUserId);
      if (!existing) {
        state.members.push({
          id: newId("mem"),
          orgId: request.targetOrgId,
          userId: request.requesterUserId,
          role,
          title: request.relationship,
          assignedJobIds: [],
          joinedAt: now,
          legalName: request.legalName,
        });
      }
    }
    audit({
      orgId: request.targetOrgId,
      actorId: ctx.user.id,
      action: decision === "approved" ? "organisation.access_approved" : "organisation.access_rejected",
      targetType: "organisation",
      targetId: request.targetOrgId,
      detail: `${request.legalName} ${decision}${decision === "approved" ? ` as ${role}` : ""}. Ownership was not transferred.`,
    });
    notify({
      userId: request.requesterUserId,
      kind: "system",
      title: decision === "approved" ? "Your access request was approved" : "Your access request was declined",
      body: decision === "approved" ? `You can work in the organisation as ${role.replaceAll("_", " ")}. You are not the owner.` : "An administrator declined the request. The verified organisation was not changed.",
      href: "/employer/verification",
    });
    commit();
    revalidatePath("/employer/verification");
    revalidatePath("/employer/team");
    return undefined;
  });
}

export async function appealVerification(note: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer();
    const text = note.trim();
    if (text.length < 8) throw new UserFacingError("Describe what should be reviewed again.");
    const org = await liveOrg(ctx.org.id);
    if (!org.suspendedAt && verificationStatus(org) !== "restricted") {
      throw new UserFacingError("An appeal is for a suspended or rejected verification.");
    }
    const application = ensureApplication(org);
    application.authority = {
      pathway: application.authority?.pathway ?? "staff",
      status: "manual_review",
      note: text.slice(0, 500),
      evidenceNote: text.slice(0, 1000),
    };
    touch(application, application.step);
    audit({
      orgId: org.id,
      actorId: ctx.user.id,
      action: "organisation.verification_appeal",
      targetType: "organisation",
      targetId: org.id,
      detail: text.slice(0, 240),
    });
    await persistOrg(org);
    revalidatePath("/employer/verification");
    return undefined;
  });
}
