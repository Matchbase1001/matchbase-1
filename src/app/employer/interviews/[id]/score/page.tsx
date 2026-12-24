import { notFound } from "next/navigation";
import { requireEmployer } from "@/server/auth/session";
import { getHiringRepo } from "@/server/db";
import { checkInFor } from "@/server/services/interview-days";
import { ScoreSheet } from "./sheet";

export const dynamic = "force-dynamic";

export default async function ScorePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await requireEmployer("feedback:write");
  const repo = getHiringRepo();
  const i = await repo.getInterview(ctx.org.id, id);
  if (!i) notFound();
  const [job, cand, checkedIn] = await Promise.all([repo.getJob(ctx.org.id, i.jobId), repo.getCandidate(i.candidateId), checkInFor(ctx.org.id, i.id)]);
  const items = (job?.requirements ?? []).sort((a, b) => (a.kind === b.kind ? b.weight - a.weight : a.kind === "essential" ? -1 : 1)).map((r) => r.label);
  const when = new Date(i.scheduledAt).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: i.timezone });
  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-6">
      {sp.checkedIn || checkedIn ? <p className="rounded-lg bg-positive-bg px-3 py-2 text-sm text-positive-fg">Checked in{checkedIn ? ` at ${new Date(checkedIn).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: i.timezone })}` : ""}</p> : null}
      <header>
        <p className="text-sm text-muted-foreground">
          {job?.title} · {when}
        </p>
        <h1 className="text-2xl font-semibold">{cand?.fullName ?? "Applicant"}</h1>
      </header>
      <ScoreSheet interviewId={i.id} applicationId={i.applicationId} items={items.length ? items : ["Communication", "Customer service", "Reliability"]} done={i.status === "completed"} />
    </main>
  );
}
