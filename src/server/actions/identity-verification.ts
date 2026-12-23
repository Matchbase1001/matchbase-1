"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { requireCandidate } from "@/server/auth/session";
import { env } from "@/config/env";
import { applyIdentityResult, saveIdentityDraft } from "@/server/verification/identity-record";
import { refreshDiditSession, resumeDiditSession } from "@/server/verification/didit";
import { refreshPersonaInquiry, resumePersonaInquiry } from "@/server/verification/persona";
import { getIdentityProvider, identityProcessorName, type IdentityDocumentKind } from "@/server/verification/providers";
import { persistIdentityVerification } from "@/server/profile/save-candidate";
import { identityIsPaid, identityPaymentRequired, startIdentityCheckout } from "@/server/billing/identity-checkout";
import { run, UserFacingError, type ActionResult } from "./result";

const documentKind = z.enum(["passport", "drivers_licence", "government_photo_id"]);

const draftSchema = z.object({
  country: z.string().trim().min(2).max(8).optional(),
  documentKind: documentKind.optional(),
  consent: z.boolean().optional(),
});

export async function startIdentityPayment(): Promise<ActionResult<{ url: string }>> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    const record = candidate.identityVerification;
    if (record?.status === "verified") throw new UserFacingError("Your identity is already verified.");
    if (!record?.country) throw new UserFacingError("Choose the country that issued your identification.");
    if (!record.documentKind) throw new UserFacingError("Choose the document you intend to use.");
    if (!record.consentAt) throw new UserFacingError("Consent is required before Matchbase can send you to the identity provider.");
    if (identityIsPaid(record)) throw new UserFacingError("This identity check is already paid.");
    return { url: await startIdentityCheckout({ userId: user.id, candidate, email: candidate.email || user.email }) };
  });
}

export async function saveIdentityJourney(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = draftSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError("Choose a country before continuing.");
    if (candidate.identityVerification?.status === "verified") return undefined;
    saveIdentityDraft(candidate, parsed.data);
    await persistIdentityVerification(candidate);
    return undefined;
  });
}

export async function beginIdentityVerification(): Promise<ActionResult<{ url: string }>> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    const record = candidate.identityVerification;
    if (record?.status === "verified") throw new UserFacingError("Your identity is already verified.");
    if (!record?.country) throw new UserFacingError("Choose the country that issued your identification.");
    if (!record.documentKind) throw new UserFacingError("Choose the document you intend to use.");
    if (!record.consentAt) throw new UserFacingError("Consent is required before Matchbase can send you to the identity provider.");
    if (identityPaymentRequired() && !identityIsPaid(record)) {
      throw new UserFacingError("Pay $2.99 AUD before starting the identity check.");
    }
    const provider = getIdentityProvider();
    const capabilities = provider.capabilities();
    if (!capabilities.configured) throw new UserFacingError(capabilities.blocker);
    const headerList = await headers();
    const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
    const proto = headerList.get("x-forwarded-proto") ?? "http";
    const redirectUri = host ? `${proto}://${host}/candidate/verify/identity` : undefined;
    const launch = {
      userId: user.id,
      fullName: candidate.fullName,
      email: candidate.email,
      country: record.country,
      documentKind: record.documentKind as IdentityDocumentKind,
      redirectUri,
    };
    if (record.status === "processing" && record.providerRef) {
      const resumed = await resumeProviderCheck(provider.id, record.providerRef, launch);
      if (resumed.status === "passed" || resumed.status === "failed") {
        applyIdentityResult(candidate, provider.id, resumed);
        await persistIdentityVerification(candidate);
        throw new UserFacingError(resumed.status === "passed" ? `${identityProcessorName(provider.id)} has already approved this check.` : resumed.reason);
      }
      if (resumed.status === "pending" && resumed.hostedUrl) return { url: resumed.hostedUrl };
      if (resumed.status === "unavailable") {
        throw new UserFacingError(resumed.reason);
      }
    }
    const started = await provider.startCheck(launch);
    if (started.status !== "pending" || !started.hostedUrl) {
      applyIdentityResult(candidate, provider.id, started.status === "pending" ? { status: "unavailable", reason: "The provider did not return a capture link." } : started);
      await persistIdentityVerification(candidate);
      throw new UserFacingError(started.status === "failed" || started.status === "unavailable" ? started.reason : "The provider did not return a capture link.");
    }
    const now = new Date().toISOString();
    candidate.identityVerification = {
      ...record,
      status: "processing",
      providerId: provider.id,
      providerRef: started.providerRef,
      note: `${identityProcessorName(provider.id)} has the check. Matchbase is waiting for ${identityProcessorName(provider.id)} to approve it.`,
      updatedAt: now,
    };
    candidate.profileUpdatedAt = now;
    await persistIdentityVerification(candidate);
    return { url: started.hostedUrl };
  });
}

