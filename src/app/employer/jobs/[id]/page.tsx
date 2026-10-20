import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { ArrowRight, Check, CircleCheck, CircleDashed, Inbox, Minus, Sparkles, Users } from "lucide-react";
import { brand } from "@/config/brand";
import { CsvImport } from "@/components/jobs/csv-import";
import { FormBuilder } from "@/components/jobs/form-builder";
import { JobDetailsEditor } from "@/components/jobs/job-details-editor";
import { jobPayBasis, jobToDetails } from "@/lib/jobs/details";
import { RequirementsPanel } from "@/components/jobs/requirements-panel";
import { Kpi, StackedOutcomeBar } from "@/components/employer/kpi";
import { ScoreMeter } from "@/components/matching/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Avatar, DemoNotice } from "@/components/ui/misc";
import { CRITERION_TYPE_LABELS, ESSENTIAL_LABELS, SOURCE_CHANNEL_LABELS } from "@/lib/domain/labels";
import { requirementPressure } from "@/lib/simulator/simulate";
import { formatDate, formatDateTime, formatNumber, pct } from "@/lib/utils";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { HiringPipelineCard } from "@/components/jobs/hiring-pipeline";
import { matchHighlights } from "@/lib/matching/highlights";
import { screenApplicants } from "@/lib/matching/screen";
import { getJobMatches, outcomeCounts } from "@/server/services/matching";
import { PIPELINE_STAGES } from "@/server/queries/applications";
import { hiringProgress } from "@/server/queries/hiring-progress";
import { suitableCandidates } from "@/server/queries/candidate";
import { userName } from "@/server/queries/employer";

export async function generateMetadata({ params }: PageProps<"/employer/jobs/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: db().jobs.find((j) => j.id === id)?.title ?? "Job" };
}

