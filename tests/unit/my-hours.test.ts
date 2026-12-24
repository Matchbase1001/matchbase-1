import { describe, expect, it } from "vitest";
import { mondayOf, weeksOfHours } from "@/lib/workforce/my-hours";

const at = (date: string, time: string) => new Date(`${date}T${time}:00+11:00`).toISOString();

describe("weeksOfHours", () => {
  it("adds rostered, worked and waiting minutes per local day and week", () => {
    const w = weeksOfHours({
      timeZone: "Australia/Melbourne",
      firstWeek: "2027-02-01",
      weeks: 2,
      planned: [
        { startsAt: at("2027-02-01", "09:00"), paidMinutes: 450 },
        { startsAt: at("2027-02-03", "23:30"), paidMinutes: 240 },
        { startsAt: at("2027-02-09", "10:00"), paidMinutes: 300 },
      ],
      worked: [{ startsAt: at("2027-02-01", "09:05"), paidMinutes: 440 }],
      waiting: [{ startsAt: at("2027-02-05", "12:00"), paidMinutes: 180 }],
    });
    expect(w[0]!.plannedMinutes).toBe(690);
    expect(w[0]!.workedMinutes).toBe(440);
    expect(w[0]!.waitingMinutes).toBe(180);
    expect(w[0]!.days[2]).toEqual({ date: "2027-02-03", plannedMinutes: 240, workedMinutes: 0, waitingMinutes: 0 });
    expect(w[1]!.weekStart).toBe("2027-02-08");
    expect(w[1]!.plannedMinutes).toBe(300);
  });

  it("finds the Monday of a week", () => {
    expect(mondayOf("2027-02-07")).toBe("2027-02-01");
    expect(mondayOf("2027-02-08")).toBe("2027-02-08");
  });
});
