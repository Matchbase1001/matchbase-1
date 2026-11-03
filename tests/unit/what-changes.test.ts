import { describe, expect, it } from "vitest";
import type { Employee, LeaveRecord, ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import {
  fingerprintWhatChangesItems,
  previewEmploymentTermChanges,
  previewLeaveDecisionChanges,
  previewOffboardingChanges,
  previewRosterPublishChanges,
  revalidateWhatChanges,
} from "@/lib/workforce/what-changes";

const demand = (id: string, over: Partial<ShiftDemand> = {}): ShiftDemand =>
  ({
    id,
    orgId: "org_x",
    workplaceId: "wp_main",
    workplaceLabel: "Main",
    roleTitle: "Barista",
    requiredSkills: [],
    preferredSkills: [],
    requiredQualifications: [],
    startsAt: "2026-11-10T22:00:00.000Z",
    endsAt: "2026-11-11T06:00:00.000Z",
    timezone: "Australia/Sydney",
    requiredHeadcount: 1,
    breaks: [],
    status: "draft",
    revision: 1,
    createdBy: "usr_x",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...over,
  }) as ShiftDemand;

const emp = (over: Partial<Employee> = {}): Employee =>
  ({
    id: "emp_1",
    orgId: "org_x",
    fullName: "Alex Worker",
    email: "alex@example.com",
    workplaceIds: ["wp_main"],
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
    ...over,
  }) as Employee;

describe("What changes? previews", () => {
  it("previews roster publish people, shifts, overlapping leave, and notifications", () => {
    const leave: LeaveRecord = {
      id: "leave_1",
      employeeId: "emp_1",
      kind: "annual",
      startsAt: "2026-11-10T20:00:00.000Z",
      endsAt: "2026-11-11T08:00:00.000Z",
      status: "approved",
    };
    const preview = previewRosterPublishChanges({
      orgId: "org_x",
      draftShifts: [demand("sh_a"), demand("sh_b", { status: "published" })],
      assignments: [
        {
          id: "asn_1",
          orgId: "org_x",
          shiftId: "sh_a",
          employeeId: "emp_1",
          startsAt: "2026-11-10T22:00:00.000Z",
          endsAt: "2026-11-11T06:00:00.000Z",
          status: "confirmed",
          version: 1,
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        } satisfies ShiftAssignment,
      ],
      employees: [emp({ leave: [leave] })],
    });
    expect(preview.kind).toBe("roster_publish");
    expect(preview.items.some((i) => i.category === "shifts" && i.id === "sh_a")).toBe(true);
    expect(preview.items.some((i) => i.category === "people" && i.id === "emp_1")).toBe(true);
    expect(preview.items.some((i) => i.category === "requests" && i.id === "leave_1")).toBe(true);
    expect(preview.items.some((i) => i.category === "notifications")).toBe(true);
    expect(preview.plannedFingerprint).toMatch(/^wc_/);
  });

  it("revalidates planned vs current fingerprints", () => {
    const a = fingerprintWhatChangesItems([{ category: "people", label: "Alex" }]);
    const b = fingerprintWhatChangesItems([{ category: "people", label: "Blake" }]);
    expect(a).not.toBe(b);
    const ok = revalidateWhatChanges(
      { plannedFingerprint: a, items: [{ category: "people", label: "Alex" }] },
      { plannedFingerprint: a, items: [{ category: "people", label: "Alex" }] },
    );
    expect(ok.stillValid).toBe(true);
    const drift = revalidateWhatChanges(
      { plannedFingerprint: a, items: [{ category: "people", label: "Alex" }] },
      { plannedFingerprint: b, items: [{ category: "people", label: "Blake" }] },
    );
    expect(drift.stillValid).toBe(false);
    expect(drift.diverged.some((d) => d.includes("Alex") || d.includes("Blake"))).toBe(true);
  });

  it("previews leave approve vs decline coverage impact", () => {
    const leave: LeaveRecord = {
      id: "leave_1",
      employeeId: "emp_1",
      kind: "annual",
      startsAt: "2026-11-10T20:00:00.000Z",
      endsAt: "2026-11-11T08:00:00.000Z",
      status: "pending",
    };
    const assignment: ShiftAssignment = {
      id: "asn_1",
      orgId: "org_x",
      shiftId: "sh_a",
      employeeId: "emp_1",
      startsAt: "2026-11-10T22:00:00.000Z",
      endsAt: "2026-11-11T06:00:00.000Z",
      status: "confirmed",
      version: 1,
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    };
    const approve = previewLeaveDecisionChanges({
      orgId: "org_x",
      employee: emp(),
      leave,
      approve: true,
      assignments: [assignment],
      shifts: [demand("sh_a", { status: "published" })],
    });
    expect(approve.items.some((i) => i.category === "shifts")).toBe(true);
    expect(approve.summary).toMatch(/coverage/i);

    const decline = previewLeaveDecisionChanges({
      orgId: "org_x",
      employee: emp(),
      leave,
      approve: false,
      assignments: [assignment],
      shifts: [demand("sh_a", { status: "published" })],
    });
    expect(decline.items.some((i) => i.detail === "No roster change")).toBe(true);
  });

  it("previews employment term and offboarding access effects", () => {
    const terms = previewEmploymentTermChanges({
      orgId: "org_x",
      employee: emp(),
      before: { roleTitle: "Barista", hourlyRateCents: 2800, workplaceIds: ["wp_main"] },
      after: { roleTitle: "Shift lead", hourlyRateCents: 3200, workplaceIds: ["wp_main", "wp_2"] },
    });
    expect(terms.items.some((i) => i.label.includes("Role:"))).toBe(true);
    expect(terms.items.some((i) => i.category === "pay" && i.label.includes("Hourly rate"))).toBe(true);
    expect(terms.items.some((i) => i.category === "access")).toBe(true);

    const off = previewOffboardingChanges({
      orgId: "org_x",
      employee: emp(),
      case_: {
        effectiveEndDate: "2020-01-01",
        futureShiftsDisposition: "withdraw_future",
        retainOrgMembership: false,
        status: "ready",
      },
      assignments: [
        {
          id: "asn_future",
          orgId: "org_x",
          shiftId: "sh_future",
          employeeId: "emp_1",
          startsAt: "2099-01-01T00:00:00.000Z",
          endsAt: "2099-01-01T08:00:00.000Z",
          status: "confirmed",
          version: 1,
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
      now: "2026-11-03T00:00:00.000Z",
    });
    expect(off.items.some((i) => i.category === "access" && /membership revoked/i.test(i.label))).toBe(true);
    expect(off.items.some((i) => i.category === "shifts" && i.id === "asn_future")).toBe(true);
  });
});
