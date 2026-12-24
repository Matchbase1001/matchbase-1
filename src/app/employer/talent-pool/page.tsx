import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search, ShieldCheck, UserRoundSearch } from "lucide-react";
import { InviteDialog, PoolMenu } from "@/components/talent/talent-actions";
import { InvitePool } from "@/components/talent/invite-pool";
import { PreviewCard } from "@/components/talent/preview-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { EmptyState, NoAccess, PageHeader, UpgradePrompt } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { DEFAULT_PLANS, hasFeature } from "@/lib/billing/plans";
import { ESSENTIAL_LABELS } from "@/lib/domain/labels";
import { WEEKDAYS, type EssentialOutcome, type Weekday } from "@/lib/domain/types";
import { DAY_LABELS } from "@/lib/domain/time";
import { cn, formatNumber, relativeTime } from "@/lib/utils";
import { requireEmployer, visibleJobs } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { userName as demoUserName } from "@/server/queries/employer";
import { listOrgJobs, listOrgMembers } from "@/server/queries/hiring-data";
import { aliasFor, MARKETPLACE_PAGE_SIZE, searchMarketplace } from "@/server/queries/marketplace";

export const metadata: Metadata = { title: "Talent pool" };

const INVITE_STATUS: Record<string, { label: string; tone: "neutral" | "positive" | "warning" | "danger" | "primary" }> = {
  pending: { label: "Awaiting response", tone: "neutral" },
  accepted: { label: "Applied", tone: "positive" },
  declined: { label: "Declined", tone: "danger" },
  info_requested: { label: "Asked a question", tone: "warning" },
  expired: { label: "Expired", tone: "neutral" },
};

const ESSENTIAL_FILTERS: (EssentialOutcome | "")[] = ["", "meets", "needs_review", "insufficient_info", "does_not_meet"];

function talentHref(patch: Record<string, string | undefined>, base: Record<string, string | undefined>) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(base)) if (v) next.set(k, v);
  for (const [k, v] of Object.entries(patch)) {
    if (v) next.set(k, v);
    else next.delete(k);
  }
  const s = next.toString();
  return s ? `/employer/talent-pool?${s}` : "/employer/talent-pool";
}

