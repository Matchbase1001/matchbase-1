import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestWorkplaceAvailability, submitWorkplaceAvailability } from "@/server/actions/workplace-availability";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { emptyAvailability } from "@/lib/domain/time";
import { chooseWorkplace, workplaceAvailabilityReady } from "@/lib/workforce/workplace-selection";
import type { Employee } from "@/lib/domain/workforce";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
    },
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

const state = () => db() as DemoState;
function signInAs(userId: string, orgId?: string) {
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));
}

function employment(partial: Partial<Employee> & Pick<Employee, "id" | "status">): Employee {
  return {
    orgId: "org",
    fullName: "A",
    email: "a@example.com",
    workplaceIds: [],
    roleTitle: "Role",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    leave: [],
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

describe("workplace selection", () => {
  it("enters the only live workplace and asks when there are two", () => {
    const one = [employment({ id: "a", status: "active" })];
    expect(chooseWorkplace(one).employee?.id).toBe("a");
    expect(chooseWorkplace(one).needsChoice).toBe(false);
    const two = [employment({ id: "a", status: "active" }), employment({ id: "b", status: "onboarding" })];
    expect(chooseWorkplace(two).needsChoice).toBe(true);
    expect(chooseWorkplace(two, undefined, "b").needsChoice).toBe(true);
    expect(chooseWorkplace(two, "b").employee?.id).toBe("b");
    expect(chooseWorkplace(two, "ended-id").needsChoice).toBe(true);
  });

  it("does not restore an ended workplace from memory", () => {
    const rows = [employment({ id: "live", status: "active" }), employment({ id: "old", status: "ended" })];
    expect(chooseWorkplace(rows, undefined, "old").employee?.id).toBe("live");
    expect(chooseWorkplace(rows, "old").employee?.id).toBe("old");
  });

  it("treats an existing schedule as already submitted", () => {
    expect(workplaceAvailabilityReady({})).toBe(false);
    expect(workplaceAvailabilityReady({ availability: emptyAvailability() })).toBe(true);
  });
});

describe("independent workplace availability", () => {
  const warehouseId = "emp_avail_warehouse_test";

  beforeEach(() => {
    jar.clear();
    const s = state();
    s.availabilityRequests = (s.availabilityRequests ?? []).filter((request) => request.employmentId !== warehouseId);
    s.employees = (s.employees ?? []).filter((employee) => employee.id !== warehouseId);
    s.notifications = s.notifications.filter((note) => !note.sourceKey?.includes(warehouseId));
  });

  function jonasWorkplace() {
    const existing = state().employees!.find((item) => item.userId === "usr_sam" && item.orgId === "org_northwind" && item.status !== "ended" && item.status !== "inactive");
    if (existing) return existing;
    const created: Employee = {
      id: "emp_sam_northwind_avail",
      orgId: "org_northwind",
      userId: "usr_sam",
      candidateId: "cand_sam",
      fullName: "Jonah Kim",
      email: "jonah.kim@example.demo",
      workplaceIds: ["wp_northwind_sydney"],
      roleTitle: "Retail Team Member",
      skills: [],
      qualifications: [],
      employmentTypes: ["casual"],
      startDate: "2026-01-01",
      status: "active",
      leave: [],
      version: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    state().employees!.push(created);
    return created;
  }

  it("keeps a copied workplace schedule independent from Hiring and from a second workplace", async () => {
    const cafe = jonasWorkplace();
    const savedAvailability = structuredClone(cafe.availability);
    const savedSubmittedAt = cafe.availabilitySubmittedAt;
    const hiring = state().candidates.find((c) => c.id === "cand_sam")!.availability;
    const originalTimezone = hiring.timezone;
    const now = new Date().toISOString();
    state().employees!.push({
      id: warehouseId,
      orgId: "org_avail_test",
      userId: "usr_sam",
      candidateId: "cand_avail_warehouse_test",
      fullName: "Availability Test",
      email: "avail-warehouse@example.test",
      workplaceIds: [],
      roleTitle: "Warehouse Assistant",
      skills: [],
      qualifications: [],
      employmentTypes: ["casual"],
      startDate: "2026-11-01",
      status: "active",
      leave: [],
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    signInAs("usr_sam");
    try {
      const saved = await submitWorkplaceAvailability({ employmentId: cafe.id, availability: structuredClone(hiring), replace: true });
      expect(saved.ok).toBe(true);
      hiring.timezone = "Pacific/Auckland";
      expect(state().employees!.find((e) => e.id === cafe.id)!.availability?.timezone).not.toBe("Pacific/Auckland");
      const copied = await submitWorkplaceAvailability({
        employmentId: warehouseId,
        availability: structuredClone(state().employees!.find((e) => e.id === cafe.id)!.availability!),
      });
      expect(copied.ok).toBe(true);
      const cafeRow = state().employees!.find((e) => e.id === cafe.id)!;
      cafeRow.availability = { ...cafeRow.availability!, timezone: "Australia/Perth" };
      expect(state().employees!.find((e) => e.id === warehouseId)!.availability?.timezone).not.toBe("Australia/Perth");
      expect((await submitWorkplaceAvailability({ employmentId: warehouseId, availability: emptyAvailability("Australia/Sydney") })).ok).toBe(false);
    } finally {
      hiring.timezone = originalTimezone;
      const row = state().employees!.find((e) => e.id === cafe.id);
      if (row) {
        row.availability = savedAvailability;
        row.availabilitySubmittedAt = savedSubmittedAt;
      }
      state().employees = state().employees!.filter((e) => e.id !== warehouseId);
    }
  });

  it("sends one availability request to that employment and completes it on submit", async () => {
    const cafe = jonasWorkplace();
    const savedAvailability = structuredClone(cafe.availability);
    const savedSubmittedAt = cafe.availabilitySubmittedAt;
    cafe.availability = undefined;
    cafe.availabilitySubmittedAt = undefined;
    state().availabilityRequests = (state().availabilityRequests ?? []).filter((request) => request.employmentId !== cafe.id);
    try {
      signInAs("usr_andy", "org_hybe");
      expect((await requestWorkplaceAvailability(cafe.id)).ok).toBe(false);
      signInAs("usr_maya", "org_northwind");
      const first = await requestWorkplaceAvailability(cafe.id);
      const second = await requestWorkplaceAvailability(cafe.id);
      expect(first.ok && first.data?.status).toBe("created");
      expect(second.ok && second.data?.status).toBe("pending");
      expect(state().availabilityRequests!.filter((r) => r.employmentId === cafe.id && r.status === "pending")).toHaveLength(1);
      const note = state().notifications.find((n) => n.sourceKey === `availability:request:${cafe.id}`);
      expect(note?.userId).toBe("usr_sam");
      expect(note?.href).toContain(`employment=${cafe.id}`);
      signInAs("usr_sam");
      const hiring = state().candidates.find((c) => c.id === "cand_sam")!.availability;
      expect((await submitWorkplaceAvailability({ employmentId: cafe.id, availability: structuredClone(hiring) })).ok).toBe(true);
      expect(state().availabilityRequests!.find((r) => r.employmentId === cafe.id && r.status === "completed")).toBeTruthy();
    } finally {
      const row = state().employees!.find((e) => e.id === cafe.id);
      if (row) {
        row.availability = savedAvailability;
        row.availabilitySubmittedAt = savedSubmittedAt;
      }
      state().availabilityRequests = (state().availabilityRequests ?? []).filter((request) => request.employmentId !== cafe.id);
      state().notifications = state().notifications.filter((note) => note.sourceKey !== `availability:request:${cafe.id}`);
    }
  });
});
