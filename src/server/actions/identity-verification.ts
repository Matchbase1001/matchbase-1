"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { requireCandidate } from "@/server/auth/session";
import { env } from "@/config/env";
import { applyIdentityResult, saveIdentityDraft } from "@/server/verification/identity-record";
import { refreshPersonaInquiry, resumePersonaInquiry } from "@/server/verification/persona";
import { getIdentityProvider, type IdentityDocumentKind } from "@/server/verification/providers";
import { persistCandidate } from "@/server/profile/save-candidate";
import { run, UserFacingError, type ActionResult } from "./result";

const documentKind = z.enum(["passport", "drivers_licence", "government_photo_id"]);

const draftSchema = z.object({
  country: z.string().trim().min(2).max(8).optional(),
  documentKind: documentKind.optional(),
  consent: z.boolean().optional(),
});

export async function saveIdentityJourney(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = draftSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError("Choose a country before continuing.");
    if (candidate.identityVerification?.status === "verified") return undefined;
    saveIdentityDraft(candidate, parsed.data);
    await persistCandidate(candidate);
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
    const provider = getIdentityProvider();
    const capabilities = provider.capabilities();
    if (!capabilities.configured) throw new UserFacingError(capabilities.blocker);
    if (record.status === "processing" && record.providerRef && provider.id === "persona" && env.PERSONA_API_KEY && env.PERSONA_TEMPLATE_ID && env.PERSONA_WEBHOOK_SECRET) {
      const config = { apiKey: env.PERSONA_API_KEY, templateId: env.PERSONA_TEMPLATE_ID, webhookSecret: env.PERSONA_WEBHOOK_SECRET };
      const refreshed = await refreshPersonaInquiry(config, record.providerRef);
      if (refreshed.status === "passed" || refreshed.status === "failed") {
        applyIdentityResult(candidate, provider.id, refreshed);
        await persistCandidate(candidate);
        throw new UserFacingError(refreshed.status === "passed" ? "Persona has already approved this check." : refreshed.status === "failed" ? refreshed.reason : "Persona did not approve this check.");
      }
      if (refreshed.status === "pending") {
        const resumed = await resumePersonaInquiry(config, record.providerRef);
        if (resumed.status === "pending" && resumed.hostedUrl) return { url: resumed.hostedUrl };
        throw new UserFacingError(resumed.status === "failed" || resumed.status === "unavailable" ? resumed.reason : "Persona did not return a capture link.");
      }
    }
    const headerList = await headers();
    const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
    const proto = headerList.get("x-forwarded-proto") ?? "http";
    const redirectUri = host ? `${proto}://${host}/candidate/verify/identity` : undefined;
    const started = await provider.startCheck({
      userId: user.id,
      fullName: candidate.fullName,
      email: candidate.email,
      country: record.country,
      documentKind: record.documentKind as IdentityDocumentKind,
      redirectUri,
    });
    if (started.status !== "pending" || !started.hostedUrl) {
      applyIdentityResult(candidate, provider.id, started.status === "pending" ? { status: "unavailable", reason: "The provider did not return a capture link." } : started);
      throw new UserFacingError(started.status === "failed" || started.status === "unavailable" ? started.reason : "The provider did not return a capture link.");
    }
    const now = new Date().toISOString();
    candidate.identityVerification = {
      ...record,
      status: "processing",
      providerId: provider.id,
      providerRef: started.providerRef,
      note: "Persona has the check. Matchbase is waiting for Persona to approve it.",
      updatedAt: now,
    };
    candidate.profileUpdatedAt = now;
    await persistCandidate(candidate);
    return { url: started.hostedUrl };
  });
}

export async function refreshIdentityVerification(): Promise<ActionResult<{ status: string }>> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    const record = candidate.identityVerification;
    const provider = getIdentityProvider();
    if (!provider.capabilities().configured) throw new UserFacingError(provider.capabilities().blocker);
    if (!record?.providerRef || provider.id !== "persona" || !env.PERSONA_API_KEY || !env.PERSONA_TEMPLATE_ID || !env.PERSONA_WEBHOOK_SECRET) {
      throw new UserFacingError("There is no identity check to refresh.");
    }
    const result = await refreshPersonaInquiry(
      { apiKey: env.PERSONA_API_KEY, templateId: env.PERSONA_TEMPLATE_ID, webhookSecret: env.PERSONA_WEBHOOK_SECRET },
      record.providerRef,
    );
    if (result.referenceId && result.referenceId !== user.id) throw new UserFacingError("This identity check does not belong to your account.");
    applyIdentityResult(candidate, provider.id, result);
    await persistCandidate(candidate);
    return { status: candidate.identityVerification?.status ?? "unavailable" };
  });
}

export async function cancelIdentityJourney(): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    if (candidate.identityVerification?.status === "verified") throw new UserFacingError("A verified identity check cannot be cancelled here.");
    if (candidate.identityVerification?.status === "processing") {
      throw new UserFacingError("Persona already has this check. Wait for the result, or contact support to close it. Cancelling here would not delete it at Persona.");
    }
    candidate.identityVerification = undefined;
    candidate.profileUpdatedAt = new Date().toISOString();
    await persistCandidate(candidate);
    return undefined;
  });
}
