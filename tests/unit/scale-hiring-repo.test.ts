import { describe, expect, it, vi } from "vitest";

/**
 * The applicant list at BTS scale against a stand-in for Supabase's Data API:
 * at most 1,000 rows per request and a fixed delay per request.
 */
const LATENCY_MS = 15;
const N = 10_000;
const stats = { requests: 0, inFlight: 0, peak: 0 };

const tables: Record<string, Record<string, unknown>[]> = {
  applications: Array.from({ length: N }, (_, i) => ({
    id: `app_${String(i).padStart(5, "0")}`,
    org_id: "org_1",
    job_id: "job_1",
    candidate_id: `cand_${i}`,
    stage: "applied",
    source: "hosted_form",
    facts: {},
    answers: {},
    marked_for_review: false,
    applied_at: new Date(Date.UTC(2027, 0, 1, 0, 0, i)).toISOString(),
    updated_at: new Date(Date.UTC(2027, 0, 1)).toISOString(),
  })),
  application_stage_changes: Array.from({ length: N * 2 }, (_, i) => ({
    id: `st_${i}`,
    application_id: `app_${String(i >> 1).padStart(5, "0")}`,
    from_stage: null,
    to_stage: "applied",
    by: null,
    note: null,
    at: "2027-01-01T00:00:00.000Z",
  })),
  application_notes: [],
  application_documents: Array.from({ length: N }, (_, i) => ({
    id: `doc_${i}`,
    application_id: `app_${String(i).padStart(5, "0")}`,
    kind: "resume",
    file_name: "cv.pdf",
    mime_type: "application/pdf",
    size_bytes: 1000,
    storage_key: `k${i}`,
    uploaded_at: "2027-01-01T00:00:00.000Z",
  })),
};

function builder(table: string) {
  const filters: Array<(r: Record<string, unknown>) => boolean> = [];
  let offset = 0;
  let limit = 1000;
  const b = {
    select: () => b,
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
    in: (c: string, vs: unknown[]) => {
      const set = new Set(vs);
      filters.push((r) => set.has(r[c]));
      return b;
    },
    order: () => b,
    range: (from: number, to: number) => {
      offset = from;
      limit = Math.min(1000, to - from + 1);
      return b;
    },
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
      stats.requests++;
      stats.inFlight++;
      stats.peak = Math.max(stats.peak, stats.inFlight);
      return new Promise((r) => setTimeout(r, LATENCY_MS))
        .then(() => {
          stats.inFlight--;
          const rows = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
          return { data: rows.slice(offset, offset + limit), error: null };
        })
        .then(resolve, reject);
    },
  };
  return b;
}

vi.mock("@/server/supabase/clients", () => ({
  userClient: vi.fn(async () => ({ from: builder })),
  serviceClient: vi.fn(() => ({ from: builder })),
}));

describe("applicant loading at 10,000 applicants", () => {
  it("returns every applicant, fast enough for a page load", async () => {
    const { createSupabaseHiringRepo } = await import("@/server/db/supabase-hiring-repo");
    const repo = createSupabaseHiringRepo();
    const t = performance.now();
    const apps = await repo.listApplications("org_1", { jobId: "job_1" });
    const ms = performance.now() - t;
    console.log(`[scale] ${apps.length} applications in ${ms.toFixed(0)} ms, ${stats.requests} requests, peak ${stats.peak} at once`);
    expect(apps).toHaveLength(N);
    expect(apps.every((a) => a.stageHistory.length === 2 && a.documents.length === 1)).toBe(true);
    expect(stats.peak).toBeLessThanOrEqual(3 * 6);
    expect(ms).toBeLessThan(5_000);
  }, 60_000);
});
