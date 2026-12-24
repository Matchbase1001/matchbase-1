import { describe, expect, it, vi } from "vitest";

/**
 * On the live site, roster shifts must be read into the working state and saved back.
 * Before this fix, shifts made on matchbase.com.au were never stored.
 */

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};

function builder(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let offset = 0;
  let limit = 1000;
  let mode: "select" | "delete" | "update" = "select";
  let patch: Row = {};
  const run = () => {
    const rows = tables[table] ?? [];
    if (mode === "delete") {
      tables[table] = rows.filter((r) => !filters.every((f) => f(r)));
      return { data: null, error: null };
    }
    if (mode === "update") {
      for (const r of rows) if (filters.every((f) => f(r))) Object.assign(r, patch);
      return { data: null, error: null };
    }
    const hit = rows.filter((r) => filters.every((f) => f(r)));
    return { data: hit.slice(offset, offset + limit), error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), b),
    in: (k: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[k])), b),
    or: () => b,
    order: () => b,
    gte: () => b,
    lte: () => b,
    range: (from: number, to: number) => ((offset = from), (limit = to - from + 1), b),
    maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
    delete: () => ((mode = "delete"), b),
    update: (p: Row) => ((mode = "update"), (patch = p), b),
    upsert: async (rows: Row[] | Row) => {
      const list = Array.isArray(rows) ? rows : [rows];
      tables[table] ??= [];
      for (const r of list) {
        const i = tables[table]!.findIndex((x) => x.id === r.id && r.id !== undefined);
        if (i >= 0) tables[table]![i] = { ...tables[table]![i], ...r };
        else tables[table]!.push({ ...r });
      }
      return { data: null, error: null };
    },
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject),
  };
  return b;
}

vi.mock("@/server/supabase/clients", () => ({
  userClient: vi.fn(async () => ({ from: builder })),
  serviceClient: vi.fn(() => ({ from: builder })),
}));

describe("live roster save", () => {
  it("loads shifts, saves new ones and their assignments, and deletes removed ones", async () => {
    tables.organisations = [{ id: "org_1", name: "Down Under Korea", slug: "duk", industry: "Retail", size: "", settings: { timezone: "Australia/Melbourne" }, created_at: "2026-01-01T00:00:00Z" }];
    tables.org_members = [];
    tables.org_workplaces = [{ id: "wp_1", org_id: "org_1", label: "REB", timezone: "Australia/Melbourne", industry: "retail" }];
    tables.employees = [
      { id: "emp_1", org_id: "org_1", full_name: "Jamie Lee", email: "j@example.com", workplace_ids: ["wp_1"], role_title: "Retail", skills: [], qualifications: [], employment_types: ["casual"], start_date: "2026-01-01", status: "active", leave: [], version: 1, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
    ];
    tables.shift_demands = [
      { id: "shf_old", org_id: "org_1", workplace_id: "wp_1", workplace_label: "REB", role_title: "Retail", required_skills: [], preferred_skills: [], required_qualifications: [], starts_at: "2027-02-04T00:00:00Z", ends_at: "2027-02-04T07:00:00Z", timezone: "Australia/Melbourne", required_headcount: 1, breaks: [], status: "draft", revision: 1, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
    ];
    tables.shift_assignments = [];

    const { loadLivePayrollState, persistLivePayrollState } = await import("@/server/payroll/live-workspace");
    const state = await loadLivePayrollState(["org_1"]);
    expect(state.shiftDemands?.map((s) => s.id)).toEqual(["shf_old"]);
    expect(state.shiftDemands?.[0]?.workplaceId).toBe("wp_1");

    // Remove the old shift and add a new one with an assignment.
    state.shiftDemands = [
      {
        id: "shf_new",
        orgId: "org_1",
        workplaceId: "wp_1",
        workplaceLabel: "REB",
        roleTitle: "Retail",
        requiredSkills: [],
        preferredSkills: [],
        requiredQualifications: [],
        startsAt: "2027-02-05T00:00:00Z",
        endsAt: "2027-02-05T07:00:00Z",
        timezone: "Australia/Melbourne",
        requiredHeadcount: 1,
        breaks: [{ startsAt: "2027-02-05T03:00:00Z", endsAt: "2027-02-05T03:30:00Z", paid: false, kind: "meal" }],
        breakPlanNote: "not stored on the shift row",
        createdBy: "user_1",
        status: "draft",
        revision: 1,
        createdAt: "2026-12-24T00:00:00Z",
        updatedAt: "2026-12-24T00:00:00Z",
      },
    ];
    state.shiftAssignments = [
      { id: "asn_1", orgId: "org_1", shiftId: "shf_new", employeeId: "emp_1", startsAt: "2027-02-05T00:00:00Z", endsAt: "2027-02-05T07:00:00Z", status: "proposed", version: 1, plannedBreaks: [], breakPlanNote: "Workplace industry: Retail", createdAt: "2026-12-24T00:00:00Z", updatedAt: "2026-12-24T00:00:00Z" },
    ];
    await persistLivePayrollState(state, ["org_1"]);

    expect(tables.shift_demands!.map((r) => r.id)).toEqual(["shf_new"]);
    const saved = tables.shift_demands![0]!;
    expect(saved).toMatchObject({ org_id: "org_1", workplace_id: "wp_1", status: "draft", required_headcount: 1 });
    expect(saved).not.toHaveProperty("break_plan_note");
    expect(tables.shift_assignments).toHaveLength(1);
    expect(tables.shift_assignments![0]).toMatchObject({ id: "asn_1", shift_id: "shf_new", employee_id: "emp_1", status: "proposed", break_plan_note: "Workplace industry: Retail" });
  });
});

describe("live roster save at scale", () => {
  it("writes only rows that changed", async () => {
    const shift = (i: number) => ({ id: `shf_${i}`, org_id: "org_1", workplace_id: "wp_1", workplace_label: "REB", role_title: "Retail", required_skills: [], preferred_skills: [], required_qualifications: [], starts_at: "2027-02-04T00:00:00.000Z", ends_at: "2027-02-04T07:00:00.000Z", timezone: "Australia/Melbourne", required_headcount: 1, breaks: [], status: "draft", revision: 1, created_at: "2026-12-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z" });
    tables.shift_demands = Array.from({ length: 3000 }, (_, i) => shift(i));
    tables.shift_assignments = [];
    const { loadLivePayrollState, persistLivePayrollState } = await import("@/server/payroll/live-workspace");
    const state = await loadLivePayrollState(["org_1"]);
    expect(state.shiftDemands).toHaveLength(3000);
    const clients = await import("@/server/supabase/clients");
    const spy = vi.mocked(clients.serviceClient);
    const upserts: { table: string; n: number }[] = [];
    spy.mockImplementation((() => ({
      from: (table: string) => {
        const b = builder(table) as Record<string, unknown>;
        const up = b.upsert as (rows: Row[]) => Promise<unknown>;
        b.upsert = (rows: Row[]) => (upserts.push({ table, n: Array.isArray(rows) ? rows.length : 1 }), up(rows));
        return b;
      },
    })) as never);
    state.shiftDemands![5]!.status = "published";
    state.shiftDemands![5]!.revision = 2;
    await persistLivePayrollState(state, ["org_1"]);
    expect(upserts.filter((u) => u.table === "shift_demands")).toEqual([{ table: "shift_demands", n: 1 }]);
    expect(tables.shift_demands!.find((r) => r.id === "shf_5")).toMatchObject({ status: "published", revision: 2 });
    expect(tables.shift_demands).toHaveLength(3000);
  });
});
