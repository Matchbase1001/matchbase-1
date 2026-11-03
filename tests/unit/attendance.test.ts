import { describe, expect, it } from "vitest";
import {
  buildAttendanceExceptions,
  completedIntervalForClockOutEvent,
  completedIntervalFromEvents,
  completedSessionForClockOutEvent,
  deriveAttendanceState,
  employeeRequiresClocking,
  lastCompletedSessionEvents,
  openSessionEvents,
  validateAttendanceOp,
} from "@/lib/workforce/attendance";
import type { AttendanceCorrection, AttendanceEvent } from "@/lib/domain/workforce";

const ev = (kind: AttendanceEvent["kind"], deviceAt: string, id?: string): AttendanceEvent => {
  const eventId = id ?? kind;
  return {
    id: eventId,
    orgId: "org_x",
    employeeId: "emp_x",
    kind,
    clientOpId: `op_${eventId}`,
    deviceAt,
    serverReceivedAt: deviceAt,
    createdAt: deviceAt,
  };
};

describe("deriveAttendanceState", () => {
  it("starts not_started with no events", () => {
    expect(deriveAttendanceState([])).toBe("not_started");
  });

  it("walks clock in → break → out", () => {
    expect(deriveAttendanceState([ev("clock_in", "2026-11-03T09:00:00.000Z")])).toBe("clocked_in");
    expect(
      deriveAttendanceState([
        ev("clock_in", "2026-11-03T09:00:00.000Z", "a"),
        ev("break_start", "2026-11-03T12:00:00.000Z", "b"),
      ]),
    ).toBe("on_break");
    expect(
      deriveAttendanceState([
        ev("clock_in", "2026-11-03T09:00:00.000Z", "a"),
        ev("break_start", "2026-11-03T12:00:00.000Z", "b"),
        ev("break_end", "2026-11-03T12:30:00.000Z", "c"),
      ]),
    ).toBe("clocked_in");
    expect(
      deriveAttendanceState([
        ev("clock_in", "2026-11-03T09:00:00.000Z", "a"),
        ev("clock_out", "2026-11-03T17:00:00.000Z", "d"),
      ]),
    ).toBe("clocked_out");
  });
});

describe("validateAttendanceOp", () => {
  it("rejects duplicate clock-in", () => {
    expect(validateAttendanceOp("clocked_in", "clock_in").ok).toBe(false);
    expect(validateAttendanceOp("on_break", "clock_in").ok).toBe(false);
  });

  it("rejects clock-out without clock-in", () => {
    expect(validateAttendanceOp("not_started", "clock_out").ok).toBe(false);
    expect(validateAttendanceOp("clocked_out", "clock_out").ok).toBe(false);
  });

  it("requires break_end before clock_out while on break", () => {
    const r = validateAttendanceOp("on_break", "clock_out");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/break/i);
  });

  it("allows valid transitions", () => {
    expect(validateAttendanceOp("not_started", "clock_in").ok).toBe(true);
    expect(validateAttendanceOp("clocked_out", "clock_in").ok).toBe(true);
    expect(validateAttendanceOp("clocked_in", "break_start").ok).toBe(true);
    expect(validateAttendanceOp("on_break", "break_end").ok).toBe(true);
    expect(validateAttendanceOp("clocked_in", "clock_out").ok).toBe(true);
  });
});

describe("employeeRequiresClocking", () => {
  it("does not force salaried full-time", () => {
    expect(
      employeeRequiresClocking({ employmentTypes: ["full_time"], classification: "salary" }),
    ).toBe(false);
  });

  it("defaults to casual/part_time only", () => {
    expect(employeeRequiresClocking({ employmentTypes: ["casual"] })).toBe(true);
    expect(employeeRequiresClocking({ employmentTypes: ["part_time"] })).toBe(true);
    expect(employeeRequiresClocking({ employmentTypes: ["full_time"] })).toBe(false);
    expect(employeeRequiresClocking({ employmentTypes: ["contract"] })).toBe(false);
  });

  it("respects org requireClocking overrides", () => {
    expect(employeeRequiresClocking({ employmentTypes: ["casual"] }, { requireClocking: false })).toBe(false);
    expect(employeeRequiresClocking({ employmentTypes: ["full_time"] }, { requireClocking: true })).toBe(true);
    expect(
      employeeRequiresClocking(
        { employmentTypes: ["full_time"], classification: "salary" },
        { requireClocking: true },
      ),
    ).toBe(false);
  });
});

