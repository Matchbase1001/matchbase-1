import Link from "next/link";
import { ChevronLeft, ChevronRight, LayoutGrid, Rows3, Users } from "lucide-react";
import { ApplicationsTable } from "./applications-table";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/url-filters";
import { ESSENTIAL_LABELS, SOURCE_CHANNEL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import type { EssentialOutcome } from "@/lib/domain/types";
import { cn, formatNumber } from "@/lib/utils";
import type { EmployerContext } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadApplicationsSource } from "@/server/queries/hiring-data";
import { parseApplicationFilters, PIPELINE_STAGES, queryApplications } from "@/server/queries/applications";

type SP = Record<string, string | string[] | undefined>;

function href(base: string, sp: SP, patch: Record<string, string | undefined>) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v) next.set(k, v);
  for (const [k, v] of Object.entries(patch)) {
    if (v) next.set(k, v);
    else next.delete(k);
  }
  const s = next.toString();
  return s ? `${base}?${s}` : base;
}

export async function ApplicationsView({ ctx, sp, basePath, jobId }: { ctx: EmployerContext; sp: SP; basePath: string; jobId?: string }) {
  const f = parseApplicationFilters(sp, jobId);
  const live = dataMode() !== "demo";
  const res = live ? queryApplications(ctx, f, await loadApplicationsSource(ctx, jobId)) : queryApplications(ctx, f);
  const view = sp.view === "cards" ? "cards" : "table";
  const shortlists = (live ? [] : db().shortlists).filter((s) => s.orgId === ctx.org.id && (!jobId || !s.jobId || s.jobId === jobId)).map((s) => ({ id: s.id, name: s.name }));
  const sensitive = ctx.org.settings.pipelineStages.filter((s) => s.sensitive).map((s) => s.id);
  const outcomeTabs: (EssentialOutcome | "all")[] = ["all", "meets", "insufficient_info", "needs_review", "does_not_meet"];
  const ready = f.pool === "ready";
  const totalFacet = Object.values(res.facets.essential).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-4">
      {ready ? (
        <p className="rounded-lg border border-intelligence/25 bg-intelligence-soft/60 px-3 py-2 text-sm text-foreground">
          Full eligible pool: role-fit applicants still before interview or offer, ranked after duplicates, work rights, availability, and remaining essentials. Preference scores are alignment — not
          hiring probability. Applicants already at interview/offer/hired/closed are excluded from this label. The hiring team makes every decision.
        </p>
      ) : null}
      <nav aria-label="Filter by essential outcome" className="flex gap-1 overflow-x-auto">
        {jobId ? (
          <Link
            href={href(basePath, sp, { pool: ready ? undefined : "ready", essential: undefined, page: undefined })}
            aria-current={ready ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap",
              ready ? "bg-intelligence-soft text-intelligence-text shadow-xs ring-1 ring-intelligence/30" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Ready for interview
          </Link>
        ) : null}
        {outcomeTabs.map((o) => {
          const active = !ready && (f.essential ?? "all") === o;
          const n = o === "all" ? totalFacet : res.facets.essential[o];
          return (
            <Link
              key={o}
              href={href(basePath, sp, { essential: o === "all" ? undefined : o, pool: undefined, page: undefined })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap",
                active ? "bg-surface text-foreground shadow-xs ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {o === "all" ? "All" : ESSENTIAL_LABELS[o]} <span className="ml-1 text-xs text-muted-foreground tabular-nums">{formatNumber(n)}</span>
            </Link>
          );
        })}
      </nav>

      <nav aria-label="Filter by hiring stage" data-testid="stage-tabs" className="flex flex-wrap items-center gap-1 border-b border-border pb-2">
        <span className="mr-1 shrink-0 text-xs font-medium text-muted-foreground">Stage</span>
        {(["all", ...PIPELINE_STAGES] as const).map((s) => {
          const active = (f.stage ?? "all") === s;
          const n = s === "all" ? Object.values(res.facets.stage).reduce((a, b) => a + b, 0) : res.facets.stage[s];
          return (
            <Link
              key={s}
              href={href(basePath, sp, { stage: s === "all" ? undefined : s, page: undefined })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-full px-3 py-1 text-[13px] font-medium whitespace-nowrap",
                active ? "bg-primary text-primary-foreground" : n ? "text-foreground hover:bg-surface-subtle" : "text-muted-foreground hover:bg-surface-subtle",
              )}
            >
              {s === "all" ? "All stages" : STAGE_LABELS[s]}{" "}
              <span className={cn("ml-0.5 text-xs tabular-nums", active ? "text-primary-foreground/80" : "text-muted-foreground")}>{formatNumber(n)}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <form role="search" className="flex-1" action={basePath}>
          {Object.entries(sp).map(([k, v]) => (typeof v === "string" && k !== "q" && k !== "page" ? <input key={k} type="hidden" name={k} value={v} /> : null))}
          <label htmlFor="app-search" className="sr-only">
            Search applicants
          </label>
          <input
            id="app-search"
            name="q"
            type="search"
            defaultValue={f.q}
            placeholder="Search by name, skill, suburb…"
            className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-primary/30"
          />
        </form>
        <div className="flex flex-wrap items-center gap-2">
          {!jobId ? (
            <UrlSelect
              param="job"
              label="Job"
              value={f.jobId ?? ""}
              resetParams={["page"]}
              options={[{ value: "", label: "All jobs" }, ...res.jobs.map((j) => ({ value: j.id, label: j.title }))]}
              className="w-52"
            />
          ) : null}
          <UrlSelect
            param="source"
            label="Source"
            value={f.source ?? ""}
            resetParams={["page"]}
            options={[{ value: "", label: "Any source" }, ...Object.entries(SOURCE_CHANNEL_LABELS).map(([v, l]) => ({ value: v, label: l }))]}
            className="w-40"
          />
          <UrlSelect
            param="min"
            label="Minimum preference score"
            value={f.minScore !== undefined ? String(f.minScore) : ""}
            resetParams={["page"]}
            options={[
              { value: "", label: "Any score" },
              { value: "50", label: "Score ≥ 50" },
              { value: "70", label: "Score ≥ 70" },
              { value: "85", label: "Score ≥ 85" },
            ]}
            className="w-32"
          />
          {shortlists.length ? (
            <UrlSelect
              param="shortlist"
              label="Shortlist"
              value={f.shortlistId ?? ""}
              resetParams={["page"]}
              options={[{ value: "", label: "All applicants" }, ...shortlists.map((s) => ({ value: s.id, label: `★ ${s.name}` }))]}
              className="w-52"
            />
          ) : null}
          <UrlSelect
            param="sort"
            label="Sort"
            value={f.sort}
            options={[
              { value: "score", label: "Best match" },
              { value: "recent", label: "Most recent" },
              { value: "missing", label: "Most missing info" },
              { value: "name", label: "Name" },
            ]}
            className="w-40"
          />
          <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="View">
            <Link
              href={href(basePath, sp, { view: undefined })}
              aria-label="Table view"
              aria-current={view === "table" ? "true" : undefined}
              className={cn("rounded p-1.5", view === "table" ? "bg-neutral-bg text-foreground" : "text-muted-foreground")}
            >
              <Rows3 className="size-4" />
            </Link>
            <Link
              href={href(basePath, sp, { view: "cards" })}
              aria-label="Card view"
              aria-current={view === "cards" ? "true" : undefined}
              className={cn("rounded p-1.5", view === "cards" ? "bg-neutral-bg text-foreground" : "text-muted-foreground")}
            >
              <LayoutGrid className="size-4" />
            </Link>
          </div>
        </div>
      </div>

      {res.total === 0 ? (
        <EmptyState
          icon={<Users />}
          title="No applicants match these filters"
          description="Try clearing a filter or widening your search."
          action={
            <Button asChild variant="secondary">
              <Link href={basePath}>Clear filters</Link>
            </Button>
          }
        />
      ) : (
        <>
          <ApplicationsTable
            rows={res.rows}
            showJob={!jobId && !f.jobId}
            perms={{ move: ctx.can("applications:move"), sensitive: ctx.can("applications:move_sensitive"), clarify: ctx.can("clarifications:send"), export: ctx.can("export:run") }}
            shortlists={shortlists}
            sensitiveStages={sensitive}
            view={view}
          />
          <div className="flex flex-col items-center justify-between gap-3 text-sm sm:flex-row">
            <p className="text-muted-foreground">
              Showing {formatNumber((res.page - 1) * f.pageSize + 1)}–{formatNumber(Math.min(res.page * f.pageSize, res.total))} of {formatNumber(res.total)}
              {ctx.can("export:run") ? (
                <>
                  {" · "}
                  <a className="text-primary hover:underline" href={href("/employer/export/applications", sp, { job: f.jobId, page: undefined, view: undefined })}>
                    Export all {formatNumber(res.total)} as CSV
                  </a>
                </>
              ) : null}
            </p>
            <div className="flex items-center gap-2">
              <Button asChild={res.page > 1} variant="secondary" size="sm" disabled={res.page <= 1}>
                {res.page > 1 ? (
                  <Link href={href(basePath, sp, { page: String(res.page - 1) })}>
                    <ChevronLeft /> Previous
                  </Link>
                ) : (
                  <span>
                    <ChevronLeft /> Previous
                  </span>
                )}
              </Button>
              <span className="text-muted-foreground tabular-nums">
                Page {res.page} of {res.pages}
              </span>
              <Button asChild={res.page < res.pages} variant="secondary" size="sm" disabled={res.page >= res.pages}>
                {res.page < res.pages ? (
                  <Link href={href(basePath, sp, { page: String(res.page + 1) })}>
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
        </>
      )}
    </div>
  );
}