export async function refreshIdentityVerification(): Promise<ActionResult<{ status: string }>> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    const record = candidate.identityVerification;
    const provider = getIdentityProvider();
    if (!provider.capabilities().configured) throw new UserFacingError(provider.capabilities().blocker);
    if (!record?.providerRef) throw new UserFacingError("There is no identity check to refresh.");
    const result = await refreshProviderCheck(provider.id, record.providerRef);
    if (result.referenceId && result.referenceId !== user.id) throw new UserFacingError("This identity check does not belong to your account.");
    applyIdentityResult(candidate, provider.id, result);
    await persistIdentityVerification(candidate);
    return { status: candidate.identityVerification?.status ?? "unavailable" };
  });
}

export async function cancelIdentityJourney(): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const processor = identityProcessorName(candidate.identityVerification?.providerId);
    if (candidate.identityVerification?.status === "verified") throw new UserFacingError("A verified identity check cannot be cancelled here.");
    if (candidate.identityVerification?.status === "processing") {
      throw new UserFacingError(`${processor} already has this check. Wait for the result, or contact support to close it. Cancelling here would not delete it at ${processor}.`);
    }
    const paid = candidate.identityVerification;
    candidate.identityVerification = paid?.paidAt
      ? {
          status: "draft",
          paidAt: paid.paidAt,
          stripeCheckoutSessionId: paid.stripeCheckoutSessionId,
          stripePaymentIntentId: paid.stripePaymentIntentId,
          updatedAt: new Date().toISOString(),
        }
      : undefined;
    candidate.profileUpdatedAt = new Date().toISOString();
    await persistIdentityVerification(candidate);
    return undefined;
  });
}

async function resumeProviderCheck(
  providerId: string,
  providerRef: string,
  input: { userId: string; fullName: string; email: string; country?: string; documentKind?: IdentityDocumentKind; redirectUri?: string },
) {
  if (providerId === "didit" && env.DIDIT_API_KEY && env.DIDIT_WORKFLOW_ID && env.DIDIT_WEBHOOK_SECRET) {
    return resumeDiditSession(
      { apiKey: env.DIDIT_API_KEY, workflowId: env.DIDIT_WORKFLOW_ID, webhookSecret: env.DIDIT_WEBHOOK_SECRET },
      providerRef,
      input,
    );
  }
  if (providerId === "persona" && env.PERSONA_API_KEY && env.PERSONA_TEMPLATE_ID && env.PERSONA_WEBHOOK_SECRET) {
    const config = { apiKey: env.PERSONA_API_KEY, templateId: env.PERSONA_TEMPLATE_ID, webhookSecret: env.PERSONA_WEBHOOK_SECRET };
    const refreshed = await refreshPersonaInquiry(config, providerRef);
    if (refreshed.status !== "pending") return refreshed;
    return resumePersonaInquiry(config, providerRef);
  }
  return { status: "unavailable" as const, reason: "There is no identity check to resume." };
}

async function refreshProviderCheck(providerId: string, providerRef: string) {
  if (providerId === "didit" && env.DIDIT_API_KEY && env.DIDIT_WORKFLOW_ID && env.DIDIT_WEBHOOK_SECRET) {
    const result = await refreshDiditSession(
      { apiKey: env.DIDIT_API_KEY, workflowId: env.DIDIT_WORKFLOW_ID, webhookSecret: env.DIDIT_WEBHOOK_SECRET },
      providerRef,
    );
    return { ...result, referenceId: result.vendorData };
  }
  if (providerId === "persona" && env.PERSONA_API_KEY && env.PERSONA_TEMPLATE_ID && env.PERSONA_WEBHOOK_SECRET) {
    return refreshPersonaInquiry(
      { apiKey: env.PERSONA_API_KEY, templateId: env.PERSONA_TEMPLATE_ID, webhookSecret: env.PERSONA_WEBHOOK_SECRET },
      providerRef,
    );
  }
  throw new UserFacingError("There is no identity check to refresh.");
}
