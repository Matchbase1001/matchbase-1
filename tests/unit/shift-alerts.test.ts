import { describe, expect, it } from "vitest";
import { lateArrivals, shiftTimes } from "@/lib/workforce/shift-alerts";

const s = (id: string, start: string, end: string) => ({ assignmentId: id, employeeId: `e_${id}`, startsAt: start, endsAt: end });

describe("late arrivals", () => {
  const now = new Date("2027-02-04T23:15:00.000Z").getTime(); // 10:15am Melbourne
  it("flags people 10+ minutes into a shift without a clock-in", () => {
    const shifts = [s("a", "2027-02-04T23:00:00.000Z", "2027-02-05T07:00:00.000Z"), s("b", "2027-02-04T23:00:00.000Z", "2027-02-05T07:00:00.000Z"), s("c", "2027-02-04T23:10:00.000Z", "2027-02-05T07:00:00.000Z")];
    const late = lateArrivals(shifts, [{ employeeId: "e_b", kind: "clock_in", deviceAt: "2027-02-04T22:55:00.000Z" }], now);
    expect(late.map((x) => x.assignmentId)).toEqual(["a"]);
    expect(late[0]!.minutesLate).toBe(15);
  });
  it("ignores yesterday's clock-ins and finished shifts", () => {
    const late = lateArrivals(
      [s("a", "2027-02-04T23:00:00.000Z", "2027-02-05T07:00:00.000Z"), s("old", "2027-02-04T10:00:00.000Z", "2027-02-04T12:00:00.000Z")],
      [{ employeeId: "e_a", kind: "clock_in", deviceAt: "2027-02-03T23:00:00.000Z" }],
      now,
    );
    expect(late.map((x) => x.assignmentId)).toEqual(["a"]);
  });
  it("formats shift times", () => {
    expect(shiftTimes("2027-02-04T23:00:00.000Z", "2027-02-05T07:30:00.000Z", "Australia/Melbourne")).toBe("10am – 6:30pm");
  });
});
