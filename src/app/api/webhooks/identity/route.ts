import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/config/env";
import { personaSignatureValid } from "@/lib/profile/persona-signature";
import { applyIdentityResult } from "@/server/verification/identity-record";
import { refreshPersonaInquiry } from "@/server/verification/persona";
import { getIdentityProvider } from "@/server/verification/providers";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { listLiveCandidates, saveLiveCandidate } from "@/server/queries/live-admin";
import { perfLog, perfStart } from "@/server/perf-log";

export async function POST(request: NextRequest) {
  const started = perfStart();
  try {
  const provider = getIdentityProvider();
  if (provider.id !== "persona" || !provider.capabilities().configured || !env.PERSONA_API_KEY || !env.PERSONA_TEMPLATE_ID || !env.PERSONA_WEBHOOK_SECRET) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  const raw = await request.text();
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
  const live = dataMode() === "supabase";
  const candidate = live
    ? (await listLiveCandidates()).find((item) => item.identityVerification?.providerRef === inquiryId && item.identityVerification.providerId === "persona")
    : db().candidates.find((item) => item.identityVerification?.providerRef === inquiryId && item.identityVerification.providerId === "persona");
  if (!candidate) return NextResponse.json({ ok: true });
  const result = await refreshPersonaInquiry(
    { apiKey: env.PERSONA_API_KEY, templateId: env.PERSONA_TEMPLATE_ID, webhookSecret: env.PERSONA_WEBHOOK_SECRET },
    inquiryId,
  );
  if (result.referenceId && candidate.userId && result.referenceId !== candidate.userId) {
    return NextResponse.json({ ok: false }, { status: 409 });
  }
  applyIdentityResult(candidate, "persona", result);
  if (live) await saveLiveCandidate(candidate);
  return NextResponse.json({ ok: true });
  } finally {
    perfLog("api.webhooks.identity", started);
  }
}

function readInquiryId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as { data?: { attributes?: { payload?: { data?: { id?: string } } } } };
  const id = data.data?.attributes?.payload?.data?.id;
  return typeof id === "string" && id.startsWith("inq_") ? id : null;
}
