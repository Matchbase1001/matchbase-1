import { describe, expect, it } from "vitest";
import type { Employee } from "@/lib/domain/workforce";
import { estimateLabourCost, rulesForIndustry } from "@/lib/workforce/labour-cost";

const at = (date: string, time: string) => new Date(`${date}T${time}:00+11:00`).toISOString();
const emp = (id: string, type: "casual" | "part_time", rate?: number) => ({ id, orgId: "o", fullName: id, email: "", employmentTypes: [type], hourlyRateCents: rate, workplaceIds: [], qualifications: [], skills: [], leave: [] }) as unknown as Employee;

describe("estimateLabourCost (retail)", () => {
  it("prices Saturday casual and weekday evening permanent hours with super", () => {
    const c = estimateLabourCost({
      shifts: [
        { shiftId: "s1", employeeId: "cas", startsAt: at("2027-02-06", "10:00"), endsAt: at("2027-02-06", "14:00") },
        { shiftId: "s2", employeeId: "pt", startsAt: at("2027-02-03", "16:00"), endsAt: at("2027-02-03", "20:00") },
        { shiftId: "s3", employeeId: "norate", startsAt: at("2027-02-03", "09:00"), endsAt: at("2027-02-03", "12:00") },
      ],
      employees: [emp("cas", "casual", 2600), emp("pt", "part_time", 2600), emp("norate", "casual")],
      weekStart: "2027-02-01",
      timeZone: "Australia/Melbourne",
      holidays: new Set(),
      rules: rulesForIndustry("retail"),
    });
    // Casual Saturday 150%: 4 h × $26 × 1.5 = $156.
    expect(c.byShift.s1).toBe(15600);
    // Part-time: 2 h ordinary $52 + 2 h after 6pm at 125% $65 = $117.
    expect(c.byShift.s2).toBe(11700);
    expect(c.wagesCents).toBe(27300);
    expect(c.superCents).toBe(3276);
    expect(c.missingRate).toEqual([{ employeeId: "norate", name: "norate" }]);
  });
});
