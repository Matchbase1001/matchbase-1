import { AstryxApplications, type AstryxLinkTab, type AstryxUrlFilter } from "@/components/astryx/applications-list";
import { ESSENTIAL_LABELS, SOURCE_CHANNEL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import type { EssentialOutcome } from "@/lib/domain/types";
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
  const outcomes: (EssentialOutcome | "all")[] = ["all", "meets", "insufficient_info", "needs_review", "does_not_meet"];
  const ready = f.pool === "ready";
  const totalFacet = Object.values(res.facets.essential).reduce((a, b) => a + b, 0);
  const stageTotal = Object.values(res.facets.stage).reduce((a, b) => a + b, 0);

  const outcomeTabs: AstryxLinkTab[] = [
    ...(jobId ? [{ value: "ready", label: "Ready for interview", href: href(basePath, sp, { pool: ready ? undefined : "ready", essential: undefined, page: undefined }) }] : []),
    ...outcomes.map((o) => ({
      value: o,
      label: o === "all" ? "All" : ESSENTIAL_LABELS[o],
      count: o === "all" ? totalFacet : res.facets.essential[o],
      href: href(basePath, sp, { essential: o === "all" ? undefined : o, pool: undefined, page: undefined }),
    })),
  ];
  const stageTabs: AstryxLinkTab[] = (["all", ...PIPELINE_STAGES] as const).map((s) => ({
    value: s,
    label: s === "all" ? "All stages" : STAGE_LABELS[s],
    count: s === "all" ? stageTotal : res.facets.stage[s],
    href: href(basePath, sp, { stage: s === "all" ? undefined : s, page: undefined }),
  }));

  const filters: AstryxUrlFilter[] = [
    ...(!jobId
      ? [{ param: "job", label: "Job", value: f.jobId ?? "", resetParams: ["page"], options: [{ value: "", label: "All jobs" }, ...res.jobs.map((j) => ({ value: j.id, label: j.title }))] }]
      : []),
    {
      param: "source",
      label: "Source",
      value: f.source ?? "",
      resetParams: ["page"],
      options: [{ value: "", label: "Any source" }, ...Object.entries(SOURCE_CHANNEL_LABELS).map(([v, l]) => ({ value: v, label: l }))],
    },
    {
      param: "min",
      label: "Minimum preference score",
      value: f.minScore !== undefined ? String(f.minScore) : "",
      resetParams: ["page"],
      options: [
        { value: "", label: "Any score" },
        { value: "50", label: "Score ≥ 50" },
        { value: "70", label: "Score ≥ 70" },
        { value: "85", label: "Score ≥ 85" },
      ],
    },
    ...(shortlists.length
      ? [
          {
            param: "shortlist",
            label: "Shortlist",
            value: f.shortlistId ?? "",
            resetParams: ["page"],
            options: [{ value: "", label: "All applicants" }, ...shortlists.map((s) => ({ value: s.id, label: `★ ${s.name}` }))],
          },
        ]
      : []),
    {
      param: "sort",
      label: "Sort",
      value: f.sort,
      options: [
        { value: "score", label: "Best match" },
        { value: "recent", label: "Most recent" },
        { value: "missing", label: "Most missing info" },
        { value: "roster", label: "Best for the roster" },
        { value: "name", label: "Name" },
      ],
    },
  ];

  return (
    <AstryxApplications
      rows={res.rows.map((r) => ({ ...r }))}
      showJob={!jobId && !f.jobId}
      perms={{ move: ctx.can("applications:move"), sensitive: ctx.can("applications:move_sensitive"), clarify: ctx.can("clarifications:send"), export: ctx.can("export:run") }}
      shortlists={shortlists}
      sensitiveStages={sensitive}
      view={view}
      viewHrefs={{ table: href(basePath, sp, { view: undefined }), cards: href(basePath, sp, { view: "cards" }) }}
      ready={ready}
      outcomeTabs={outcomeTabs}
      outcomeValue={ready ? "ready" : (f.essential ?? "all")}
      stageTabs={stageTabs}
      stageValue={f.stage ?? "all"}
      filters={filters}
      query={f.q ?? ""}
      clearHref={basePath}
      page={res.page}
      pages={res.pages}
      pageSize={f.pageSize}
      total={res.total}
      pageHref={href(basePath, sp, { page: "__PAGE__" })}
      exportHref={ctx.can("export:run") ? href("/employer/export/applications", sp, { job: f.jobId, page: undefined, view: undefined }) : null}
      scopeJobId={jobId}
    />
  );
}
