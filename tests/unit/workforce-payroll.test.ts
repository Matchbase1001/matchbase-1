import { describe, expect, it } from "vitest";
import { computeCoverage, internalOption, strictDatedCoverage } from "@/lib/workforce/coverage";
import { zonedParts, zonedTimeToUtc } from "@/lib/workforce/intervals";
import { emptyAvailability, hm } from "@/lib/domain/time";
import { calculatePay, SYNTHETIC_RULE_PACK, UnsupportedPayrollCase } from "@/lib/payroll/calc";
import { generateAba } from "@/lib/payroll/aba";
import { computeReadiness, readinessFingerprint } from "@/lib/workforce/readiness";
import type { Employee, ShiftDemand } from "@/lib/domain/workforce";

const TZ = "Australia/Sydney";
const sat = (min: number) => zonedTimeToUtc("2026-10-24", min, TZ).toISOString(); // a Saturday in Sydney
const shift = (over: Partial<ShiftDemand> = {}): ShiftDemand => ({
  id: "sh1", orgId: "org1", workplaceId: "wp1", workplaceLabel: "Sydney CBD", roleTitle: "Retail Team Member",
  requiredSkills: ["Customer service"], preferredSkills: ["Visual merchandising"], requiredQualifications: [],
  startsAt: sat(hm(9)), endsAt: sat(hm(17)), timezone: TZ, requiredHeadcount: 3, breaks: [], status: "published",
  revision: 1, createdBy: "u1", createdAt: sat(0), updatedAt: sat(0), ...over,
});

function avail(day: "sat", blocks: { start: number; end: number | null }[], status: "available" | "unknown" | "unavailable" = "available") {
  const av = emptyAvailability(TZ);
  av.days[day] = { status, blocks };
  return av;
}

describe("dated interval coverage", () => {
  it("Saturday scenario: 3 needed, 1 full + 1 partial leaves 1 missing then 2 missing", () => {
    const { gaps } = computeCoverage(shift(), [
      { employeeId: "ava", startsAt: sat(hm(9)), endsAt: sat(hm(17)) },
      { employeeId: "ben", startsAt: sat(hm(9)), endsAt: sat(hm(13)) },
    ]);
    expect(gaps).toHaveLength(2);
    expect(gaps[0]).toMatchObject({ missing: 1 });
    expect(gaps[1]).toMatchObject({ missing: 2 });
    expect(new Date(gaps[0]!.startsAt).getTime()).toBe(new Date(sat(hm(9))).getTime());
    expect(new Date(gaps[1]!.startsAt).getTime()).toBe(new Date(sat(hm(13))).getTime());
  });

  it("counts a person once even with overlapping assignments", () => {
    const { segments } = computeCoverage(shift({ requiredHeadcount: 1 }), [
      { employeeId: "ava", startsAt: sat(hm(9)), endsAt: sat(hm(17)) },
      { employeeId: "ava", startsAt: sat(hm(9)), endsAt: sat(hm(17)) },
    ]);
    expect(segments.every((s) => s.assigned === 1)).toBe(true);
  });

  it("strict dated coverage never turns partial or unknown into full cover", () => {
    expect(strictDatedCoverage(avail("sat", [{ start: hm(9), end: hm(13) }]), shift(), TZ).status).toBe("partly_covers");
    expect(strictDatedCoverage(avail("sat", [], "unknown"), shift(), TZ).status).toBe("needs_confirmation");
    expect(strictDatedCoverage(avail("sat", [{ start: hm(9), end: null }]), shift(), TZ).status).toBe("needs_confirmation");
    expect(strictDatedCoverage(avail("sat", [{ start: hm(9), end: hm(17) }]), shift(), TZ).status).toBe("fully_covers");
  });

  it("structured leave exception makes the day unavailable; a legacy note does not", () => {
    const leave = avail("sat", [{ start: hm(9), end: hm(17) }]);
    leave.exceptions = [{ date: "2026-10-24", note: "Leave", kind: "leave" }];
    expect(strictDatedCoverage(leave, shift(), TZ).status).toBe("unavailable");
    const legacy = avail("sat", [{ start: hm(9), end: hm(17) }]);
    legacy.exceptions = [{ date: "2026-10-24", note: "Maybe away" }];
    expect(strictDatedCoverage(legacy, shift(), TZ).status).toBe("needs_confirmation");
  });

  it("handles DST offsets and overnight shifts", () => {
    expect(zonedTimeToUtc("2026-07-15", hm(9), TZ).toISOString()).toBe("2026-07-14T23:00:00.000Z"); // AEST +10
    expect(zonedTimeToUtc("2026-01-15", hm(9), TZ).toISOString()).toBe("2026-01-14T22:00:00.000Z"); // AEDT +11
    const overnight = { startsAt: zonedTimeToUtc("2026-10-24", hm(22), TZ).toISOString(), endsAt: zonedTimeToUtc("2026-10-25", hm(6), TZ).toISOString() };
    const av = emptyAvailability(TZ);
    av.days.sat = { status: "available", blocks: [{ start: hm(22), end: 1440 }] };
    av.days.sun = { status: "available", blocks: [{ start: 0, end: hm(6) }] };
    expect(strictDatedCoverage(av, overnight, TZ).status).toBe("fully_covers");
    expect(zonedParts(overnight.startsAt, TZ).weekday).toBe(5);
  });
});

