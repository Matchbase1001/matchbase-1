import { describe, expect, it } from "vitest";
import { baselineIntervalsForPerson, computeCoverage } from "@/lib/workforce/coverage";
import { buildCoverPlans, type PlannerPerson } from "@/lib/workforce/planner";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";

const TZ = "Australia/Sydney";
const at = (day: string, minutes: number) => zonedTimeToUtc(day, minutes, TZ).toISOString();
const span = (day: string, startHour: number, endHour: number) => ({ startsAt: at(day, startHour * 60), endsAt: at(day, endHour * 60) });

const person = (id: string, intervals: { startsAt: string; endsAt: string }[], baseline: { startsAt: string; endsAt: string }[] = []): PlannerPerson => ({
  id,
  name: id,
  kind: "internal",
  status: "eligible_full",
  coveredIntervals: intervals,
  baselineIntervals: baseline,
});

describe("cover baseline does not recount people already on the shift", () => {
  const day = "2026-10-24";
  const shift = { startsAt: span(day, 9, 17).startsAt, endsAt: span(day, 9, 17).endsAt, requiredHeadcount: 3 };
  const ava = { employeeId: "ava", ...span(day, 9, 17) };
  const ben = { employeeId: "ben", ...span(day, 9, 13) };

  it("keeps a 12 worker-hour confirmed shortage and gives Ava zero extra capacity", () => {
    const canonical = computeCoverage(shift, [ava, ben]);
    expect(canonical.uncoveredWorkerMinutes).toBe(12 * 60);
    expect(canonical.gaps.map((g) => g.missing)).toEqual([1, 2]);

    const demand = canonical.gaps.map((g) => ({ startsAt: g.startsAt, endsAt: g.endsAt, required: g.missing }));
    const { best } = buildCoverPlans(demand, [
      person("ava", [span(day, 9, 17)], [span(day, 9, 17)]),
      person("ben", [span(day, 9, 13)], [span(day, 9, 13)]),
      person("new", [span(day, 13, 17)]),
    ]);

    expect(best.contributions.find((c) => c.personId === "ava")).toBeUndefined();
    expect(best.coveredWorkerMinutes).toBe(4 * 60);
    expect(best.remainingWorkerMinutes).toBe(8 * 60);
    expect(best.coveredWorkerMinutes + best.remainingWorkerMinutes).toBe(canonical.uncoveredWorkerMinutes);

    const after = computeCoverage(shift, [ava, ben, { employeeId: "new", ...span(day, 13, 17) }]);
    expect(after.uncoveredWorkerMinutes).toBe(best.remainingWorkerMinutes);
    expect(canonical.uncoveredWorkerMinutes - after.uncoveredWorkerMinutes).toBe(best.coveredWorkerMinutes);
  });

  it("counts a genuine extension and not the hours already assigned", () => {
    const canonical = computeCoverage(shift, [ava, ben]);
    const demand = canonical.gaps.map((g) => ({ startsAt: g.startsAt, endsAt: g.endsAt, required: g.missing }));
    const { best } = buildCoverPlans(demand, [person("ben", [span(day, 9, 17)], [span(day, 9, 13)])]);
    expect(best.contributions).toEqual([expect.objectContaining({ personId: "ben", minutes: 4 * 60 })]);
    expect(best.remainingWorkerMinutes).toBe(8 * 60);
    const after = computeCoverage(shift, [ava, { employeeId: "ben", ...span(day, 9, 17) }]);
    expect(after.uncoveredWorkerMinutes).toBe(8 * 60);
  });

  it("merges overlapping assignments for one person before measuring extra capacity", () => {
    const baseline = baselineIntervalsForPerson(
      [
        { employeeId: "ava", status: "confirmed", ...span(day, 9, 12) },
        { employeeId: "ava", status: "accepted", ...span(day, 11, 15) },
        { employeeId: "ava", status: "withdrawn", ...span(day, 15, 17) },
        { employeeId: "ava", status: "declined", ...span(day, 9, 17) },
      ],
      "ava",
      shift,
    );
    expect(baseline).toEqual([{ startsAt: span(day, 9, 15).startsAt, endsAt: span(day, 9, 15).endsAt }]);
    const canonical = computeCoverage(shift, [
      { employeeId: "ava", ...span(day, 9, 12) },
      { employeeId: "ava", ...span(day, 11, 15) },
    ]);
    const demand = canonical.gaps.map((g) => ({ startsAt: g.startsAt, endsAt: g.endsAt, required: g.missing }));
    const { best } = buildCoverPlans(demand, [person("ava", [span(day, 9, 17)], baseline)]);
    expect(best.coveredWorkerMinutes).toBe(2 * 60);
    expect(best.remainingWorkerMinutes).toBe(canonical.uncoveredWorkerMinutes - 2 * 60);
  });

  it("ignores withdrawn and declined assignments in the planner baseline", () => {
    expect(
      baselineIntervalsForPerson(
        [
          { employeeId: "ava", status: "withdrawn", ...span(day, 9, 17) },
          { employeeId: "ava", status: "declined", ...span(day, 9, 17) },
          { employeeId: "ava", status: "cancelled", ...span(day, 9, 17) },
        ],
        "ava",
        shift,
      ),
    ).toEqual([]);
    const open = computeCoverage(shift, []);
    expect(open.uncoveredWorkerMinutes).toBe(24 * 60);
  });

  it("holds proposed time so the same person is not credited twice, without treating it as confirmed cover", () => {
    const proposed = baselineIntervalsForPerson([{ employeeId: "ava", status: "proposed", ...span(day, 9, 17) }], "ava", shift);
    expect(proposed).toHaveLength(1);
    const confirmedOnly = computeCoverage(shift, []);
    expect(confirmedOnly.uncoveredWorkerMinutes).toBe(24 * 60);
    const { best } = buildCoverPlans(
      [{ ...span(day, 9, 17), required: 1 }],
      [person("ava", [span(day, 9, 17)], proposed)],
    );
    expect(best.coveredWorkerMinutes).toBe(0);
    expect(best.remainingWorkerMinutes).toBe(8 * 60);
  });

  it("keeps an overnight extension on the unassigned side of midnight", () => {
    const start = at("2026-10-23", 22 * 60);
    const mid = at("2026-10-24", 2 * 60);
    const end = at("2026-10-24", 6 * 60);
    const shiftOvernight = { startsAt: start, endsAt: end, requiredHeadcount: 1 };
    const canonical = computeCoverage(shiftOvernight, [{ employeeId: "night", startsAt: start, endsAt: mid }]);
    expect(canonical.uncoveredWorkerMinutes).toBe(4 * 60);
    const { best } = buildCoverPlans(canonical.gaps.map((g) => ({ startsAt: g.startsAt, endsAt: g.endsAt, required: g.missing })), [
      person("night", [{ startsAt: start, endsAt: end }], [{ startsAt: start, endsAt: mid }]),
    ]);
    expect(best.coveredWorkerMinutes).toBe(4 * 60);
    expect(best.remainingWorkerMinutes).toBe(0);
  });

  it("fills existing staff before an external candidate who could cover more hours alone", () => {
    const demand = [{ ...span(day, 9, 17), required: 1 }];
    const { best } = buildCoverPlans(demand, [
      { ...person("ava", [span(day, 9, 13)]), kind: "internal" },
      { ...person("ext", [span(day, 9, 17)]), kind: "candidate", name: "External" },
    ]);
    expect(best.contributions.map((c) => c.personId)).toEqual(["ava", "ext"]);
    expect(best.coveredWorkerMinutes).toBe(8 * 60);
    expect(best.remainingWorkerMinutes).toBe(0);
    expect(best.method).toMatch(/Internal-first/);
    expect(best.contributions.reduce((n, c) => n + c.minutes, 0)).toBe(8 * 60);
  });

  it("uses real elapsed time across the Sydney daylight-saving start", () => {
    const start = at("2026-10-04", 60);
    const end = at("2026-10-04", 4 * 60);
    const elapsedMinutes = (new Date(end).getTime() - new Date(start).getTime()) / 60_000;
    expect(elapsedMinutes).toBe(2 * 60);
    const canonical = computeCoverage({ startsAt: start, endsAt: end, requiredHeadcount: 2 }, [{ employeeId: "early", startsAt: start, endsAt: end }]);
    expect(canonical.uncoveredWorkerMinutes).toBe(elapsedMinutes);
    const { best } = buildCoverPlans(canonical.gaps.map((g) => ({ startsAt: g.startsAt, endsAt: g.endsAt, required: g.missing })), [
      person("early", [{ startsAt: start, endsAt: end }], [{ startsAt: start, endsAt: end }]),
      person("other", [{ startsAt: start, endsAt: end }]),
    ]);
    expect(best.contributions.map((c) => c.personId)).toEqual(["other"]);
    expect(best.coveredWorkerMinutes).toBe(elapsedMinutes);
    expect(best.remainingWorkerMinutes).toBe(0);
  });
});
