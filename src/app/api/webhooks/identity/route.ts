import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/config/env";
import { diditWebhookSignatureValid } from "@/lib/profile/didit-signature";
import { personaSignatureValid } from "@/lib/profile/persona-signature";
import { mapCandidateRow } from "@/lib/hiring/hiring-map";
import { applyIdentityResult } from "@/server/verification/identity-record";
import { diditSessionIdFromPayload, diditWebhookEnvironment, refreshDiditSession } from "@/server/verification/didit";
import { refreshPersonaInquiry } from "@/server/verification/persona";
import { getIdentityProvider } from "@/server/verification/providers";
import { persistIdentityVerification } from "@/server/profile/save-candidate";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";
import { perfLog, perfStart } from "@/server/perf-log";

export async function POST(request: NextRequest) {
  const started = perfStart();
  try {
    const provider = getIdentityProvider();
    if (!provider.capabilities().configured) {
      return NextResponse.json({ ok: false }, { status: 503 });
    }
    const raw = await request.text();
    if (provider.id === "didit") return handleDiditWebhook(raw, request);
    if (provider.id === "persona") return handlePersonaWebhook(raw, request);
    return NextResponse.json({ ok: false }, { status: 503 });
  } finally {
    perfLog("api.webhooks.identity", started);
  }
}

async function handleDiditWebhook(raw: string, request: NextRequest) {
  if (!env.DIDIT_API_KEY || !env.DIDIT_WORKFLOW_ID || !env.DIDIT_WEBHOOK_SECRET) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  if (
    !diditWebhookSignatureValid({
      secret: env.DIDIT_WEBHOOK_SECRET,
      rawBody: raw,
      timestamp: request.headers.get("x-timestamp"),
      signatureV2: request.headers.get("x-signature-v2"),
    })
  ) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (process.env.VERCEL_ENV === "production" && diditWebhookEnvironment(payload) === "sandbox") {
    return NextResponse.json({ ok: true });
  }
  const sessionId = diditSessionIdFromPayload(payload);
  if (!sessionId) return NextResponse.json({ ok: false }, { status: 400 });
  const candidate = await findCandidateByProviderRef("didit", sessionId);
  if (!candidate) return NextResponse.json({ ok: true });
  const result = await refreshDiditSession(
    { apiKey: env.DIDIT_API_KEY, workflowId: env.DIDIT_WORKFLOW_ID, webhookSecret: env.DIDIT_WEBHOOK_SECRET },
    sessionId,
  );
  if (result.vendorData && candidate.userId && result.vendorData !== candidate.userId) {
    return NextResponse.json({ ok: false }, { status: 409 });
  }
  applyIdentityResult(candidate, "didit", result);
  await persistIdentityVerification(candidate);
  return NextResponse.json({ ok: true });
}

async function handlePersonaWebhook(raw: string, request: NextRequest) {
  if (!env.PERSONA_API_KEY || !env.PERSONA_TEMPLATE_ID || !env.PERSONA_WEBHOOK_SECRET) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  const signature = request.headers.get("persona-signature");
  if (!personaSignatureValid(env.PERSONA_WEBHOOK_SECRET, signature, raw)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const inquiryId = readInquiryId(payload);
  if (!inquiryId) return NextResponse.json({ ok: false }, { status: 400 });
  const candidate = await findCandidateByProviderRef("persona", inquiryId);
  if (!candidate) return NextResponse.json({ ok: true });
  const result = await refreshPersonaInquiry(
    { apiKey: env.PERSONA_API_KEY, templateId: env.PERSONA_TEMPLATE_ID, webhookSecret: env.PERSONA_WEBHOOK_SECRET },
    inquiryId,
  );
  if (result.referenceId && candidate.userId && result.referenceId !== candidate.userId) {
    return NextResponse.json({ ok: false }, { status: 409 });
  }
  applyIdentityResult(candidate, "persona", result);
  await persistIdentityVerification(candidate);
  return NextResponse.json({ ok: true });
}

async function findCandidateByProviderRef(providerId: string, providerRef: string) {
  if (dataMode() !== "supabase") {
    return db().candidates.find((item) => item.identityVerification?.providerRef === providerRef && item.identityVerification.providerId === providerId) ?? null;
  }
  const { data, error } = await serviceClient()
    .from("candidates")
    .select("*")
    .eq("identity_verification->>providerRef", providerRef)
    .maybeSingle();
  if (error || !data) return null;
  const candidate = mapCandidateRow(data as Record<string, unknown>);
  return candidate.identityVerification?.providerId === providerId ? candidate : null;
}

function readInquiryId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as { data?: { attributes?: { payload?: { data?: { id?: string } } } } };
  const id = data.data?.attributes?.payload?.data?.id;
  return typeof id === "string" && id.startsWith("inq_") ? id : null;
}
