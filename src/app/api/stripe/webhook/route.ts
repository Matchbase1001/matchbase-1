import { NextResponse } from "next/server";
import { handleStripeWebhook } from "@/server/services/billing";
import { perfLog, perfStart } from "@/server/perf-log";

export async function POST(req: Request) {
  const started = perfStart();
  try {
  const raw = await req.text();
  try {
    const res = await handleStripeWebhook(raw, req.headers.get("stripe-signature"));
    return NextResponse.json({ message: res.message }, { status: res.status });
  } catch (err) {
    console.error("[stripe-webhook] Failed to process event", err);
    // Non-2xx so Stripe retries.
    return NextResponse.json({ message: "Processing failed" }, { status: 500 });
  }
  } finally {
    perfLog("api.stripe.webhook", started);
  }
}
