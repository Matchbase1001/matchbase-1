import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, FileText, MapPin, ShieldCheck } from "lucide-react";
import { ApplicantContactInfo } from "@/components/applications/applicant-contact";
import { CancelClarificationButton, ClarificationRequester, NoteComposer, OverrideDialog, StageControl } from "@/components/applications/review-actions";
import { DocumentOpenLink, ResumeButton } from "@/components/applications/resume-button";
import { ResumePreview } from "@/components/applications/resume-preview";
import { ScheduleInterviewDialog } from "@/components/interviews/interview-actions";
import { AvailabilityView } from "@/components/matching/availability-view";
import { MatchExplanation } from "@/components/matching/match-explanation";
import { EssentialBadge, EvidenceBadge, FreshnessBadge, ScoreMeter, StageBadge } from "@/components/matching/status";
import { IssueOfferForm, OfferEmployerActions } from "@/components/workforce/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ReferencesCard } from "@/components/matching/references-card";
import { ScreeningBriefCard } from "@/components/matching/screening-brief-card";
import { screeningBrief } from "@/lib/matching/screening-brief";
import { integrations } from "@/config/env";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { reliabilityFor } from "@/lib/workforce/reliability";

/** Has this applicant worked here before? Their reliability on past shifts. */
async function returningStaff(orgId: string, candidateId: string): Promise<string | null> {
  try {
    const w = await loadOrgWorkforce(orgId);
    const e = w.employees.find((x) => x.candidateId === candidateId);
    if (!e) return null;
    const r = reliabilityFor({ employeeId: e.id, assignments: w.shiftAssignments, attendance: w.attendanceEvents, timesheets: w.timesheets });
    return `Worked here before${e.status === "ended" ? " (finished)" : ""} · reliability ${r.label}`;
  } catch {
    return null;
  }
}
import { PageHeader } from "@/components/ui/misc";
import { InviteToCompany } from "@/components/employer/invite-to-company";
import { effectiveInvitationStatus, existingInvitationFor } from "@/server/services/employment-invitations";
import { freshness } from "@/lib/domain/freshness";
import { ESSENTIAL_LABELS, SOURCE_CHANNEL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import type { AvailabilitySlot, WeeklyAvailability } from "@/lib/domain/types";
import { missingKey } from "@/lib/matching/evaluate";
import { formatMoney } from "@/lib/matching/units";
import { formatDate, formatDateTime, relativeTime } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { loadApplicationReview } from "@/server/queries/hiring-data";
import { userName as demoUserName } from "@/server/queries/employer";
import { db } from "@/server/demo/store";
import { clarificationAllowance } from "@/server/services/clarifications";
import { loadManageWorkspace } from "@/server/queries/manage-workspace";
import { resumeFor } from "@/server/queries/resume";

export async function generateMetadata({ params }: PageProps<"/employer/candidates/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (dataMode() !== "demo") return { title: "Candidate" };
  const app = db().applications.find((a) => a.id === id);
  return { title: app ? (db().candidates.find((c) => c.id === app.candidateId)?.fullName ?? "Candidate") : "Candidate" };
}

export default async function CandidateReviewPage({ params }: PageProps<"/employer/candidates/[id]">) {
  const { id } = await params;
  const ctx = await requireEmployer("applications:view");
  const manage = await loadManageWorkspace(ctx.org);
  const review = await loadApplicationReview(ctx, id);
  const { application: app, job, candidate: cand, match } = review;
  const clarifications = review.clarifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const asked = new Set(clarifications.filter((c) => c.status === "pending" || c.status === "answered").map((c) => missingKey(c)));
  const memberNames = new Map(review.members.map((m) => [m.id, m.name]));
  const userName = (userId: string) => (userId === "system" || userId === "autopilot" ? "Autopilot" : (memberNames.get(userId) ?? (dataMode() === "demo" ? demoUserName(userId) : "Team member")));
  const otherApps = review.otherApplications;
  const interviews = review.interviews;
  const av = app.facts.availability?.value.kind === "availability" ? (app.facts.availability.value.value as WeeklyAvailability) : undefined;
  const avFresh = app.facts.availability ? freshness(app.facts.availability.updatedAt, "availability") : null;
  const salary = app.facts.salary_expectation?.value.kind === "money" ? app.facts.salary_expectation.value.value : undefined;
  const salaryFresh = app.facts.salary_expectation ? freshness(app.facts.salary_expectation.updatedAt, "salary") : null;
  const slots: AvailabilitySlot[] = job.requirements.flatMap((r) => (r.spec.type === "time_range" ? [r.spec.slot] : r.spec.type === "weekly_availability" ? r.spec.slots : []));
  const quals = app.facts.qualifications?.value.kind === "qualifications" ? app.facts.qualifications.value.value : [];
  const skills = app.facts.skills?.value.kind === "choices" ? app.facts.skills.value.value : [];
  const sensitive = ctx.org.settings.pipelineStages.filter((s) => s.sensitive).map((s) => s.id);
  const questionLabels = new Map(job.questions.map((q) => [q.id, q.label]));
  const resume = resumeFor(app, cand);
  const invitationState =
    dataMode() === "demo" ? db() : await (await import("@/server/payroll/live-workspace")).payrollWorkspace(ctx.org, ctx.user);
  const existingInv = existingInvitationFor(invitationState, ctx.org.id, cand.id, manage.workplace?.id);
  const existingProp = existingInv ? { id: existingInv.id, status: effectiveInvitationStatus(existingInv), roleTitle: existingInv.roleTitle } : null;
  const canIssueOffers = ctx.can("offers:issue");
  const offers = canIssueOffers ? (await getWorkforceRepo().listOffers(ctx.org.id, { applicationId: app.id })).sort((a, b) => b.revision - a.revision) : [];

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        breadcrumbs={[{ label: "Jobs", href: "/employer/jobs" }, { label: job.title, href: `/employer/jobs/${job.id}/applications` }, { label: cand.fullName }]}
        title={cand.fullName}
        badge={<StageBadge stage={app.stage} />}
        belowTitle={<ApplicantContactInfo email={cand.email} phone={cand.phone} />}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {cand.headline ? <span>{cand.headline}</span> : null}
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden /> {cand.location.label}
            </span>
            <span>
              Applied {formatDate(app.appliedAt)} via {SOURCE_CHANNEL_LABELS[app.source]}
            </span>
          </span>
        }
        actions={
          <>
            <Button
              asChild
              variant="secondary"
              className="shadow-[0_0_0_1px_color-mix(in_oklab,var(--primary)_55%,transparent),0_0_14px_color-mix(in_oklab,var(--primary)_70%,transparent),0_0_28px_color-mix(in_oklab,var(--primary)_40%,transparent)] transition-shadow hover:shadow-[0_0_0_1px_color-mix(in_oklab,var(--primary)_70%,transparent),0_0_18px_color-mix(in_oklab,var(--primary)_80%,transparent),0_0_36px_color-mix(in_oklab,var(--primary)_50%,transparent)]"
            >
              <Link href={`/employer/candidates/${app.id}/profile`}>View Matchbase Profile</Link>
            </Button>
            <ResumeButton
              candidateName={cand.fullName}
              resume={
                resume
                  ? {
                      fileName: resume.doc.fileName,
                      details: [
                        resume.doc.mimeType === "application/pdf" ? "PDF" : "Word document",
                        `${Math.max(1, Math.round(resume.doc.sizeBytes / 1024))} KB`,
                        `uploaded ${formatDate(resume.doc.uploadedAt)}`,
                        resume.source === "profile" ? "latest version from their Matchbase profile" : "sent with this application",
                      ].join(" · "),
                      href: resume.stored ? `/employer/candidates/${app.id}/resume` : undefined,
                      pdf: resume.doc.mimeType === "application/pdf",
                    }
                  : null
              }
              preview={resume && !resume.stored ? <ResumePreview candidate={cand} /> : undefined}
            />
            <InviteToCompany
              candidateId={cand.id}
              candidateName={cand.fullName}
              companyName={ctx.org.name}
              jobs={[{ id: job.id, title: job.title }]}
              existing={existingProp}
              workplaces={(ctx.org.workplaces ?? []).map((item) => ({ id: item.id, label: item.label }))}
              selectedWorkplaceId={manage.workplace?.id}
            />
            <StageControl
              applicationId={app.id}
              stage={app.stage}
              sensitiveStages={sensitive}
              canMove={ctx.can("applications:move")}
              canSensitive={ctx.can("applications:move_sensitive")}
              marked={app.markedForReview}
            />
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <ScreeningBriefCard applicationId={app.id} brief={screeningBrief(match)} aiAvailable={integrations.ai} returning={await returningStaff(ctx.org.id, cand.id)} />
          <ReferencesCard applicationId={app.id} canRequest={ctx.can("applications:move")} />
          <ClarificationRequester
            applicationId={app.id}
            candidateFirstName={cand.preferredName || cand.fullName.split(" ")[0]}
            canSend={ctx.can("clarifications:send")}
            allowance={await clarificationAllowance(cand.id)}
            items={match.missing.map((m) => ({ key: missingKey(m), question: m.question, reason: m.reason, alreadyAsked: asked.has(missingKey(m)) }))}
          />

          <Card>
            <CardHeader className="flex-row items-start justify-between gap-3">
              <div>
                <CardTitle>Compatibility with {job.title}</CardTitle>
                <CardDescription>Every criterion, the evidence behind it, and what is still unknown.</CardDescription>
              </div>
              <div className="flex flex-col items-end gap-1">
                <EssentialBadge outcome={match.essential} />
                <ScoreMeter score={match.preferenceScore} coverage={match.preferenceCoverage} />
              </div>
            </CardHeader>
            <CardContent>
              <MatchExplanation result={match} />
            </CardContent>
          </Card>

          {av ? (
            <Card>
              <CardHeader className="flex-row items-start justify-between gap-3">
                <div>
                  <CardTitle>Availability</CardTitle>
                  <CardDescription>Weekly availability in plain text. Required shifts for this role are listed under each day.</CardDescription>
                </div>
                {avFresh ? <FreshnessBadge status={avFresh.status} label={avFresh.label} /> : null}
              </CardHeader>
              <CardContent>
                <AvailabilityView availability={av} highlight={slots} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Clarifications</CardTitle>
              <CardDescription>Questions sent to the candidate and how their answers changed the match.</CardDescription>
            </CardHeader>
            <CardContent>
              {clarifications.length === 0 ? (
                <p className="text-sm text-muted-foreground">No clarifications yet.</p>
              ) : (
                <ol className="space-y-3">
                  {clarifications.map((c) => (
                    <li key={c.id} className="rounded-lg border border-border p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm font-medium">“{c.question}”</p>
                        <Badge tone={c.status === "answered" ? "positive" : c.status === "pending" ? "warning" : "neutral"}>{c.status}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Asked {relativeTime(c.createdAt)} by {c.createdBy === "autopilot" ? "Autopilot" : userName(c.createdBy)}
                        {c.status === "pending" ? ` · due ${formatDate(c.dueAt)}` : ""}
                      </p>
                      {c.response ? (
                        <p className="mt-2 text-sm">
                          <span className="text-muted-foreground">Answer:</span>{" "}
                          <span className="font-medium">{typeof c.response.value === "boolean" ? (c.response.value ? "Yes" : "No") : String(c.response.value)}</span>
                          <span className="text-xs text-muted-foreground"> · {relativeTime(c.response.answeredAt)}</span>
                        </p>
                      ) : null}
                      {c.outcomeChange ? (
                        <p className="mt-1 text-xs">
                          Essential outcome: {ESSENTIAL_LABELS[c.outcomeChange.before]} → <span className="font-semibold text-intelligence-text">{ESSENTIAL_LABELS[c.outcomeChange.after]}</span>
                        </p>
                      ) : null}
                      {c.status === "pending" && ctx.can("clarifications:send") ? (
                        <div className="mt-1">
                          <CancelClarificationButton id={c.id} />
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Profile facts</CardTitle>
              <CardDescription>With source and freshness. Nothing is marked verified unless a verification actually happened.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {app.facts.work_rights ? (
                <div className="flex items-center justify-between gap-2">
                  <span>Work rights: {app.facts.work_rights.value.kind === "boolean" && app.facts.work_rights.value.value ? "Yes" : "No"}</span>
                  <EvidenceBadge source={app.facts.work_rights.source} />
                </div>
              ) : null}
              {app.facts.years_experience?.value.kind === "number" ? (
                <div className="flex items-center justify-between gap-2">
                  <span>{app.facts.years_experience.value.value} years’ relevant experience</span>
                  <EvidenceBadge source={app.facts.years_experience.source} />
                </div>
              ) : null}
              {salary ? (
                <div className="flex items-center justify-between gap-2">
                  <span>Expects {formatMoney(salary)}</span>
                  {salaryFresh ? <FreshnessBadge status={salaryFresh.status} label={salaryFresh.status === "fresh" ? "Current" : salaryFresh.label} /> : null}
                </div>
              ) : null}
              {quals.length ? (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground uppercase">Qualifications</p>
                  <ul className="space-y-1.5">
                    {quals.map((q, i) => {
                      const document = q.document ?? cand.qualifications.find((item) => item.name.toLowerCase() === q.name.toLowerCase())?.document;
                      const docId = document?.storageKey.match(/\/(qual_[\w]+)\./)?.[1];
                      return (
                        <li key={i} className="flex items-center justify-between gap-2">
                          <span>
                            {q.name}
                            {q.achievedAt ? <span className="text-xs text-muted-foreground"> · achieved {formatDate(q.achievedAt)}</span> : null}
                            {q.expiresAt ? <span className="text-xs text-muted-foreground"> · expires {formatDate(q.expiresAt)}</span> : null}
                            {docId ? (
                              <>
                                {" "}
                                <Link href={`/employer/candidates/${app.id}/qualifications/${docId}`} className="text-xs text-primary hover:underline">
                                  {document?.fileName ?? "Documentation"}
                                </Link>
                              </>
                            ) : null}
                          </span>
                          <EvidenceBadge source={q.source} />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
              {skills.length ? (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground uppercase">Skills</p>
                  <div className="flex flex-wrap gap-1.5">
                    {skills.map((s) => (
                      <Badge key={s}>{s}</Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {cand.experience.length && !cand.applicantOnly ? (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground uppercase">Experience</p>
                  <ul className="space-y-2">
                    {cand.experience.map((e) => (
                      <li key={e.id}>
                        <p className="font-medium">{e.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {e.employer} · {formatDate(e.startDate, { month: "short", year: "numeric" })} – {e.endDate ? formatDate(e.endDate, { month: "short", year: "numeric" }) : "present"}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {Object.keys(app.answers).length || app.documents.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Application</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {Object.entries(app.answers)
                  .filter(([, v]) => v !== null && typeof v !== "object")
                  .map(([qid, v]) => (
                    <div key={qid}>
                      <p className="text-xs text-muted-foreground">{questionLabels.get(qid) ?? "Question"}</p>
                      <p>{typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)}</p>
                    </div>
                  ))}
                {app.documents.map((d) => (
                  <p key={d.id} className="flex items-center gap-2">
                    <FileText className="size-4 text-muted-foreground" aria-hidden />
                    {d.storageKey.startsWith("demo/") ? (
                      <>
                        {d.fileName}
                        <span className="text-xs text-muted-foreground">(seeded demo record — no file stored)</span>
                      </>
                    ) : (
                      <>
                        <DocumentOpenLink href={`/employer/candidates/${app.id}/documents/${d.id}`} fileName={d.fileName} mimeType={d.mimeType} className="text-primary hover:underline" />
                        <span className="text-xs text-muted-foreground">({Math.round(d.sizeBytes / 1024)} KB, private storage)</span>
                      </>
                    )}
                  </p>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {canIssueOffers ? (
            <Card>
              <CardHeader>
                <CardTitle>Offer and onboarding</CardTitle>
                <CardDescription>Issue an offer for this application, then continue to the synthetic contract and onboarding handover after acceptance.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <IssueOfferForm applications={[{ id: app.id, label: job.title }]} />
                {offers.length ? (
                  <ol className="space-y-3 border-t border-border pt-4">
                    {offers.map((offer) => (
                      <li key={offer.id} className="space-y-2 rounded-lg border border-border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium">
                              Revision {offer.revision} · {offer.roleTitle}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Starts {formatDate(offer.startDate)}
                              {offer.payRateCents ? ` · ${formatMoney({ amount: offer.payRateCents / 100, currency: "AUD", period: "hour" })}` : ""}
                              {" · "}expires {formatDate(offer.expiresAt)}
                            </p>
                          </div>
                          <Badge tone={offer.status === "accepted" ? "positive" : offer.status === "issued" ? "warning" : "neutral"}>{offer.status}</Badge>
                        </div>
                        <OfferEmployerActions
                          offerId={offer.id}
                          status={offer.status}
                          canIssueContract={ctx.can("contracts:issue")}
                          canStartOnboarding={ctx.can("employees:edit") || ctx.can("onboarding:review") || ctx.can("offers:issue")}
                        />
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-muted-foreground">No offers have been issued for this application.</p>
                )}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex-row items-start justify-between gap-2">
              <div>
                <CardTitle>Decision support</CardTitle>
                <CardDescription>The system recommends; your team decides.</CardDescription>
              </div>
              {ctx.can("applications:override") ? <OverrideDialog applicationId={app.id} existing={app.override} /> : null}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {app.override ? (
                <div className="rounded-lg bg-primary-soft/60 p-3">
                  <p className="flex items-center gap-1.5 font-medium">
                    <ShieldCheck className="size-4 text-primary" aria-hidden /> Override: {app.override.decision.replace("_", " ")}
                  </p>
                  <p className="mt-1 text-[13px]">{app.override.reason}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {userName(app.override.by)} · {relativeTime(app.override.at)}
                  </p>
                </div>
              ) : (
                <p className="text-[13px] text-muted-foreground">No override recorded.</p>
              )}
              {interviews.map((i) => (
                <p key={i.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
                  <Link href="/employer/interviews" className="hover:text-primary hover:underline">
                    Interview {formatDateTime(i.scheduledAt, i.timezone)}
                  </Link>
                  <Badge>{i.status.replace("_", " ")}</Badge>
                </p>
              ))}
              {ctx.can("interviews:manage") && app.stage !== "closed" && app.stage !== "hired" ? (
                <ScheduleInterviewDialog applicationId={app.id} candidateName={cand.fullName} timezone={ctx.org.settings.timezone} defaultInterviewer={ctx.user.id} members={review.members} />
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Notes</CardTitle>
              <CardDescription>Private to your organisation.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {ctx.can("notes:write") ? <NoteComposer applicationId={app.id} /> : null}
              <ul className="space-y-3">
                {app.notes.map((n) => (
                  <li key={n.id} className="text-sm">
                    <p className="whitespace-pre-line">{n.body}</p>
                    <p className="text-xs text-muted-foreground">
                      {userName(n.authorId)} · {relativeTime(n.at)}
                    </p>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="relative space-y-3 border-l border-border pl-4">
                {[...app.stageHistory].reverse().map((h, i) => (
                  <li key={i} className="text-[13px]">
                    <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full border-2 border-surface bg-primary" aria-hidden />
                    <p>
                      <span className="font-medium">{STAGE_LABELS[h.to]}</span>
                      <span className="text-muted-foreground"> · {h.by === "system" ? "System" : userName(h.by)}</span>
                    </p>
                    {h.note ? <p className="text-xs text-muted-foreground">{h.note}</p> : null}
                    <p className="text-xs text-muted-foreground">{formatDateTime(h.at)}</p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          {otherApps.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Other applications to {ctx.org.name}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {otherApps.map(({ application: o, jobTitle }) => {
                    return (
                      <li key={o.id} className="flex items-center justify-between gap-2">
                        <Link href={`/employer/candidates/${o.id}`} className="hover:text-primary hover:underline">
                          {jobTitle}
                        </Link>
                        <StageBadge stage={o.stage} />
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