export default async function TalentPoolPage({ searchParams }: PageProps<"/employer/talent-pool">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const ctx = await requireEmployer();
  if (!ctx.can("marketplace:search")) return <NoAccess description="Your role can't search the talent marketplace." />;
  const gate = hasFeature(ctx.plan, "marketplace_discovery", dataMode() === "supabase" ? DEFAULT_PLANS : db().plans);
  if (!gate.allowed) return <UpgradePrompt feature="Talent marketplace discovery" reason={gate.reason} canManageBilling={ctx.can("billing:manage")} />;

  const live = dataMode() === "supabase";
  const hiring = getHiringRepo();
  const state = live ? null : db();
  const tab = str("tab") === "invitations" ? "invitations" : "search";
  const day = WEEKDAYS.includes(str("day") as Weekday) ? (str("day") as Weekday) : undefined;
  const minYears = Number(str("minYears")) || undefined;
  const essentialRaw = str("essential");
  const essential = (["meets", "does_not_meet", "insufficient_info", "needs_review"] as const).includes(essentialRaw as EssentialOutcome) ? (essentialRaw as EssentialOutcome) : undefined;
  const page = Math.max(1, Number(str("page")) || 1);
  const filters = {
    q: str("q"),
    city: str("city"),
    day,
    minYears,
    pool: str("pool"),
    jobId: str("job"),
    essential,
    page,
    pageSize: MARKETPLACE_PAGE_SIZE,
  };
  const result = await searchMarketplace(ctx.org.id, filters);
  const pools = live ? await hiring.listTalentPools(ctx.org.id) : state!.talentPools.filter((p) => p.orgId === ctx.org.id);
  const orgJobs = live ? await listOrgJobs(ctx) : visibleJobs(ctx);
  const openJobs = orgJobs
    .filter((j) => j.status === "open")
    .map((j) => ({ id: j.id, title: j.title }));
  const invitations = live ? await hiring.listInvitations({ orgId: ctx.org.id }) : state!.candidateInvitations.filter((i) => i.orgId === ctx.org.id);
  const jobTitles = new Map((live ? orgJobs : state!.jobs).map((j) => [j.id, j.title]));
  const members = live ? await listOrgMembers(ctx.org.id) : [];
  const memberNames = new Map(members.map((m) => [m.id, m.name]));
  const userName = (userId: string) => memberNames.get(userId) ?? (live ? "Team member" : demoUserName(userId));
  const applications = live ? await hiring.listApplications(ctx.org.id) : state!.applications;
  const discoverable = live ? await hiring.listDiscoverableCandidates({ viewerOrgId: ctx.org.id }) : state!.candidates;
  const canInvite = ctx.can("marketplace:invite");

  const keep: Record<string, string | undefined> = {
    q: filters.q,
    city: filters.city,
    day,
    minYears: minYears ? String(minYears) : undefined,
    pool: filters.pool,
    job: filters.jobId,
    essential,
    page: page > 1 ? String(page) : undefined,
  };

  const tabLink = (t: string, label: string, count?: number) => (
    <Link
      href={t === "search" ? talentHref({ tab: undefined }, { job: keep.job, pool: keep.pool }) : `/employer/talent-pool?tab=${t}`}
      aria-current={tab === t ? "page" : undefined}
      className={cn("-mb-px border-b-2 px-1 pb-2.5 text-sm font-medium", tab === t ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
    >
      {label}
      {count !== undefined ? <span className="ml-1.5 text-xs text-muted-foreground">{count}</span> : null}
    </Link>
  );

  const previewReturn = new URLSearchParams();
  for (const [k, v] of Object.entries(keep)) if (v) previewReturn.set(k, v);
  const returnQs = previewReturn.toString();

  return (
    <>
      <PageHeader eyebrow="Hiring" title="Discoverable talent" description="People who opted into discovery. You get a privacy-preserving preview — names and contact details only when they apply." />
      <SectionSubnav
        label="Talent views"
        items={[
          { href: "/employer/candidates", label: "Applicants" },
          { href: "/employer/talent-pool", label: "Talent pool" },
        ]}
      />
      <nav aria-label="Talent pool sections" className="mb-5 flex gap-5 border-b border-border">
        {tabLink("search", "Discover", result.discoverable)}
        {tabLink("invitations", "Invitations", invitations.length)}
      </nav>

      {tab === "invitations" ? (
        <Card>
          <CardContent className="px-0 py-0">
            {invitations.length === 0 ? (
              <EmptyState className="border-0" title="No invitations yet" description="Invite discoverable candidates to apply from the Discover tab." />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH className="pl-5">Candidate</TH>
                    <TH>Job</TH>
                    <TH>Status</TH>
                    <TH>Sent</TH>
                    <TH className="pr-5">Their message</TH>
                  </TR>
                </THead>
                <TBody>
                  {invitations.map((i) => {
                    const app = i.status === "accepted" ? applications.find((a) => a.candidateId === i.candidateId && a.jobId === i.jobId) : undefined;
                    const s = INVITE_STATUS[i.status];
                    return (
                      <TR key={i.id}>
                        <TD className="pl-5 text-sm font-medium">
                          {app ? (
                            <Link href={`/employer/candidates/${app.id}`} className="hover:text-primary hover:underline">
                              View application
                            </Link>
                          ) : (
                            aliasFor(i.candidateId)
                          )}
                        </TD>
                        <TD className="text-[13px]">{jobTitles.get(i.jobId)}</TD>
                        <TD>
                          <Badge tone={s.tone}>{s.label}</Badge>
                        </TD>
                        <TD className="text-[13px] text-muted-foreground">
                          {relativeTime(i.sentAt)} by {userName(i.sentBy)}
                        </TD>
                        <TD className="max-w-xs pr-5 text-[13px] text-muted-foreground">{i.candidateMessage ?? "—"}</TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="space-y-5">
            <form method="get" className="space-y-3" role="search" aria-label="Filter candidates">
              {filters.pool ? <input type="hidden" name="pool" value={filters.pool} /> : null}
              <div>
                <label htmlFor="tp-job" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Vacancy for recommendations
                </label>
                <Select id="tp-job" name="job" defaultValue={filters.jobId ?? ""}>
                  <option value="">Select a vacancy…</option>
                  {openJobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor="tp-q" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Skills or experience
                </label>
                <Input id="tp-q" name="q" defaultValue={filters.q} placeholder="e.g. inventory, barista, React" />
              </div>
              <div>
                <label htmlFor="tp-city" className="mb-1 block text-xs font-medium text-muted-foreground">
                  City
                </label>
                <Select id="tp-city" name="city" defaultValue={filters.city ?? ""}>
                  <option value="">Any city</option>
                  {result.cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor="tp-day" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Available on
                </label>
                <Select id="tp-day" name="day" defaultValue={day ?? ""}>
                  <option value="">Any day</option>
                  {WEEKDAYS.map((d) => (
                    <option key={d} value={d}>
                      {DAY_LABELS[d].plural}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor="tp-years" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Minimum years of experience
                </label>
                <Input id="tp-years" name="minYears" type="number" min={0} max={40} defaultValue={minYears ?? ""} />
              </div>
              {result.ranked ? (
                <div>
                  <label htmlFor="tp-essential" className="mb-1 block text-xs font-medium text-muted-foreground">
                    Essential outcome
                  </label>
                  <Select id="tp-essential" name="essential" defaultValue={essential ?? ""}>
                    {ESSENTIAL_FILTERS.map((o) => (
                      <option key={o || "all"} value={o}>
                        {o ? ESSENTIAL_LABELS[o] : "Any essential outcome"}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
              <Button type="submit" className="w-full">
                <Search /> Search
              </Button>
            </form>

            <div>
              <h2 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Saved pools</h2>
              <ul className="space-y-1 text-sm">
                <li>
                  <Link
                    href={talentHref({ pool: undefined, page: undefined }, { ...keep, pool: undefined, page: undefined })}
                    className={cn("block rounded-md px-2 py-1 hover:bg-neutral-bg", !filters.pool && "bg-neutral-bg font-medium")}
                  >
                    Everyone discoverable
                  </Link>
                </li>
                {pools.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={talentHref({ pool: p.id, page: undefined }, { ...keep, pool: p.id, page: undefined })}
                      className={cn("flex justify-between rounded-md px-2 py-1 hover:bg-neutral-bg", filters.pool === p.id && "bg-neutral-bg font-medium")}
                    >
                      <span className="truncate">{p.name}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {p.candidateIds.filter((id) => discoverable.some((c) => c.id === id && c.marketplace.discoverable && !c.marketplace.paused)).length}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {filters.pool && ctx.can("marketplace:invite") ? (
              <InvitePool poolId={filters.pool} poolName={pools.find((p) => p.id === filters.pool)?.name ?? "this"} jobs={openJobs.map((j) => ({ id: j.id, title: j.title }))} />
            ) : null}

            <p className="flex gap-2 rounded-lg bg-intelligence-soft/50 p-3 text-xs text-intelligence-text">
              <ShieldCheck className="size-4 shrink-0" aria-hidden />
              Opening a full preview is recorded and visible to the candidate. Search by skills and availability, never by personal characteristics. Preference scores are alignment with the vacancy —
              not a hiring probability.
            </p>
          </aside>

          <section aria-label="Candidates">
            {!result.ranked ? (
              <p className="mb-3 rounded-lg border border-border bg-surface-subtle px-3 py-2 text-sm text-muted-foreground">
                Select a vacancy to rank people by that role&apos;s essentials, preferences, and shared hours. Until then this is a discoverable directory sorted by profile update.
              </p>
            ) : (
              <p className="mb-3 text-sm text-muted-foreground">
                Ranked for <span className="font-medium text-foreground">{result.job?.title}</span>
                {" · "}
                {formatNumber(result.total)} {result.total === 1 ? "candidate" : "candidates"}
                {result.pool ? ` in ${result.pool.name}` : ""}
                {result.total > 0
                  ? ` · showing ${formatNumber((result.page - 1) * result.pageSize + 1)}–${formatNumber(Math.min(result.page * result.pageSize, result.total))} of ${formatNumber(result.total)}`
                  : null}
                . Missing information stays unknown — never treated as a fail. Scores are preference alignment, not hiring odds.
              </p>
            )}
            {result.ranked ? null : (
              <p className="mb-3 text-sm text-muted-foreground">
                {formatNumber(result.total)} {result.total === 1 ? "candidate" : "candidates"}
                {result.pool ? ` in ${result.pool.name}` : ""}
                {result.total > 0
                  ? ` · showing ${formatNumber((result.page - 1) * result.pageSize + 1)}–${formatNumber(Math.min(result.page * result.pageSize, result.total))} of ${formatNumber(result.total)}`
                  : null}
              </p>
            )}
            {result.previews.length === 0 ? (
              <EmptyState
                icon={<UserRoundSearch />}
                title={result.ranked ? "No matching candidates for this vacancy" : "No matching candidates"}
                description={
                  result.ranked
                    ? "Try fewer filters, or clear the essential outcome. Only opted-in, non-paused profiles appear — and hidden employers stay out."
                    : "Try fewer filters. Only candidates who opted into discovery appear here."
                }
              />
            ) : (
              <>
                <div className="grid gap-3 xl:grid-cols-2">
                  {result.previews.map((p) => {
                    const previewHref = returnQs ? `/employer/talent-pool/${p.id}?${returnQs}${p.rank ? `&rank=${p.rank}` : ""}` : `/employer/talent-pool/${p.id}${p.rank ? `?rank=${p.rank}` : ""}`;
                    return (
                      <PreviewCard
                        key={p.id}
                        p={p}
                        href={previewHref}
                        actions={
                          <>
                            {canInvite ? <InviteDialog candidateId={p.id} alias={p.alias} jobs={openJobs} orgName={ctx.org.name} preferredJobId={filters.jobId} /> : null}
                            <PoolMenu candidateId={p.id} activePoolId={filters.pool} pools={pools.map((pool) => ({ id: pool.id, name: pool.name, has: pool.candidateIds.includes(p.id) }))} />
                            <Link href={previewHref} className="ml-auto text-[13px] text-primary hover:underline">
                              Full preview
                            </Link>
                          </>
                        }
                      />
                    );
                  })}
                </div>
                {result.pages > 1 ? (
                  <div className="mt-4 flex flex-col items-center justify-between gap-3 text-sm sm:flex-row">
                    <p className="text-muted-foreground">
                      Page {result.page} of {result.pages}
                    </p>
                    <div className="flex items-center gap-2">
                      <Button asChild={result.page > 1} variant="secondary" size="sm" disabled={result.page <= 1}>
                        {result.page > 1 ? (
                          <Link href={talentHref({ page: String(result.page - 1) }, keep)}>
                            <ChevronLeft /> Previous
                          </Link>
                        ) : (
                          <span>
                            <ChevronLeft /> Previous
                          </span>
                        )}
                      </Button>
                      <Button asChild={result.page < result.pages} variant="secondary" size="sm" disabled={result.page >= result.pages}>
                        {result.page < result.pages ? (
                          <Link href={talentHref({ page: String(result.page + 1) }, keep)}>
                            Next <ChevronRight />
                          </Link>
                        ) : (
                          <span>
                            Next <ChevronRight />
                          </span>
                        )}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
