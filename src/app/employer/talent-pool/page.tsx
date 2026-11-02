import type { Metadata } from "next";
import Link from "next/link";
import { Search, ShieldCheck, UserRoundSearch } from "lucide-react";
import { InviteDialog, PoolMenu } from "@/components/talent/talent-actions";
import { PreviewCard } from "@/components/talent/preview-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { EmptyState, NoAccess, PageHeader, UpgradePrompt } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { hasFeature } from "@/lib/billing/plans";
import { WEEKDAYS, type Weekday } from "@/lib/domain/types";
import { DAY_LABELS } from "@/lib/domain/time";
import { cn, formatNumber, relativeTime } from "@/lib/utils";
import { requireEmployer, visibleJobs } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { userName } from "@/server/queries/employer";
import { aliasFor, searchMarketplace } from "@/server/queries/marketplace";

export const metadata: Metadata = { title: "Talent pool" };

const INVITE_STATUS: Record<string, { label: string; tone: "neutral" | "positive" | "warning" | "danger" | "primary" }> = {
  pending: { label: "Awaiting response", tone: "neutral" },
  accepted: { label: "Applied", tone: "positive" },
  declined: { label: "Declined", tone: "danger" },
  info_requested: { label: "Asked a question", tone: "warning" },
  expired: { label: "Expired", tone: "neutral" },
};

export default async function TalentPoolPage({ searchParams }: PageProps<"/employer/talent-pool">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const ctx = await requireEmployer();
  if (!ctx.can("marketplace:search")) return <NoAccess description="Your role can't search the talent marketplace." />;
  const gate = hasFeature(ctx.plan, "marketplace_discovery", db().plans);
  if (!gate.allowed) return <UpgradePrompt feature="Talent marketplace discovery" reason={gate.reason} canManageBilling={ctx.can("billing:manage")} />;

  const state = db();
  const tab = str("tab") === "invitations" ? "invitations" : "search";
  const day = WEEKDAYS.includes(str("day") as Weekday) ? (str("day") as Weekday) : undefined;
  const minYears = Number(str("minYears")) || undefined;
  const filters = { q: str("q"), city: str("city"), day, minYears, pool: str("pool") };
  const result = searchMarketplace(ctx.org.id, filters);
  const pools = state.talentPools.filter((p) => p.orgId === ctx.org.id);
  const openJobs = visibleJobs(ctx)
    .filter((j) => j.status === "open")
    .map((j) => ({ id: j.id, title: j.title }));
  const invitations = state.candidateInvitations.filter((i) => i.orgId === ctx.org.id);
  const jobTitles = new Map(state.jobs.map((j) => [j.id, j.title]));
  const canInvite = ctx.can("marketplace:invite");

  const tabLink = (t: string, label: string, count?: number) => (
    <Link
      href={t === "search" ? "/employer/talent-pool" : `/employer/talent-pool?tab=${t}`}
      aria-current={tab === t ? "page" : undefined}
      className={cn("-mb-px border-b-2 px-1 pb-2.5 text-sm font-medium", tab === t ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
    >
      {label}
      {count !== undefined ? <span className="ml-1.5 text-xs text-muted-foreground">{count}</span> : null}
    </Link>
  );

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="Discoverable talent"
        description="People who opted into discovery. You get a privacy-preserving preview — names and contact details only when they apply."
      />
      <SectionSubnav label="Talent views" items={[{ href: "/employer/candidates", label: "Applicants" }, { href: "/employer/talent-pool", label: "Talent pool" }]} />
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
                    const app = i.status === "accepted" ? state.applications.find((a) => a.candidateId === i.candidateId && a.jobId === i.jobId) : undefined;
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
              <Button type="submit" className="w-full">
                <Search /> Search
              </Button>
            </form>

            <div>
              <h2 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Saved pools</h2>
              <ul className="space-y-1 text-sm">
                <li>
                  <Link href="/employer/talent-pool" className={cn("block rounded-md px-2 py-1 hover:bg-neutral-bg", !filters.pool && "bg-neutral-bg font-medium")}>
                    Everyone discoverable
                  </Link>
                </li>
                {pools.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={`/employer/talent-pool?pool=${p.id}`}
                      className={cn("flex justify-between rounded-md px-2 py-1 hover:bg-neutral-bg", filters.pool === p.id && "bg-neutral-bg font-medium")}
                    >
                      <span className="truncate">{p.name}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {p.candidateIds.filter((id) => state.candidates.some((c) => c.id === id && c.marketplace.discoverable && !c.marketplace.paused)).length}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <p className="flex gap-2 rounded-lg bg-intelligence-soft/50 p-3 text-xs text-intelligence-text">
              <ShieldCheck className="size-4 shrink-0" aria-hidden />
              Opening a full preview is recorded and visible to the candidate. Search by skills and availability, never by personal characteristics.
            </p>
          </aside>

          <section aria-label="Candidates">
            <p className="mb-3 text-sm text-muted-foreground">
              {formatNumber(result.total)} {result.total === 1 ? "candidate" : "candidates"}
              {result.pool ? ` in ${result.pool.name}` : ""}
              {result.total > result.previews.length ? ` · showing the ${result.previews.length} most recently updated` : ""}
            </p>
            {result.previews.length === 0 ? (
              <EmptyState icon={<UserRoundSearch />} title="No matching candidates" description="Try fewer filters. Only candidates who opted into discovery appear here." />
            ) : (
              <div className="grid gap-3 xl:grid-cols-2">
                {result.previews.map((p) => (
                  <PreviewCard
                    key={p.id}
                    p={p}
                    actions={
                      <>
                        {canInvite ? <InviteDialog candidateId={p.id} alias={p.alias} jobs={openJobs} orgName={ctx.org.name} /> : null}
                        <PoolMenu candidateId={p.id} activePoolId={filters.pool} pools={pools.map((pool) => ({ id: pool.id, name: pool.name, has: pool.candidateIds.includes(p.id) }))} />
                        <Link href={`/employer/talent-pool/${p.id}`} className="ml-auto text-[13px] text-primary hover:underline">
                          Full preview
                        </Link>
                      </>
                    }
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
