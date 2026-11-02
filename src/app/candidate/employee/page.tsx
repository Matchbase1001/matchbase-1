import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarClock, ClipboardList } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MetricTile, MetricTileGrid, SidebarHero, SurfaceSection } from "@/components/shell/app-page";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { employmentsFor, resolveEmployment } from "@/server/auth/employee";
import { employeeTodayTasks } from "@/server/services/today";
import { AssignmentRespondButtons, ExtraHoursButtons, LeaveForm, OfferRespondButtons, SignContractForm, TaskSubmitButton, TimesheetForm } from "@/components/workforce/actions";
import { AvailabilityView } from "@/components/matching/availability-view";
import { TeamSection } from "@/components/workforce/team-section";
import { gapQueue } from "@/server/services/workforce";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "My Job" };

const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "schedule", label: "My Schedule" },
  { id: "timesheets", label: "My Timesheets" },
  { id: "requests", label: "Requests" },
  { id: "team", label: "Team & Messages" },
  { id: "availability", label: "My Availability" },
  { id: "employment", label: "My Employment" },
] as const;
type WorkView = (typeof VIEWS)[number]["id"];

export default async function CandidateEmployeePage({
  searchParams,
}: {
  searchParams: Promise<{
    employment?: string;
    view?: string;
    shiftId?: string;
    assignmentId?: string;
    timesheetId?: string;
    conversationId?: string;
    highlight?: string;
  }>;
}) {
  // Work portal access comes from an EMPLOYMENT record. An applicant/candidate
  // record is not required (imported employees, direct hires); application
  // identity stays separate and only unlocks the offer/contract sections.
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const user = session.user;
  const state = wf(db());
  const candidate = user.candidateId ? state.candidates.find((c) => c.id === user.candidateId) : undefined;
  const apps = candidate ? state.applications.filter((a) => a.candidateId === candidate.id) : [];
  const appIds = new Set(apps.map((a) => a.id));
  const offers = (state.offers ?? []).filter((o) => appIds.has(o.applicationId));
  const contracts = (state.contracts ?? []).filter((c) => offers.some((o) => o.id === c.offerId));
  // Employee context is explicit: with multiple employers the person chooses;
  // we never silently act on the first record found.
  const employments = employmentsFor(state, user.id, candidate?.id);
  const sp = await searchParams;
  const { employment: requested, view: viewParam, shiftId, assignmentId, timesheetId, conversationId, highlight } = sp;
  const LEGACY: Record<string, WorkView> = { pay: "employment", documents: "employment" };
  const view: WorkView = VIEWS.some((v) => v.id === viewParam) ? (viewParam as WorkView) : (LEGACY[viewParam ?? ""] ?? "overview");
  const employee = resolveEmployment(state, user.id, candidate?.id, requested);
  const tasks = employee ? (state.onboardingTasks ?? []).filter((t) => t.employeeId === employee.id) : [];
  const slips = employee ? (state.payslips ?? []).filter((p) => p.employeeId === employee.id) : [];
  const assignments = employee ? (state.shiftAssignments ?? []).filter((a) => a.employeeId === employee.id) : [];
  const ownTimesheets = employee ? (state.timesheets ?? []).filter((t) => t.employeeId === employee.id).sort((a, b) => b.startsAt.localeCompare(a.startsAt)) : [];
  const demandById = new Map<string, import("@/lib/domain/workforce").ShiftDemand>((state.shiftDemands ?? []).map((d) => [d.id, d]));
  const nowMs = new Date().getTime();
  const upcoming = assignments.filter((a) => a.status !== "declined" && new Date(a.endsAt).getTime() > nowMs).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const nextShift = upcoming[0];
  const orgName = employee ? state.organisations.find((o) => o.id === employee.orgId)?.name ?? "Employer" : "";
  const empQuery = employee ? `employment=${employee.id}&` : "";
  const gettingStarted = !!employee && employee.status !== "active";
  const pendingTimesheets = ownTimesheets.filter((t) => t.status === "submitted" || t.status === "returned").length;
  const pendingLeave = employee ? employee.leave.filter((l) => l.status === "pending").length : 0;
  const overviewTasks = employee ? employeeTodayTasks(state, employee) : [];

  return (
    <>
      <PageHeader
        eyebrow="My Job"
        title={employee ? (gettingStarted ? "Get ready for day one" : `You're on at ${orgName}`) : "Your workplace"}
        description={
          employee
            ? `${employee.roleTitle} · ${employee.status.replaceAll("_", " ")}`
            : "Your workplace opens when you accept a company invitation."
        }
      />
      {!offers.length && !employee ? (
        <div className="space-y-3">
          <EmptyState title="My Job unlocks when you accept an invitation" description="When an employer invites you to join their company and you accept, your workplace — schedule, timesheets, team messages and employment details — appears here. Applying for jobs never creates employment on its own." />
          <p className="text-sm"><Link href="/candidate/invitations" className="font-medium text-primary hover:underline">Check your invitations</Link> · <Link href="/candidate/jobs" className="font-medium text-primary hover:underline">Keep searching jobs</Link></p>
        </div>
      ) : null}
      {employments.length > 1 ? (
        <Card className="mb-4"><CardHeader><CardTitle>Your employers</CardTitle></CardHeader><CardContent>
          <ul className="space-y-1 text-sm">{employments.map((e) => (
            <li key={e.id}><a className="underline" href={`/candidate/employee?employment=${e.id}&view=${view}`}>{e.roleTitle} — {state.organisations.find((o) => o.id === e.orgId)?.name ?? "Employer"}</a>{employee?.id === e.id ? " (selected)" : ""}</li>
          ))}</ul>
          {!employee ? <p className="mt-2 text-sm text-muted-foreground">Choose which employment to view — shifts, time and pay are kept separate per employer.</p> : null}
        </CardContent></Card>
      ) : null}

      {employee || offers.length ? (
        <nav aria-label="My Job views" className="relative mb-6 flex gap-1 overflow-x-auto rounded-xl border border-border/70 bg-surface/60 px-1.5 pt-1.5 backdrop-blur-sm md:hidden">
          {VIEWS.map((v) => (
            <Link
              key={v.id}
              href={`/candidate/employee?${empQuery}view=${v.id}`}
              aria-current={view === v.id ? "page" : undefined}
              className={cn(
                "-mb-px shrink-0 rounded-lg border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                view === v.id
                  ? "border-primary bg-primary-soft/60 text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
              )}
            >
              {v.id === "overview" && gettingStarted ? "Getting started" : v.label}
            </Link>
          ))}
        </nav>
      ) : null}

      {view === "overview" ? (
        <>
          {offers.filter((o) => o.status === "issued").map((o) => (
            <Card key={o.id} className="mb-4"><CardHeader><CardTitle className="flex flex-wrap gap-2">{o.roleTitle} <Badge>{o.status} · revision {o.revision}</Badge></CardTitle>
              <p className="text-sm text-muted-foreground">{o.workplaceLabel} · {o.employmentTypes.join(", ")} · starts {o.startDate} · {o.hoursPerWeek} hrs/week{o.payRateCents ? ` · $${(o.payRateCents / 100).toFixed(2)}/hr (synthetic)` : ""} · expires {o.expiresAt.slice(0, 10)}</p></CardHeader>
              <CardContent><OfferRespondButtons offerId={o.id} revision={o.revision} /></CardContent>
            </Card>
          ))}
          {employee ? (
            <>
              <SidebarHero>
                <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.2fr_auto] lg:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {gettingStarted ? <ClipboardList className="size-5 text-sidebar-muted" aria-hidden /> : <CalendarClock className="size-5 text-sidebar-muted" aria-hidden />}
                      <span className="text-sm font-medium text-sidebar-muted">{gettingStarted ? "Getting started" : "Next shift"}</span>
                      <Badge tone="outline" className="border-white/20 bg-white/10 text-sidebar-foreground">
                        {employee.status.replaceAll("_", " ")}
                      </Badge>
                    </div>
                    <p className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                      {gettingStarted
                        ? "Finish setup before your first shift"
                        : nextShift
                          ? new Date(nextShift.startsAt).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
                          : "No shift rostered yet"}
                    </p>
                    <p className="mt-2 text-sm text-sidebar-muted">
                      {gettingStarted
                        ? `${tasks.filter((t) => t.status === "not_started" || t.status === "needs_changes").length} onboarding task${tasks.filter((t) => t.status === "not_started" || t.status === "needs_changes").length === 1 ? "" : "s"} still open · ${orgName}`
                        : nextShift
                          ? `${new Date(nextShift.endsAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })} · ${demandById.get(nextShift.shiftId)?.workplaceLabel ?? "Workplace"} · ${nextShift.status}`
                          : "When your manager confirms a shift, it lands here."}
                    </p>
                    <div className="mt-6 flex flex-wrap gap-2">
                      <Button asChild className="bg-white text-[#14213d] hover:bg-white/90">
                        <Link href={`/candidate/employee?${empQuery}view=${gettingStarted ? "employment" : "schedule"}`}>
                          {gettingStarted ? "Open onboarding" : "My Schedule"}
                          <ArrowRight />
                        </Link>
                      </Button>
                      <Button asChild variant="ghost" className="text-sidebar-foreground hover:bg-white/10 hover:text-sidebar-foreground">
                        <Link href={`/candidate/employee?${empQuery}view=timesheets`}>Timesheets</Link>
                      </Button>
                    </div>
                  </div>
                </div>
              </SidebarHero>

              <MetricTileGrid>
                <MetricTile href={`/candidate/employee?${empQuery}view=schedule`} label="Upcoming shifts" value={upcoming.length} sub="On your roster" />
                <MetricTile href={`/candidate/employee?${empQuery}view=timesheets`} label="Pending timesheets" value={pendingTimesheets} sub="Awaiting approval" alert={pendingTimesheets > 0} />
                <MetricTile href={`/candidate/employee?${empQuery}view=requests`} label="Leave requests" value={pendingLeave} sub="Waiting on manager" alert={pendingLeave > 0} />
                <MetricTile href={`/candidate/employee?${empQuery}view=employment`} label="Payslips" value={slips.length} sub="Synthetic estimates" />
              </MetricTileGrid>

              <SurfaceSection
                className="mb-4"
                title={gettingStarted ? "Getting started" : "Today"}
                description="What needs you — proposals, onboarding and your next confirmed shift."
              >
                {overviewTasks.length ? (
                  <ul className="space-y-2 text-sm">
                    {overviewTasks.map((x) => (
                      <li key={x.id}>
                        <span className="font-medium">{x.title}</span> — {x.detail}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">Nothing needs your action right now.</p>
                )}
                <p className="mt-4 flex flex-wrap gap-3 text-sm">
                  <Link href={`/candidate/employee?${empQuery}view=schedule`} className="font-medium text-primary hover:underline">My Schedule</Link>
                  <Link href={`/candidate/employee?${empQuery}view=timesheets`} className="font-medium text-primary hover:underline">My Timesheets</Link>
                  <Link href="/candidate/messages?view=team" className="font-medium text-primary hover:underline">Team messages</Link>
                  <Link href={`/candidate/employee?${empQuery}view=requests`} className="font-medium text-primary hover:underline">Requests</Link>
                  <Link href={`/candidate/employee?${empQuery}view=employment`} className="font-medium text-primary hover:underline">My Employment</Link>
                </p>
              </SurfaceSection>
            </>
          ) : null}
        </>
      ) : null}

      {view === "schedule" && employee ? (
        <Card className="mb-4"><CardHeader><CardTitle>My Schedule</CardTitle></CardHeader><CardContent>
          <p className="mb-2 text-xs text-muted-foreground">These are rostered shifts your employer has assigned or proposed — different from your general availability. Cancelled or changed shifts are marked.</p>
          {assignments.length ? <ul className="space-y-1.5 text-sm">{[...assignments].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((a) => { const d = demandById.get(a.shiftId); const brk = d ? d.breaks.reduce((s, b) => s + (!b.paid ? Math.max(0, Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60000)) : 0), 0) : 0; const focused = (assignmentId && a.id === assignmentId) || (shiftId && a.shiftId === shiftId); return <li key={a.id} id={`assignment-${a.id}`} className={cn("flex flex-wrap items-center gap-2 rounded-md px-1 py-1", focused && "bg-primary-soft ring-1 ring-primary")}><span className={d?.status === "cancelled" ? "line-through" : undefined}>{new Date(a.startsAt).toLocaleString("en-AU")} – {new Date(a.endsAt).toLocaleString("en-AU")} · {d?.roleTitle ?? employee.roleTitle} · {d?.workplaceLabel ?? ""}{brk ? ` · ${brk}m unpaid break` : ""} · <span className="font-medium">{a.status}</span>{d?.status === "cancelled" ? " · shift cancelled by employer" : ""}</span>{a.status === "proposed" ? <AssignmentRespondButtons assignmentId={a.id} /> : null}{a.status === "accepted" ? <span className="text-muted-foreground">accepted — waiting for employer confirmation</span> : null}</li>; })}</ul> : <p className="text-sm text-muted-foreground">No shifts assigned yet.</p>}
        </CardContent></Card>
      ) : null}

      {view === "timesheets" && employee ? (
        <>
          <Card className="mb-4"><CardHeader><CardTitle>My Timesheets</CardTitle></CardHeader><CardContent>
            <p className="mb-2 text-xs text-muted-foreground">Hours from confirmed roster shifts appear here automatically for pay. Manual submissions are only for unrostered or exceptional work and need manager approval.</p>
            {ownTimesheets.length ? <ul className="space-y-1.5 text-sm">{ownTimesheets.map((t) => { const mins = Math.max(0, Math.round((new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime()) / 60000) - (t.unpaidBreakMinutes ?? t.breaks.reduce((s, b) => s + (!b.paid ? Math.max(0, Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60000)) : 0), 0))); const focused = timesheetId === t.id; return <li key={t.id} id={`timesheet-${t.id}`} className={cn("rounded-md px-1 py-1", focused && "bg-primary-soft ring-1 ring-primary")}>{new Date(t.startsAt).toLocaleDateString("en-AU")} · {t.roleTitle} · {t.workplaceLabel} · {(mins / 60).toFixed(2)} hrs · <span className="font-medium">{t.status}</span>{t.source === "roster" ? " · from roster" : ""}{t.status === "approved" ? " (ready for pay — not paid until your employer confirms payment)" : " (awaiting approval)"}{t.returnReason ? ` · returned: ${t.returnReason}` : ""}</li>; })}</ul> : <p className="text-sm text-muted-foreground">No timesheets yet — confirmed shifts will show up here.</p>}
          </CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle>Exception timesheet</CardTitle><p className="text-sm text-muted-foreground">Only if you worked hours that were not on the roster. You cannot re-enter hours already sent from a confirmed shift.</p></CardHeader><CardContent><TimesheetForm employeeId={employee.id} /></CardContent></Card>
        </>
      ) : null}

      {view === "team" && employee ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Workplace conversations with {orgName} only — separate from hiring messages. Team chat opens once your employment is activated by your employer.</p>
          <TeamSection userId={user.id} orgId={employee.orgId} conversationId={conversationId} />
        </div>
      ) : null}

      {view === "availability" && employee ? (
        <Card className="mb-4"><CardHeader><CardTitle>My Availability</CardTitle></CardHeader><CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">This is your general availability from your Matchbase profile — what managers use when rostering. It is not a confirmed shift. Changes you save in your profile apply to your workplaces.</p>
          {candidate ? <><AvailabilityView availability={candidate.availability} /><p><Link href="/candidate/availability" className="font-medium text-primary hover:underline">Update my availability</Link></p></> : employee.availability ? <AvailabilityView availability={employee.availability} /> : <p className="text-sm text-muted-foreground">No availability recorded yet — ask your manager how to set it.</p>}
        </CardContent></Card>
      ) : null}

      {view === "employment" && employee ? (
        <>
          <Card className="mb-4"><CardHeader><CardTitle className="flex flex-wrap gap-2">My Employment <Badge>{employee.status}</Badge></CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
            <p><span className="font-medium">Company:</span> {orgName}</p>
            <p><span className="font-medium">Position:</span> {employee.roleTitle}</p>
            <p><span className="font-medium">Employment type:</span> {employee.employmentTypes.join(", ")}</p>
            <p><span className="font-medium">Start date:</span> {employee.startDate}</p>
            <p><span className="font-medium">Workplaces:</span> {employee.workplaceIds.map((id) => state.organisations.find((o) => o.id === employee.orgId)?.workplaces?.find((w) => w.id === id)?.label ?? id).join(", ") || "—"}</p>
            {employee.endDate ? <p><span className="font-medium">End date:</span> {employee.endDate.slice(0, 10)}</p> : null}
          </CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle>Onboarding & setup</CardTitle></CardHeader><CardContent><ul className="space-y-1.5 text-sm">{tasks.map((t) => <li key={t.id} className="flex flex-wrap items-center gap-2"><span className="flex-1">{t.label} — {t.status.replaceAll("_", " ")}</span>{t.status === "not_started" || t.status === "needs_changes" ? <TaskSubmitButton taskId={t.id} /> : null}</li>)}</ul>
            <p className="mt-2 text-xs text-muted-foreground">Payroll setup in this demo records status only. Never enter a real TFN, bank account or super member number here.</p>
          </CardContent></Card>
          {contracts.length ? <Card className="mb-4"><CardHeader><CardTitle>Agreements</CardTitle></CardHeader><CardContent className="space-y-3">{contracts.map((c) => <div key={c.id} className="space-y-2"><p className="text-sm">Contract · {c.status} · {c.legalEntity} <Badge tone="warning">synthetic template</Badge></p>{c.status === "issued" ? <><pre className="whitespace-pre-wrap rounded-lg bg-surface-subtle p-3 text-xs">{c.content}</pre><SignContractForm contractId={c.id} /></> : null}{c.signatures.map((s, i) => <p key={i} className="text-xs text-muted-foreground">Signed by {s.signerName} at {s.signedAt} (synthetic)</p>)}</div>)}<p className="text-xs text-muted-foreground">Signing here is a synthetic demonstration only — it is not a live legally-binding signing service.</p></CardContent></Card> : null}
          {slips.length ? <Card><CardHeader><CardTitle>My payslips (synthetic)</CardTitle></CardHeader><CardContent><ul className="space-y-1 text-sm">{slips.map((s) => <li key={s.id}>Gross ${(s.grossCents / 100).toFixed(2)} · tax ${(s.taxCents / 100).toFixed(2)} · super ${(s.superCents / 100).toFixed(2)} · net ${(s.netCents / 100).toFixed(2)} (SYNTHETIC — an estimate until verified calculation exists; no bank-arrival promise)</li>)}</ul></CardContent></Card> : <Card><CardHeader><CardTitle>Pay</CardTitle></CardHeader><CardContent><p className="text-sm text-muted-foreground">No payslips yet. Approved timesheets appear here once your employer finalises a pay run.</p></CardContent></Card>}
        </>
      ) : null}

      {view === "requests" && employee ? (
        <>
          <Card className="mb-4"><CardHeader><CardTitle>Leave & absences</CardTitle></CardHeader><CardContent className="space-y-3">
            <LeaveForm employmentId={employee.id} />
            {employee.leave.length ? <ul className="space-y-1 text-sm">{employee.leave.map((l) => <li key={l.id} id={`leave-${l.id}`} className={cn("rounded-md px-1 py-0.5", highlight === l.id && "bg-primary-soft ring-1 ring-primary")}>{l.kind} · {new Date(l.startsAt).toLocaleString("en-AU")} – {new Date(l.endsAt).toLocaleString("en-AU")} · <span className="font-medium">{l.status}</span>{l.reportedAbsence ? " (reported absence)" : ""}</li>)}</ul> : null}
          </CardContent></Card>
          <Card className="mb-4"><CardHeader><CardTitle>Extra hours</CardTitle></CardHeader><CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">Open shifts at your employer that still need people. Requesting never assigns you — your manager decides, then confirms on the roster. Your other employers&rsquo; shifts are never shown here.</p>
            {(() => {
              const myRequests = (state.extraHoursRequests ?? []).filter((r) => r.employeeId === employee.id);
              const open = gapQueue(state, employee.orgId).filter((g) => new Date(g.startsAt) > new Date());
              return <>
                {open.length ? <ul className="space-y-1.5 text-sm">{open.map((g) => { const mine = myRequests.find((r) => r.shiftId === g.shiftId && r.status === "pending"); return <li key={g.key} className="flex flex-wrap items-center gap-2"><span>{g.roleTitle} · {new Date(g.startsAt).toLocaleString("en-AU")} – {new Date(g.endsAt).toLocaleString("en-AU")} · needs {g.missing} more</span>{mine ? <ExtraHoursButtons requestId={mine.id} status={mine.status} /> : <ExtraHoursButtons shiftId={g.shiftId} />}</li>; })}</ul> : <p className="text-sm text-muted-foreground">No open shifts right now.</p>}
                {myRequests.length ? <ul className="space-y-1 text-sm">{myRequests.map((r) => <li key={r.id} id={`xhr-${r.id}`} className={cn("rounded-md px-1 py-0.5", highlight === r.id && "bg-primary-soft ring-1 ring-primary")}>Request · <span className="font-medium">{r.status}</span> · {new Date(r.createdAt).toLocaleDateString("en-AU")}</li>)}</ul> : null}
              </>;
            })()}
          </CardContent></Card>
        </>
      ) : null}

{/* Offers awaiting a response stay actionable on Overview. */}
    </>
  );
}
