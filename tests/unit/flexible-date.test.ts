import { describe, expect, it } from "vitest";
import { formatAuDate, monthCells, parseFlexibleDate } from "@/lib/dates/flexible-date";

describe("flexible dates", () => {
  it("reads a typed Australian date, digits, or an ISO date", () => {
    expect(parseFlexibleDate("11/12/2026")).toBe("2026-12-11");
    expect(parseFlexibleDate("7-1-2026")).toBe("2026-01-07");
    expect(parseFlexibleDate("11122026")).toBe("2026-12-11");
    expect(parseFlexibleDate("2026-12-11")).toBe("2026-12-11");
    expect(parseFlexibleDate("31/02/2026")).toBeNull();
    expect(parseFlexibleDate("12")).toBeNull();
  });

  it("shows the stored date as DD/MM/YYYY", () => {
    expect(formatAuDate("2026-12-07")).toBe("07/12/2026");
    expect(formatAuDate("")).toBe("");
  });

  it("starts the month grid on Monday", () => {
    const cells = monthCells("2026-12-01");
    expect(cells[0]).toBeNull();
    expect(cells[1]).toBe("2026-12-01");
    expect(cells.at(-1)).toBe("2026-12-31");
  });
});
