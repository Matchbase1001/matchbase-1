import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const employeeRows = [
  {
    id: "emp_prod_1",
    org_id: "org_prod",
    user_id: "usr_prod",
    full_name: "Prod Employee",
    email: "prod@example.com",
    workplace_ids: ["wp_1"],
    role_title: "Barista",
    skills: [],
    qualifications: [],
    employment_types: ["casual"],
    start_date: "2026-01-01",
    status: "active",
    leave: [],
    version: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  },
];

function chainable(result: { data: unknown; error: null }) {
  const api: Record<string, unknown> = {};
  const self = () => api;
  for (const m of ["select", "eq", "or", "order", "limit", "in"]) {
    api[m] = vi.fn(self);
  }
  api.maybeSingle = vi.fn(async () => result);
  api.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
  return api;
}

const userFrom = vi.fn((table: string) => {
  if (table === "employees") return chainable({ data: employeeRows, error: null });
  if (table === "notifications") return chainable({ data: [], error: null });
  return chainable({ data: [], error: null });
});

const serviceFrom = vi.fn((table: string) => {
  if (table === "organisations") {
    return chainable({
      data: { id: "org_prod", name: "Prod Org", settings: { timezone: "Australia/Sydney" } },
      error: null,
    });
  }
  if (table === "org_workplaces") {
    return chainable({ data: [{ id: "wp_1", label: "Main" }], error: null });
  }
  return chainable({ data: [], error: null });
});

vi.mock("@/server/supabase/clients", () => ({
  userClient: vi.fn(async () => ({ from: userFrom, auth: { getUser: async () => ({ data: { user: null } }) } })),
  serviceClient: vi.fn(() => ({ from: serviceFrom })),
}));

vi.mock("@/server/auth/session", () => ({
  getSessionUser: vi.fn(async () => ({
    user: {
      id: "usr_prod",
      email: "prod@example.com",
      name: "Prod Employee",
      createdAt: "2026-01-01T00:00:00.000Z",
      isDemo: false,
    },
  })),
  requireEmployer: vi.fn(async () => {
    throw new Error("requireEmployer should not run for owned correction path");
  }),
  AuthorizationError: class AuthorizationError extends Error {},
}));

vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: () => undefined,
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));

const insertAttendanceCorrection = vi.fn(async (correction: { id: string }) => correction);
const listAttendanceCorrections = vi.fn(async () => []);
const markPayRunNeedsRecalculation = vi.fn(async () => true);

vi.mock("@/server/db", async () => {
  const actual = await vi.importActual<typeof import("@/server/db")>("@/server/db");
  return {
    ...actual,
    getWorkforceRepo: vi.fn(() => ({
      listEmployees: vi.fn(async () => [
        {
          id: "emp_prod_1",
          orgId: "org_prod",
          userId: "usr_prod",
          fullName: "Prod Employee",
          email: "prod@example.com",
          workplaceIds: ["wp_1"],
          roleTitle: "Barista",
          skills: [],
          qualifications: [],
          employmentTypes: ["casual"],
          startDate: "2026-01-01",
          status: "active",
          leave: [],
          version: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ]),
      listShiftDemands: vi.fn(async () => []),
      listShiftAssignments: vi.fn(async () => []),
      listTimesheets: vi.fn(async () => []),
      listAttendanceEvents: vi.fn(async () => []),
      listAttendanceCorrections,
      listShiftSwapRequests: vi.fn(async () => []),
      listExtraHoursRequests: vi.fn(async () => []),
      getEmployee: vi.fn(async () => null),
      insertAttendanceCorrection,
      markPayRunNeedsRecalculation,
    })),
  };
});

import { env } from "@/config/env";
import { __resetWorkforceRepoCacheForTests } from "@/server/db";
import { db } from "@/server/demo/store";
import { listEmploymentsForUser, loadOrganisationBrief, loadOrgWorkforce } from "@/server/queries/workplace";
import { resolveEmploymentFromList } from "@/server/auth/employee";
import { requestAttendanceCorrection } from "@/server/actions/attendance";

describe("workplace / employee portal production reads (no demo store)", () => {
  const previous = env.APP_DATA_MODE;
  const previousUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const previousAnon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const previousService = env.SUPABASE_SERVICE_ROLE_KEY;

  beforeEach(() => {
    const mutable = env as {
      APP_DATA_MODE: "demo" | "supabase";
      NEXT_PUBLIC_SUPABASE_URL?: string;
      NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
      SUPABASE_SERVICE_ROLE_KEY?: string;
    };
    mutable.APP_DATA_MODE = "supabase";
    mutable.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    mutable.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    mutable.SUPABASE_SERVICE_ROLE_KEY = "service";
    __resetWorkforceRepoCacheForTests();
    userFrom.mockClear();
    serviceFrom.mockClear();
    insertAttendanceCorrection.mockClear();
    listAttendanceCorrections.mockClear();
    markPayRunNeedsRecalculation.mockClear();
  });

  afterEach(() => {
    const mutable = env as {
      APP_DATA_MODE: "demo" | "supabase";
      NEXT_PUBLIC_SUPABASE_URL?: string;
      NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
      SUPABASE_SERVICE_ROLE_KEY?: string;
    };
    mutable.APP_DATA_MODE = previous;
    mutable.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    mutable.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousAnon;
    mutable.SUPABASE_SERVICE_ROLE_KEY = previousService;
    __resetWorkforceRepoCacheForTests();
  });

  it("listEmploymentsForUser uses supabase clients and never calls db()", async () => {
    expect(() => db()).toThrow(/forbidden when APP_DATA_MODE=supabase/);
    const employments = await listEmploymentsForUser("usr_prod");
    expect(userFrom).toHaveBeenCalledWith("employees");
    expect(employments).toHaveLength(1);
    expect(employments[0]?.id).toBe("emp_prod_1");
    expect(resolveEmploymentFromList(employments)?.id).toBe("emp_prod_1");
    expect(() => db()).toThrow(/forbidden when APP_DATA_MODE=supabase/);
  });

  it("loadOrganisationBrief uses service client and never calls db()", async () => {
    const org = await loadOrganisationBrief("org_prod");
    expect(serviceFrom).toHaveBeenCalledWith("organisations");
    expect(org?.name).toBe("Prod Org");
    expect(org?.workplaces[0]?.label).toBe("Main");
    expect(() => db()).toThrow(/forbidden when APP_DATA_MODE=supabase/);
  });

  it("loadOrgWorkforce uses getWorkforceRepo and never calls db()", async () => {
    const bundle = await loadOrgWorkforce("org_prod");
    expect(bundle.employees).toHaveLength(1);
    expect(listAttendanceCorrections).toHaveBeenCalledWith("org_prod");
    expect(bundle.attendanceCorrections).toEqual([]);
    expect(() => db()).toThrow(/forbidden when APP_DATA_MODE=supabase/);
  });

  it("requestAttendanceCorrection uses repo in supabase without touching demo store", async () => {
    const result = await requestAttendanceCorrection({
      id: "atc_prod_stable_001",
      employmentId: "emp_prod_1",
      reason: "Forgot to clock out after close",
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data?.correctionId).toBe("atc_prod_stable_001");
    expect(insertAttendanceCorrection).toHaveBeenCalled();
    expect(() => db()).toThrow(/forbidden when APP_DATA_MODE=supabase/);
  });
});