describe("internal options", () => {
  const employee = (over: Partial<Employee> = {}): Employee => ({
    id: "e1", orgId: "org1", fullName: "Test Person", email: "t@example.demo", workplaceIds: ["wp1"], roleTitle: "Retail Team Member",
    skills: ["Customer service"], qualifications: [], employmentTypes: ["part_time"], startDate: "2026-01-01", status: "active",
    availability: avail("sat", [{ start: hm(9), end: hm(17) }]), leave: [], maxWeeklyHours: 38, rulesVerified: true, version: 1,
    createdAt: sat(0), updatedAt: sat(0), ...over,
  });

  it("preferred skills are never silently mandatory, required skills are", () => {
    expect(internalOption(employee(), shift(), []).status).toBe("eligible_full");
    expect(internalOption(employee({ skills: [] }), shift(), []).status).toBe("unavailable");
  });

  it("without a weekly limit the standard 38-hour week applies, instead of blocking as unverified", () => {
    expect(internalOption(employee({ rulesVerified: false }), shift(), []).status).not.toBe("unverified");
    expect(internalOption(employee({ maxWeeklyHours: undefined }), shift(), []).status).not.toBe("unverified");
  });
});

describe("synthetic payroll calculation (integer cents)", () => {
  it("applies the Saturday penalty and withholds synthetically", () => {
    const r = calculatePay([{ startsAt: sat(hm(9)), endsAt: sat(hm(17)), unpaidBreakMinutes: 60, timezone: TZ }], SYNTHETIC_RULE_PACK);
    // 7h × $32 × 1.25 = $280.00
    expect(r.grossCents).toBe(28_000);
    expect(r.taxCents).toBe(4_200);
    expect(r.netCents).toBe(23_800);
    expect(r.payableMinutes).toBe(420);
  });

  it("fails closed outside the rule pack's effective dates", () => {
    expect(() => calculatePay([{ startsAt: "2020-01-04T09:00:00.000Z", endsAt: "2020-01-04T17:00:00.000Z", unpaidBreakMinutes: 0, timezone: TZ }], SYNTHETIC_RULE_PACK)).toThrow(UnsupportedPayrollCase);
  });
});

describe("ABA generation", () => {
  const cfg = { bankAbbreviation: "WBC", userName: "Demo Employer", userId: "123456", description: "PAYROLL", processingDate: "2026-10-30", traceBsb: "062000", traceAccount: "12345678" };
  const payment = { bsb: "062123", accountNumber: "87654321", accountTitle: "A Nguyen", amountCents: 23_800, lodgementReference: "PAY 2026-10-30", remitterName: "Demo Employer" };

  it("produces 120-char self-balancing records with matching totals and counts", () => {
    const { content, totalCents, recordCount } = generateAba([payment, { ...payment, amountCents: 10_000 }], cfg);
    const lines = content.split("\r\n").filter((l, i, a) => !(i === a.length - 1 && l === ""));
    expect(lines.every((l) => l.length === 120)).toBe(true);
    expect(totalCents).toBe(33_800); // credit total
    expect(recordCount).toBe(3); // 2 credit details + 1 balancing debit (code 13)
    expect(lines[0]!.startsWith("0")).toBe(true);
    // Trailer: net 0 (credits − debits), then credit and debit totals.
    expect(lines.at(-1)).toContain("0000000000" + "0000033800" + "0000033800");
  });

  it("rejects zero payments, bad BSBs and over-length titles instead of truncating", () => {
    expect(() => generateAba([{ ...payment, amountCents: 0 }], cfg)).toThrow(/Zero or negative/);
    expect(() => generateAba([{ ...payment, bsb: "062-123" }], cfg)).toThrow();
    expect(() => generateAba([{ ...payment, accountTitle: "x".repeat(40) }], cfg)).toThrow(/will not be truncated/);
  });
});

describe("payroll readiness", () => {
  const emp: Employee = {
    id: "e1", orgId: "org1", fullName: "Test", email: "t@x.demo", workplaceIds: [], roleTitle: "Retail", skills: [], qualifications: [],
    employmentTypes: ["part_time"], startDate: "2026-01-01", status: "onboarding", leave: [], version: 1, createdAt: sat(0), updatedAt: sat(0),
  };
  it("is computed, and changing inputs invalidates a handoff", () => {
    const blocked = computeReadiness({ employee: emp, onboardingReviewed: false, payDate: "2026-10-30" });
    expect(blocked.payRunEligible).toBe(false);
    expect(blocked.blockers.map((b) => b.code)).toContain("agreement");
    const fp1 = readinessFingerprint(emp, undefined, undefined, SYNTHETIC_RULE_PACK);
    const fp2 = readinessFingerprint({ ...emp, roleTitle: "Changed" }, undefined, undefined, SYNTHETIC_RULE_PACK);
    expect(fp1).not.toBe(fp2);
  });
});