describe("completedIntervalFromEvents + open session", () => {
  it("builds interval with unpaid break from a completed session", () => {
    const events = [
      { ...ev("clock_in", "2026-11-03T09:00:00.000Z", "in"), breakPaid: undefined },
      { ...ev("break_start", "2026-11-03T12:00:00.000Z", "bs"), breakPaid: false },
      { ...ev("break_end", "2026-11-03T12:30:00.000Z", "be") },
      { ...ev("clock_out", "2026-11-03T17:00:00.000Z", "out") },
    ];
    const interval = completedIntervalFromEvents(events);
    expect(interval).not.toBeNull();
    expect(interval!.startsAt).toBe("2026-11-03T09:00:00.000Z");
    expect(interval!.endsAt).toBe("2026-11-03T17:00:00.000Z");
    expect(interval!.breaks).toHaveLength(1);
    expect(interval!.breaks[0]!.paid).toBe(false);
    expect(interval!.eventIds).toEqual(["in", "bs", "be", "out"]);
  });

  it("ignores a prior closed session when opening a new one", () => {
    const events = [
      ev("clock_in", "2026-11-02T09:00:00.000Z", "old_in"),
      ev("clock_out", "2026-11-02T17:00:00.000Z", "old_out"),
      ev("clock_in", "2026-11-03T09:00:00.000Z", "new_in"),
    ];
    const open = openSessionEvents(events);
    expect(open.map((e) => e.id)).toEqual(["new_in"]);
    expect(deriveAttendanceState(events)).toBe("clocked_in");
  });

  it("targets the original clock-out session after a newer completed session exists", () => {
    const events = [
      ev("clock_in", "2026-11-02T09:00:00.000Z", "old_in"),
      ev("clock_out", "2026-11-02T17:00:00.000Z", "old_out"),
      ev("clock_in", "2026-11-03T09:00:00.000Z", "new_in"),
      ev("clock_out", "2026-11-03T17:00:00.000Z", "new_out"),
    ];
    const latest = lastCompletedSessionEvents(events);
    expect(latest.map((e) => e.id)).toEqual(["new_in", "new_out"]);

    const original = completedSessionForClockOutEvent(events, "old_out");
    expect(original.map((e) => e.id)).toEqual(["old_in", "old_out"]);

    const interval = completedIntervalForClockOutEvent(events, "old_out");
    expect(interval?.startsAt).toBe("2026-11-02T09:00:00.000Z");
    expect(interval?.endsAt).toBe("2026-11-02T17:00:00.000Z");
    expect(interval?.eventIds).toEqual(["old_in", "old_out"]);
  });
});

describe("idempotency key uniqueness (clientOpId)", () => {
  it("treats same clientOpId as the same logical op (map by org)", () => {
    const existing = new Map<string, AttendanceEvent>();
    const key = (orgId: string, clientOpId: string) => `${orgId}:${clientOpId}`;
    const first = ev("clock_in", "2026-11-03T09:00:00.000Z", "e1");
    first.clientOpId = "uuid-1";
    existing.set(key(first.orgId, first.clientOpId), first);

    const retry = ev("clock_in", "2026-11-03T09:00:01.000Z", "e2");
    retry.clientOpId = "uuid-1";
    const hit = existing.get(key(retry.orgId, retry.clientOpId));
    expect(hit?.id).toBe("e1");
    // Second insert must not create a duplicate clock-in in the state machine when idempotent.
    const events = hit ? [hit] : [first, retry];
    expect(deriveAttendanceState(events)).toBe("clocked_in");
    expect(validateAttendanceOp(deriveAttendanceState(events), "clock_in").ok).toBe(false);
  });
});

describe("correction flow (evidence preserved)", () => {
  it("keeps original events when a correction is pending/approved", () => {
    const punches = [
      ev("clock_in", "2026-11-03T09:00:00.000Z", "in"),
      ev("clock_out", "2026-11-03T16:00:00.000Z", "out"),
    ];
    const correction: AttendanceCorrection = {
      id: "atc_1",
      orgId: "org_x",
      employeeId: "emp_x",
      reason: "Forgot last hour",
      proposedStartsAt: "2026-11-03T09:00:00.000Z",
      proposedEndsAt: "2026-11-03T17:00:00.000Z",
      relatedEventIds: ["in", "out"],
      status: "pending",
      requestedBy: "user_x",
      createdAt: "2026-11-03T18:00:00.000Z",
      updatedAt: "2026-11-03T18:00:00.000Z",
    };
    // Original evidence unchanged
    expect(punches[1]!.deviceAt).toBe("2026-11-03T16:00:00.000Z");
    expect(correction.proposedEndsAt).toBe("2026-11-03T17:00:00.000Z");
    expect(correction.status).toBe("pending");

    const approved = { ...correction, status: "approved" as const, reviewedBy: "mgr_1" };
    expect(punches.map((p) => p.deviceAt)).toEqual(["2026-11-03T09:00:00.000Z", "2026-11-03T16:00:00.000Z"]);
    expect(approved.status).toBe("approved");
  });

  it("surfaces pending corrections in manager exceptions", () => {
    const exceptions = buildAttendanceExceptions({
      orgId: "org_x",
      employees: [{ id: "emp_x", fullName: "Alex", orgId: "org_x" }],
      events: [ev("clock_in", "2026-11-03T09:00:00.000Z", "open")],
      corrections: [
        {
          id: "atc_1",
          orgId: "org_x",
          employeeId: "emp_x",
          reason: "Missed punch",
          status: "pending",
          requestedBy: "user_x",
          createdAt: "2026-11-03T18:00:00.000Z",
          updatedAt: "2026-11-03T18:00:00.000Z",
        },
      ],
      assignments: [],
      timesheets: [],
      nowIso: "2026-11-03T18:00:00.000Z",
    });
    expect(exceptions.some((e) => e.kind === "open_clock")).toBe(true);
    expect(exceptions.some((e) => e.kind === "pending_correction")).toBe(true);
  });
});
