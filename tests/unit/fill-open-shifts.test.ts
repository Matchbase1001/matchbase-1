import { describe, expect, it } from "vitest";
import { fillOpenShifts, openPlaces } from "@/lib/workforce/fill-open-shifts";
import { emptyAvailability, hm } from "@/lib/domain/time";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";
import type { Employee, ShiftDemand } from "@/lib/domain/workforce";

const TZ = "Australia/Melbourne";
const at = "2026-01-01T00:00:00.000Z";
const sat = (min: number) => zonedTimeToUtc("2027-02-06", min, TZ).toISOString();

function emp(over: Partial<Employee>): Employee {
  return {
    id: "e1", orgId: "org", fullName: "Person", email: "p@x.demo", workplaceIds: ["wp"], roleTitle: "Merch", skills: [], qualifications: [],
    employmentTypes: ["casual"], startDate: "2026-01-01", status: "active", availability: emptyAvailability(TZ), leave: [], rulesVerified: true,
    version: 1, createdAt: at, updatedAt: at, ...over,
  } as Employee;
}
const shift = (over: Partial<ShiftDemand> = {}): ShiftDemand => ({
  id: "s1", orgId: "org", workplaceId: "wp", workplaceLabel: "REB", roleTitle: "Merch floor", requiredSkills: [], preferredSkills: [], requiredQualifications: [],
  startsAt: sat(hm(10)), endsAt: sat(hm(18)), timezone: TZ, requiredHeadcount: 1, breaks: [], status: "draft", revision: 1, createdBy: "m", createdAt: at, updatedAt: at, ...over,
});
const availableSat = () => {
  const av = emptyAvailability(TZ);
  av.days.sat = { status: "available", blocks: [{ start: hm(8), end: hm(20) }] };
  return av;
};
const unavailableSat = () => {
  const av = emptyAvailability(TZ);
  av.days.sat = { status: "unavailable", blocks: [] };
  return av;
};

describe("fill open shifts", () => {
  it("fills a shift you made with someone who is free, before anyone whose availability isn't set", () => {
    const { fills, gaps } = fillOpenShifts({
      shifts: [shift({ requiredHeadcount: 2 })],
      employees: [emp({ id: "unset", fullName: "Una Set" }), emp({ id: "free", fullName: "Fran Free", availability: availableSat() })],
      assignments: [],
    });
    expect(fills.map((f) => [f.employeeId, f.basis])).toEqual([
      ["free", "available"],
      ["unset", "unconfirmed"],
    ]);
    expect(gaps).toEqual([]);
  });

  it("never picks people who said no, are on leave, already working then, or at another workplace", () => {
    const { fills, gaps } = fillOpenShifts({
      shifts: [shift()],
      employees: [
        emp({ id: "no", availability: unavailableSat() }),
        emp({ id: "leave", availability: availableSat(), leave: [{ id: "l", startsAt: sat(hm(0)), endsAt: sat(hm(23)), status: "approved" } as never] }),
        emp({ id: "elsewhere", availability: availableSat(), workplaceIds: ["other"] }),
        emp({ id: "busy", availability: availableSat() }),
      ],
      assignments: [{ employeeId: "busy", shiftId: "other_shift", startsAt: sat(hm(9)), endsAt: sat(hm(12)), status: "confirmed" }],
    });
    expect(fills).toEqual([]);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.missing).toBe(1);
  });

  it("only fills the places still open, and doesn't put one person on two overlapping shifts", () => {
    const a = shift({ id: "a", requiredHeadcount: 2 });
    const b = shift({ id: "b" });
    const { fills } = fillOpenShifts({
      shifts: [a, b],
      employees: [emp({ id: "x", availability: availableSat() }), emp({ id: "y", availability: availableSat() })],
      assignments: [{ employeeId: "x", shiftId: "a", startsAt: a.startsAt, endsAt: a.endsAt, status: "proposed" }],
    });
    expect(openPlaces(a, [{ employeeId: "x", shiftId: "a", startsAt: a.startsAt, endsAt: a.endsAt, status: "proposed" }])).toBe(1);
    expect(fills.map((f) => [f.shiftId, f.employeeId])).toEqual([["a", "y"]]);
  });

  it("spreads hours: the person with fewer hours that week goes first", () => {
    const { fills } = fillOpenShifts({
      shifts: [shift()],
      employees: [emp({ id: "lots", fullName: "A Lots", availability: availableSat() }), emp({ id: "few", fullName: "B Few", availability: availableSat() })],
      assignments: [{ employeeId: "lots", shiftId: "old", startsAt: zonedTimeToUtc("2027-02-02", hm(9), TZ).toISOString(), endsAt: zonedTimeToUtc("2027-02-02", hm(17), TZ).toISOString(), status: "confirmed" }],
    });
    expect(fills[0]!.employeeId).toBe("few");
  });
});

describe("can't-work hours", () => {
  const blocked = (base = emptyAvailability(TZ)) => {
    base.exceptions = [{ date: "2027-02-06", kind: "unavailable", startsAtMinutes: hm(14), endsAtMinutes: hm(16) } as never];
    return base;
  };
  it("someone who can't work 2–4pm isn't put on a shift that covers it", () => {
    const { fills } = fillOpenShifts({ shifts: [shift()], employees: [emp({ id: "a", availability: blocked(availableSat()) })], assignments: [] });
    expect(fills).toEqual([]);
  });
  it("…even when they haven't set the rest of their availability", () => {
    const { fills } = fillOpenShifts({ shifts: [shift()], employees: [emp({ id: "a", availability: blocked() })], assignments: [] });
    expect(fills).toEqual([]);
  });
  it("but they can still take a morning shift that day", () => {
    const morning = shift({ startsAt: sat(hm(9)), endsAt: sat(hm(13)) });
    const { fills } = fillOpenShifts({ shifts: [morning], employees: [emp({ id: "a", availability: blocked(availableSat()) })], assignments: [] });
    expect(fills.map((f) => [f.employeeId, f.basis])).toEqual([["a", "available"]]);
  });
});
