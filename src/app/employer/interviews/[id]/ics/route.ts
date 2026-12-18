import { NextResponse } from "next/server";
import { brand } from "@/config/brand";
import { canSeeJob, getEmployerContext } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";

const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** A downloadable calendar file. This does not create an event in any external calendar. */
export async function GET(_req: Request, { params }: RouteContext<"/employer/interviews/[id]/ics">) {
  const { id } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return new NextResponse("Not found", { status: 404 });
  const live = dataMode() !== "demo";
  const repo = getHiringRepo();
  const state = live ? null : db();
  const i = live ? await repo.getInterview(ctx.org.id, id) : state!.interviews.find((x) => x.id === id && x.orgId === ctx.org.id);
  const job = i ? (live ? ((await repo.getJob(ctx.org.id, i.jobId)) ?? undefined) : state!.jobs.find((j) => j.id === i.jobId)) : undefined;
  if (!i || !job || !canSeeJob(ctx, job)) return new NextResponse("Not found", { status: 404 });
  const cand = live ? await repo.getCandidate(i.candidateId) : state!.candidates.find((c) => c.id === i.candidateId);
  const end = new Date(Date.parse(i.scheduledAt) + i.durationMinutes * 60_000).toISOString();
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${brand.name}//Interviews//EN`,
    "BEGIN:VEVENT",
    `UID:${i.id}@${brand.name.toLowerCase()}`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(i.scheduledAt)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`Interview: ${cand?.fullName ?? "Candidate"} — ${job.title}`)}`,
    `LOCATION:${esc(i.locationOrLink)}`,
    `DESCRIPTION:${esc(`${i.format} interview for ${job.title}. Status: ${i.status.replace("_", " ")}.`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return new NextResponse(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="interview-${i.id}.ics"`,
      "cache-control": "private, no-store",
    },
  });
}
