import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";
import type { InterviewDay } from "@/lib/interviews/booking";
import { DEFAULT_AUTOPILOT, type AutopilotSettings } from "@/lib/interviews/autopilot";
import { dataMode } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";

export async function listInterviewDays(orgId: string, jobId: string): Promise<InterviewDay[]> {
  if (dataMode() === "demo") return (db().interviewDays ?? []).filter((d) => d.orgId === orgId && d.jobId === jobId);
  const { data, error } = await serviceClient().from("interview_days").select("data").eq("org_id", orgId).eq("job_id", jobId);
  if (error) throw new Error(`Couldn't load interview days: ${error.message}`);
  return (data ?? []).map((r) => r.data as InterviewDay);
}

export async function saveInterviewDay(day: InterviewDay): Promise<void> {
  if (dataMode() === "demo") {
    const s = db();
    s.interviewDays = [...(s.interviewDays ?? []).filter((d) => d.id !== day.id), day];
    commit();
    return;
  }
  const { error } = await serviceClient().from("interview_days").upsert({ id: day.id, org_id: day.orgId, job_id: day.jobId, data: day }, { onConflict: "id" });
  if (error) throw new Error(`Couldn't save the interview day: ${error.message}`);
}

export async function deleteInterviewDay(orgId: string, id: string): Promise<void> {
  if (dataMode() === "demo") {
    const s = db();
    s.interviewDays = (s.interviewDays ?? []).filter((d) => !(d.id === id && d.orgId === orgId));
    commit();
    return;
  }
  await serviceClient().from("interview_days").delete().eq("id", id).eq("org_id", orgId);
}

// Private booking links ------------------------------------------------------

const sign = (body: string) => createHmac("sha256", env.SESSION_SECRET).update(`interview-book:${body}`).digest("base64url");

/** Link token for one application, valid 30 days. */
export function bookingToken(orgId: string, applicationId: string): string {
  const body = Buffer.from(JSON.stringify({ o: orgId, a: applicationId, e: Date.now() + 30 * 86_400_000 })).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readBookingToken(token: string): { orgId: string; applicationId: string } | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const a = Buffer.from(sign(body));
  const b = Buffer.from(mac);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { o: string; a: string; e: number };
    return p.e > Date.now() ? { orgId: p.o, applicationId: p.a } : null;
  } catch {
    return null;
  }
}

/** Plain email through the site's email provider. Returns false when email isn't set up. */
export async function sendPlainEmail(to: string, subject: string, text: string): Promise<boolean> {
  if (env.EMAIL_PROVIDER === "none" || !env.EMAIL_API_KEY || process.env.NODE_ENV === "test") return false;
  const from = env.EMAIL_FROM?.includes("<") ? env.EMAIL_FROM : `Matchbase <${env.EMAIL_FROM || "no-reply@matchbase.com.au"}>`;
  try {
    const res =
      env.EMAIL_PROVIDER === "resend"
        ? await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${env.EMAIL_API_KEY}`, "Content-Type": "application/json" },
            body: JSON.stringify({ from, to: [to], subject, text }),
            signal: AbortSignal.timeout(12_000),
          })
        : await fetch("https://api.postmarkapp.com/email", {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": env.EMAIL_API_KEY },
            body: JSON.stringify({ From: from, To: to, Subject: subject, TextBody: text, MessageStream: "outbound" }),
            signal: AbortSignal.timeout(12_000),
          });
    return res.ok;
  } catch {
    return false;
  }
}

/** Employer name for the booking page (read with the server's access; the page may be opened signed out). */
export async function orgNameForBooking(orgId: string): Promise<string> {
  if (dataMode() === "demo") return db().organisations.find((o) => o.id === orgId)?.name ?? "Employer";
  const { data } = await serviceClient().from("organisations").select("name").eq("id", orgId).maybeSingle();
  return data?.name ? String(data.name) : "Employer";
}

// Autopilot settings --------------------------------------------------------


export async function loadAutopilot(orgId: string, jobId: string): Promise<AutopilotSettings> {
  if (dataMode() === "demo") return { ...DEFAULT_AUTOPILOT, ...((db() as { autopilot?: Record<string, AutopilotSettings> }).autopilot?.[jobId] ?? {}) };
  const { data } = await serviceClient().from("job_autopilot").select("data").eq("org_id", orgId).eq("job_id", jobId).maybeSingle();
  return { ...DEFAULT_AUTOPILOT, ...((data?.data as Partial<AutopilotSettings>) ?? {}) };
}

export async function saveAutopilot(orgId: string, jobId: string, s: AutopilotSettings): Promise<void> {
  if (dataMode() === "demo") {
    const st = db() as { autopilot?: Record<string, AutopilotSettings> };
    st.autopilot = { ...(st.autopilot ?? {}), [jobId]: s };
    commit();
    return;
  }
  const { error } = await serviceClient().from("job_autopilot").upsert({ job_id: jobId, org_id: orgId, data: s, updated_at: new Date().toISOString() }, { onConflict: "job_id" });
  if (error) throw new Error(`Couldn't save Autopilot: ${error.message}`);
}

/** Seats left across a job's interview days from now on (read with server access). */
export async function freeSeats(orgId: string, jobId: string, booked: Map<string, number>): Promise<number> {
  const { slotsOf } = await import("@/lib/interviews/booking");
  const soon = Date.now() + 60 * 60_000;
  let free = 0;
  for (const d of await listInterviewDays(orgId, jobId)) for (const s of slotsOf(d)) if (Date.parse(s.startsAt) > soon) free += Math.max(0, d.capacity - (booked.get(s.startsAt) ?? 0));
  return free;
}

// Interview-day check-ins ------------------------------------------------------

type CheckIn = { interviewId: string; orgId: string; at: string; by: string };

export async function recordCheckIn(c: CheckIn): Promise<void> {
  if (dataMode() === "demo") {
    const s = db() as { interviewCheckins?: CheckIn[] };
    s.interviewCheckins = [...(s.interviewCheckins ?? []).filter((x) => x.interviewId !== c.interviewId), c];
    commit();
    return;
  }
  await serviceClient().from("interview_checkins").upsert({ interview_id: c.interviewId, org_id: c.orgId, at: c.at, by_user: c.by }, { onConflict: "interview_id" });
}

export async function checkInFor(orgId: string, interviewId: string): Promise<string | null> {
  if (dataMode() === "demo") return ((db() as { interviewCheckins?: CheckIn[] }).interviewCheckins ?? []).find((x) => x.interviewId === interviewId && x.orgId === orgId)?.at ?? null;
  const { data } = await serviceClient().from("interview_checkins").select("at").eq("interview_id", interviewId).eq("org_id", orgId).maybeSingle();
  return data?.at ? String(data.at) : null;
}
