import { describe, it, expect } from "vitest";
import { db } from "@/server/demo/store";
import { queryApplications, parseApplicationFilters } from "@/server/queries/applications";
import type { ApplicationsSource } from "@/server/queries/applications";

describe("applicant list at BTS scale", () => {
  it("10,000 applicants", async () => {
    const state = db();
    const job = state.jobs.find((j) => state.applications.some((a) => a.jobId === j.id))!;
    const baseApp = state.applications.find((a) => a.jobId === job.id)!;
    const baseCand = state.candidates.find((c) => c.id === baseApp.candidateId)!;
    const N = 10_000;
    const candidates = Array.from({ length: N }, (_, i) => ({ ...baseCand, id: `c${i}`, fullName: `Person ${i}`, email: `p${i}@x.test` }));
    const applications = Array.from({ length: N }, (_, i) => ({ ...baseApp, id: `a${i}`, candidateId: `c${i}`, appliedAt: new Date(Date.now() - i * 1000).toISOString() }));
    const source: ApplicationsSource = { jobs: [job], candidates, applications, clarifications: [], shortlists: [], importJobs: [] };
    const ctx = { org: { id: job.orgId }, user: { id: "u" }, can: () => true } as never;
    for (const label of ["score", "recent", "ready-pool", "search"]) {
      const sp: Record<string, string> = label === "recent" ? { sort: "recent" } : label === "ready-pool" ? { pool: "ready" } : label === "search" ? { q: "person 99" } : {};
      const f = parseApplicationFilters(sp, job.id);
      const t = performance.now();
      const r = queryApplications(ctx, f, source);
      const ms = performance.now() - t;
      console.log(`[perf] ${label}: ${ms.toFixed(0)} ms, total=${r.total}, rss=${(process.memoryUsage().rss / 1e6).toFixed(0)}MB`);
      expect(r.rows.length).toBeLessThanOrEqual(50);
    }
  }, 120_000);
});
