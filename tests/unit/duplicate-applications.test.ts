import { describe, expect, it, vi } from "vitest";

const calls: Array<{ table: string; ops: Array<[string, unknown[]]> }> = [];
let candidateRows: Array<{ id: string }> = [];
let applicationRows: Array<{ id: string }> = [];

function builder(table: string) {
  const entry = { table, ops: [] as Array<[string, unknown[]]> };
  calls.push(entry);
  const b: Record<string, unknown> = {};
  for (const op of ["select", "ilike", "eq", "in", "limit"]) {
    b[op] = (...args: unknown[]) => {
      entry.ops.push([op, args]);
      return b;
    };
  }
  b.then = (resolve: (v: unknown) => unknown) => resolve({ data: table === "candidates" ? candidateRows : applicationRows, error: null });
  return b;
}

vi.mock("@/server/supabase/clients", () => ({
  userClient: vi.fn(async () => ({ from: builder })),
  serviceClient: vi.fn(() => ({ from: builder })),
}));

describe("duplicate applications by email", () => {
  it("live: finds an earlier application under any letter case, with server access", async () => {
    const { createSupabaseHiringRepo } = await import("@/server/db/supabase-hiring-repo");
    const repo = createSupabaseHiringRepo();
    candidateRows = [{ id: "cand_1" }, { id: "cand_2" }];
    applicationRows = [{ id: "app_9" }];
    calls.length = 0;
    expect(await repo.hasApplicationForEmail("job_1", " Jane_Doe%@Example.com ")).toBe(true);
    const [cands, apps] = calls;
    expect(cands.table).toBe("candidates");
    expect(cands.ops.find(([op]) => op === "ilike")?.[1]).toEqual(["email", "Jane\\_Doe\\%@Example.com"]);
    expect(apps.table).toBe("applications");
    expect(apps.ops).toContainEqual(["eq", ["job_id", "job_1"]]);
    expect(apps.ops).toContainEqual(["in", ["candidate_id", ["cand_1", "cand_2"]]]);
  });

  it("live: no matching person means no duplicate, and no second query", async () => {
    const { createSupabaseHiringRepo } = await import("@/server/db/supabase-hiring-repo");
    candidateRows = [];
    calls.length = 0;
    expect(await createSupabaseHiringRepo().hasApplicationForEmail("job_1", "new@example.com")).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("demo: matches the same email on the same job only", async () => {
    const { db } = await import("@/server/demo/store");
    const { createDemoHiringRepo } = await import("@/server/db/demo-hiring-repo");
    const state = db();
    const app = state.applications[0];
    const person = state.candidates.find((c) => c.id === app.candidateId)!;
    const repo = createDemoHiringRepo();
    expect(await repo.hasApplicationForEmail(app.jobId, person.email.toUpperCase())).toBe(true);
    expect(await repo.hasApplicationForEmail(app.jobId, "nobody@example.com")).toBe(false);
    expect(await repo.hasApplicationForEmail("job_that_does_not_exist", person.email)).toBe(false);
  });
});
