import type { ReactNode } from "react";
import { BriefcaseBusiness, CalendarClock, Clock, MapPin, Wallet } from "lucide-react";
import type { Job } from "@/lib/domain/types";
import { ARRANGEMENT_LABELS, formatEmploymentTypes } from "@/lib/domain/labels";
import { formatSalaryRange } from "@/lib/matching/units";
import { formatDate } from "@/lib/utils";

/** Candidate-facing job description, including the requirements used for matching. */
export function JobPublicSummary({ job, orgName, action }: { job: Job; orgName: string; action?: ReactNode }) {
  const essentials = job.requirements.filter((r) => r.kind === "essential");
  const preferred = job.requirements.filter((r) => r.kind === "preferred");
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-primary">{orgName}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{job.title}</h1>
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <MapPin className="size-4" aria-hidden /> {job.location.label} · {ARRANGEMENT_LABELS[job.arrangement]}
          </li>
          <li className="flex items-center gap-1.5">
            <BriefcaseBusiness className="size-4" aria-hidden /> {formatEmploymentTypes(job.employmentTypes)}
          </li>
          {job.salary ? (
            <li className="flex items-center gap-1.5" data-testid="job-pay">
              <Wallet className="size-4" aria-hidden /> {formatSalaryRange(job.salary)}
            </li>
          ) : null}
          {job.weeklyHours ? (
            <li className="flex items-center gap-1.5">
              <Clock className="size-4" aria-hidden /> {job.weeklyHours.min}–{job.weeklyHours.max} hrs/week
            </li>
          ) : null}
          {job.deadline ? (
            <li className="flex items-center gap-1.5">
              <CalendarClock className="size-4" aria-hidden /> Apply by {formatDate(job.deadline)}
            </li>
          ) : null}
        </ul>
      </div>
      <p className="text-[15px] leading-relaxed whitespace-pre-line">{job.description}</p>
      {job.responsibilities.length ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold">What you&apos;ll do</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {job.responsibilities.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {job.requirements.length ? (
        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold">What this role needs</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            These are the job-related criteria applications are assessed against. If something is unclear, you&apos;ll be asked rather than ruled out.
          </p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Essential</p>
              <ul className="mt-1.5 space-y-1.5 text-sm">
                {essentials.length ? (
                  essentials.map((r) => (
                    <li key={r.id}>
                      {r.label}
                      {r.rationale ? <span className="block text-xs text-muted-foreground">{r.rationale}</span> : null}
                    </li>
                  ))
                ) : (
                  <li className="text-muted-foreground">None</li>
                )}
              </ul>
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Nice to have</p>
              <ul className="mt-1.5 space-y-1.5 text-sm">{preferred.length ? preferred.map((r) => <li key={r.id}>{r.label}</li>) : <li className="text-muted-foreground">None</li>}</ul>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
