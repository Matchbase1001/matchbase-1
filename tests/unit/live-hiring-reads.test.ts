/**
 * Read models used by the live employer pages. Each runs in Supabase mode, where
 * any demo-store access throws, and is fed rows the way the live loaders return them.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { EmployerContext } from "@/server/auth/session";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    throw new Error(`redirect:${u}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { getEmployerContext, startSession } from "@/server/auth/session";
import { runWithDataMode } from "@/server/db/mode";
import { DEMO_IDS } from "@/server/demo/seed";
import { db } from "@/server/demo/store";
import { parseApplicationFilters, queryApplications } from "@/server/queries/applications";
import { dashboardData } from "@/server/queries/employer";
import { hiringProgress } from "@/server/queries/hiring-progress";

let ctx: EmployerContext;
let rows: ReturnType<typeof snapshot>;

function snapshot() {
  const state = db();
  const jobs = state.jobs.filter((j) => j.orgId === ctx.org.id);
  const ids = new Set(jobs.map((j) => j.id));
  const applications = structuredClone(state.applications.filter((a) => ids.has(a.jobId)));
  const candidateIds = new Set(applications.map((a) => a.candidateId));
  return {
    jobs: structuredClone(jobs),
    applications,
    candidates: structuredClone(state.candidates.filter((c) => candidateIds.has(c.id))),
    clarifications: structuredClone(state.clarifications.filter((c) => ids.has(c.jobId))),
    interviews: structuredClone(state.interviews.filter((i) => ids.has(i.jobId))),
    auditLogs: [],
    shortlists: [],
    importJobs: [],
  };
}

beforeAll(async () => {
  await startSession("usr_maya", DEMO_IDS.northwind);
  ctx = (await getEmployerContext())!;
  rows = snapshot();
});

const live = <T>(fn: () => T) => runWithDataMode("supabase", fn);

describe("live hiring read models", () => {
  it("the demo store is really off limits in these tests", () => {
    expect(() => live(() => db())).toThrow(/forbidden/);
  });

  it("builds the dashboard from loaded rows", () => {
    const d = live(() => dashboardData(ctx, { days: 3650 }, rows));
    const demo = dashboardData(ctx, { days: 3650 });
    expect(demo.totals.applications).toBeGreaterThan(0);
    expect(d.totals.applications).toBe(demo.totals.applications);
    expect(d.totals.activeJobs).toBe(demo.totals.activeJobs);
    expect(d.totals.meets).toBe(demo.totals.meets);
  });

  it("filters and pages the applications table from loaded rows", () => {
    const f = parseApplicationFilters({}, undefined);
    const res = live(() => queryApplications(ctx, f, rows));
    const demo = queryApplications(ctx, f);
    expect(demo.total).toBeGreaterThan(0);
    expect(res.total).toBe(demo.total);
    expect(res.rows.slice(0, 5).map((r) => r.id)).toEqual(demo.rows.slice(0, 5).map((r) => r.id));
  });

  it("summarises a job's hiring progress from loaded rows", () => {
    const job = rows.jobs.find((j) => rows.applications.some((a) => a.jobId === j.id))!;
    const p = live(() => hiringProgress(job, new Date(), rows));
    expect(p).toEqual(hiringProgress(job, new Date()));
  });
});
