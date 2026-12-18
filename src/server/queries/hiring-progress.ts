import "server-only";
import type { Application, ClarificationRequest, Interview, Job, PipelineStage } from "@/lib/domain/types";
import type { AttentionItem } from "@/components/jobs/hiring-pipeline";
import { db } from "@/server/demo/store";
import { PIPELINE_STAGES } from "./applications";

const DAY = 86_400_000;

/** Stage counts and the things waiting on the hiring team, for a job's Overview. */
export interface HiringProgressSource {
  applications: Application[];
  clarifications: ClarificationRequest[];
  interviews: Interview[];
}

/** Pass `source` with the job's rows on the live site; without it the demo store is read. */
export function hiringProgress(job: Job, now = new Date(), source?: HiringProgressSource) {
  const state = source ?? db();
  const apps = state.applications.filter((a) => a.jobId === job.id);
  const clarifications = state.clarifications.filter((c) => c.jobId === job.id);
  const nowIso = now.toISOString();
  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
  const base = `/employer/jobs/${job.id}/applications`;

  const counts = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0])) as Record<PipelineStage, number>;
  for (const a of apps) counts[a.stage]++;

  const attention: AttentionItem[] = [
    { key: "marked", count: apps.filter((a) => a.markedForReview).length, label: "marked for review", href: base },
    {
      key: "answered",
      count: clarifications.filter((c) => c.status === "answered" && (c.response?.answeredAt ?? "") >= weekAgo).length,
      label: "answers to your questions this week",
      href: `${base}?sort=recent`,
    },
    { key: "overdue", count: clarifications.filter((c) => c.status === "pending" && c.dueAt < nowIso).length, label: "questions past their due date", href: `${base}?stage=clarification` },
    {
      key: "interviews",
      count: state.interviews.filter((i) => i.jobId === job.id && i.scheduledAt >= nowIso && (i.status === "proposed" || i.status === "confirmed" || i.status === "reschedule_requested")).length,
      label: "upcoming interviews",
      href: "/employer/interviews",
    },
    { key: "new", count: apps.filter((a) => a.appliedAt >= weekAgo).length, label: "new applications in the last 7 days", href: `${base}?sort=recent` },
  ];

  const daysLeft = job.deadline ? Math.ceil((new Date(`${job.deadline}T23:59:59`).getTime() - now.getTime()) / DAY) : undefined;
  return { counts, attention, closesIn: daysLeft !== undefined && daysLeft >= 0 ? daysLeft : undefined };
}