export default async function JobPage({ params, searchParams }: PageProps<"/employer/jobs/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const tab = typeof sp.tab === "string" ? sp.tab : "overview";
  const ctx = await requireEmployer();
  const state = db();
  const job = assertJobAccess(
    ctx,
    state.jobs.find((j) => j.id === id),
  );
  const matches = getJobMatches(job);
  const counts = outcomeCounts(matches.values());
  const jobCtx = {
    ...jobPayBasis(job),
    country: job.location.country,
    location: { lat: job.location.lat, lng: job.location.lng, label: job.location.label },
    salaryMin: job.salary?.min,
    salaryMax: job.salary?.max,
  };

  if (tab === "requirements") {
    return <RequirementsPanel jobId={job.id} initial={job.requirements} version={job.requirementsVersion} ctx={jobCtx} canEdit={ctx.can("jobs:edit")} counts={counts} />;
  }

  if (tab === "details") {
    return <JobDetailsEditor jobId={job.id} initial={jobToDetails(job)} canEdit={ctx.can("jobs:edit")} />;
  }

  if (tab === "import") {
    const imports = state.importJobs.filter((i) => i.jobId === job.id);
    return (
      <div className="space-y-6">
        <CsvImport jobId={job.id} canImport={ctx.can("import:run") && ctx.hasFeature("csv_import")} />
        <Card>
          <CardHeader>
            <CardTitle>Import history</CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            {imports.length === 0 ? (
              <p className="px-5 text-sm text-muted-foreground">No imports yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-border bg-surface-subtle text-left text-xs text-muted-foreground">
                    <th scope="col" className="px-5 py-2 font-medium">
                      File
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      When
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Imported
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Duplicates
                    </th>
                    <th scope="col" className="px-5 py-2 text-right font-medium">
                      Errors
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {imports.map((i) => (
                    <tr key={i.id} className="border-b border-border last:border-0">
                      <td className="px-5 py-2">{i.fileName}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {formatDateTime(i.createdAt)} · {userName(i.createdBy)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{i.importedRows}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{i.duplicateRows}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{i.errorRows}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (tab === "form") {
    const url = `${brand.siteUrl.replace(/\/$/, "")}/apply/${job.slug}`;
    const qr = await QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: "#14213D", light: "#FFFFFF" } });
    return (
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <div>
          <div className="mb-3">
            <h2 className="text-lg font-semibold">Hosted application form</h2>
            <p className="text-sm text-muted-foreground">Questions linked to requirements feed the matching engine directly. Conditional questions only appear when relevant.</p>
          </div>
          <FormBuilder jobId={job.id} initial={job.questions} canEdit={ctx.can("jobs:edit")} />
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Share your application link</CardTitle>
              <CardDescription>Post it on SEEK, Indeed, LinkedIn, social media or your careers site. Candidates don’t need an account.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {job.status !== "open" ? <p className="rounded-md bg-warning-bg px-3 py-2 text-[13px] text-warning-fg">This job isn’t open, so the form won’t accept applications yet.</p> : null}
              <code className="block rounded-md bg-surface-subtle px-3 py-2 text-xs break-all">{url}</code>
              <div className="flex gap-2">
                <CopyButton value={url} label="Copy link" />
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/apply/${job.slug}`} target="_blank">
                    Open form
                  </Link>
                </Button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt={`QR code linking to the application form for ${job.title}`} width={200} height={200} className="mx-auto rounded-lg border border-border" />
              <a href={qr} download={`${job.slug}-qr.png`} className="block text-center text-[13px] text-primary hover:underline">
                Download QR code
              </a>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (tab === "runs") {
    const runs = state.matchingRuns.filter((r) => r.jobId === job.id).slice(0, 50);
    return (
      <Card>
        <CardHeader>
          <CardTitle>Matching runs</CardTitle>
          <CardDescription>Every re-evaluation is recorded with its trigger and requirements version. Matching is a deterministic rules engine — no AI model is involved.</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-border bg-surface-subtle text-left text-xs text-muted-foreground">
                <th scope="col" className="px-5 py-2 font-medium">
                  When
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Trigger
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Version
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Evaluated
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Meet essentials
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Missing info
                </th>
                <th scope="col" className="px-5 py-2 text-right font-medium">
                  Duration
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className="px-5 py-2 whitespace-nowrap">{formatDateTime(r.at)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={r.trigger === "requirements_changed" ? "primary" : r.trigger === "clarification_answered" ? "intelligence" : "neutral"}>{r.trigger.replaceAll("_", " ")}</Badge>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">v{r.requirementsVersion}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(r.applicationsEvaluated)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(r.counts.meets)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(r.counts.insufficient_info)}</td>
                  <td className="px-5 py-2 text-right text-muted-foreground tabular-nums">{r.durationMs} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    );
  }

  // Overview
  const apps = state.applications.filter((a) => a.jobId === job.id);
  const byCand = new Map(state.candidates.map((c) => [c.id, c]));
  const funnel = screenApplicants({
    requirements: job.requirements,
    skippedDuplicates: state.importJobs.filter((i) => i.jobId === job.id).reduce((n, i) => n + i.duplicateRows, 0),
    applicants: apps.flatMap((a) => {
      const c = byCand.get(a.candidateId);
      if (!c) return [];
      return [{ id: a.id, email: c.email, appliedAt: a.appliedAt, updatedAt: a.updatedAt, stage: a.stage }];
    }),
    match: (id) => matches.get(id),
  });
  const byApp = new Map(apps.map((a) => [a.id, a]));
  const top = funnel.ranked
    .slice(0, 6)
    .map((row) => ({ app: byApp.get(row.applicationId)!, m: matches.get(row.applicationId)!, rank: row.rank }))
    .filter((x) => x.app && x.m);
  const pressure = requirementPressure(job.requirements, matches.values());
  const pending = state.clarifications.filter((c) => c.jobId === job.id && c.status === "pending").length;
  const sources = new Map<string, number>();
  for (const a of apps) sources.set(a.source, (sources.get(a.source) ?? 0) + 1);
  const progress = hiringProgress(job);
  const suitable = ctx.hasFeature("marketplace_discovery") && ctx.can("marketplace:search") ? suitableCandidates(job, ctx.org.id) : [];
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Applications" value={formatNumber(apps.length)} icon={Inbox} href={`/employer/jobs/${job.id}/applications`} />
        <Kpi
          label="Meet essentials"
          value={formatNumber(counts.meets)}
          hint={`${pct(counts.meets, apps.length)}% of applicants`}
          icon={CircleCheck}
          tone="positive"
          href={`/employer/jobs/${job.id}/applications?essential=meets`}
        />
        <Kpi
          label="Missing information"
          value={formatNumber(counts.insufficient_info)}
          hint={`${pending} clarifications pending`}
          icon={CircleDashed}
          tone="warning"
          href={`/employer/jobs/${job.id}/applications?essential=insufficient_info`}
        />
        <Kpi
          label="Interview-ready"
          value={formatNumber(funnel.interviewReady)}
          hint={funnel.beyondShortlist > 0 ? `Top ${formatNumber(funnel.limit)} · hiring team decides` : "Illustrative shortlist · hiring team decides"}
          icon={Users}
          tone="intelligence"
          href={`/employer/jobs/${job.id}/applications?pool=ready`}
        />
      </div>

      <HiringPipelineCard
        jobId={job.id}
        stages={PIPELINE_STAGES}
        counts={progress.counts}
        attention={progress.attention}
        positions={job.positions}
        hired={progress.counts.hired}
        closesIn={progress.closesIn}
      />

      {ctx.hasFeature("marketplace_discovery") && ctx.can("marketplace:search") ? (
        <Card>
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle>Candidates who fit this role</CardTitle>
              <CardDescription>People who opted into discovery, ranked with the same requirements used for applicants. Related skills count.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/employer/talent-pool">
                Talent pool <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {suitable.length === 0 ? (
              <p className="text-sm text-muted-foreground">No discoverable candidates match these requirements yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {suitable.map(({ preview, fit }) => (
                  <li key={preview.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <Link href={`/employer/talent-pool/${preview.id}`} className="text-sm font-medium hover:text-primary hover:underline">
                        {preview.alias}
                      </Link>
                      <p className="truncate text-[13px] text-muted-foreground">
                        {preview.headline} · {preview.city}
                        {preview.skills.length ? ` · ${preview.skills.slice(0, 3).join(", ")}` : ""}
                      </p>
                      {preview.promoted ? <span className="mt-0.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900" title="Higher scores always remain above.">Promoted within score</span> : null}
                    </div>
                    <Badge tone={fit.employerSide.essential === "meets" ? "positive" : "neutral"}>{ESSENTIAL_LABELS[fit.employerSide.essential]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="size-4 text-intelligence" aria-hidden /> Interview-ready shortlist
              </CardTitle>
              <CardDescription>Ranked after duplicates, eligibility and role fit. Open someone for the full explanation behind their score.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/employer/jobs/${job.id}/applications?pool=ready`}>
                View all <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {top.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No interview-ready applicants yet. Unknown work rights or availability stay in the funnel until the candidate confirms them — missing information is not a rejection.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {top.map(({ app, m, rank }) => {
                  const c = byCand.get(app.candidateId)!;
                  const h = matchHighlights(m);
                  return (
                    <li key={app.id} className="flex items-center gap-3 py-2.5">
                      <span className="w-6 text-right text-xs font-semibold text-muted-foreground tabular-nums">{rank}</span>
                      <Avatar name={c.fullName} />
                      <div className="min-w-0 flex-1">
                        <Link href={`/employer/candidates/${app.id}`} className="text-sm font-medium hover:text-primary hover:underline">
                          {c.fullName}
                        </Link>
                        <ul className="mt-1 flex flex-wrap gap-1" aria-label={`Highlights for ${c.fullName}`} data-testid="shortlist-highlights">
                          {h.strengths.map((s) => (
                            <li key={s} className="inline-flex max-w-64 items-center gap-1 rounded-full bg-positive-bg px-2 py-0.5 text-[11px] font-medium text-positive-fg">
                              <Check className="size-3 shrink-0" aria-hidden />
                              <span className="truncate">{s}</span>
                            </li>
                          ))}
                          {h.gap ? (
                            <li
                              className="inline-flex max-w-64 items-center gap-1 rounded-full bg-neutral-bg px-2 py-0.5 text-[11px] font-medium text-neutral-fg"
                              title={h.moreGaps ? `${h.moreGaps} more not met or unconfirmed` : undefined}
                            >
                              <Minus className="size-3 shrink-0" aria-hidden />
                              <span className="truncate">{h.gap}</span>
                              {h.moreGaps ? <span className="shrink-0">+{h.moreGaps}</span> : null}
                            </li>
                          ) : null}
                          {!h.strengths.length && !h.gap ? <li className="text-xs text-muted-foreground">Meets every essential</li> : null}
                        </ul>
                      </div>
                      <ScoreMeter score={m.preferenceScore} coverage={m.preferenceCoverage} compact />
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Essential outcomes</CardTitle>
            <CardDescription>Requirements version {job.requirementsVersion}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <StackedOutcomeBar counts={{ meets: counts.meets, insufficient: counts.insufficient_info, needsReview: counts.needs_review, doesNotMeet: counts.does_not_meet }} />
            {pressure.length ? (
              <div>
                <p className="mb-2 text-[13px] font-medium">Which essentials restrict the pool most</p>
                <ul className="space-y-2">
                  {pressure.map((p) => (
                    <li key={p.requirementId} className="text-[13px]">
                      <div className="flex justify-between gap-2">
                        <span className="truncate">{p.label}</span>
                        <span className="text-muted-foreground tabular-nums">{p.soleBlocker} sole blocker</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {p.notMet} not met · {p.unknown} unknown
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle>Requirements</CardTitle>
              <CardDescription>Essential conditions are checked first; preferred criteria are weighted.</CardDescription>
            </div>
            {ctx.can("jobs:edit") ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={`/employer/jobs/${job.id}?tab=requirements`}>Edit requirements</Link>
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {job.requirements.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                  <Badge tone={r.kind === "essential" ? "navy" : "intelligence"} className="w-20 justify-center capitalize">
                    {r.kind}
                  </Badge>
                  <span className="flex-1">{r.label}</span>
                  <span className="text-xs text-muted-foreground">{CRITERION_TYPE_LABELS[r.spec.type]}</span>
                  {r.kind === "preferred" ? <span className="w-12 text-right text-xs text-muted-foreground tabular-nums">w{r.weight}</span> : <span className="w-12" />}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Sources</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1.5 text-[13px]">
                {[...sources.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([s, n]) => (
                    <li key={s} className="flex justify-between">
                      <span className="text-muted-foreground">{SOURCE_CHANNEL_LABELS[s as keyof typeof SOURCE_CHANNEL_LABELS]}</span>
                      <span className="tabular-nums">{formatNumber(n)}</span>
                    </li>
                  ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>About this role</CardTitle>
              <CardDescription>
                Created {formatDate(job.createdAt)}
                {job.deadline ? ` · closes ${formatDate(job.deadline)}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="line-clamp-6 text-[13px] whitespace-pre-line text-muted-foreground">{job.description}</p>
              {ctx.org.isDemo ? <DemoNotice className="mt-3">Fictional employer and vacancy</DemoNotice> : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
