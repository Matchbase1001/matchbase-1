import { describe, expect, it } from "vitest";
import { suggestEarningsRates, withSuggestions } from "@/lib/payroll/export/xero-match";

const rates = [
  { id: "1", name: "Ordinary Hours" },
  { id: "2", name: "Saturday" },
  { id: "3", name: "Sunday" },
  { id: "4", name: "Public Holiday" },
  { id: "5", name: "Part Time After 6pm" },
  { id: "6", name: "Overtime Hours (exempt from super)" },
  { id: "7", name: "Overtime x2" },
  { id: "8", name: "Casual Ordinary Hours" },
  { id: "9", name: "Casual Saturday" },
  { id: "10", name: "Casual After 6pm" },
];

describe("suggestEarningsRates", () => {
  it("matches common Xero pay item names", () => {
    const s = suggestEarningsRates(rates);
    expect(s).toMatchObject({ ordinary: "1", saturday: "2", sunday: "3", public_holiday: "4", evening: "5", overtime: "6", overtime_extended: "7" });
    expect(s).toMatchObject({ casual_ordinary: "8", casual_saturday: "9", casual_evening: "10" });
    expect(s.casual_sunday).toBeUndefined();
  });

  it("keeps saved choices", () => {
    const { codes, filled } = withSuggestions({ saturday: "X" }, rates);
    expect(codes.saturday).toBe("X");
    expect(filled).toBeGreaterThan(5);
  });
});
