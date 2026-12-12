import { describe, expect, it } from "vitest";
import { deriveTaxScale, isValidTfn, maskTfn } from "@/lib/payroll/tfn";

describe("TFN declaration", () => {
  it("accepts a checksum-valid TFN and rejects exemption codes", () => {
    expect(isValidTfn("100 000 001")).toBe(true);
    expect(isValidTfn("123456789")).toBe(false);
    expect(isValidTfn("10000001")).toBe(true);
    expect(isValidTfn("111111111")).toBe(false);
    expect(isValidTfn("333333333")).toBe(false);
  });

  it("masks the number to the last three digits", () => {
    expect(maskTfn("100000001")).toBe("••• ••• 001");
  });

  it("uses the no-TFN rate after the 28-day application grace", () => {
    const during = deriveTaxScale({
      residency: "australian",
      exemption: "applied",
      startDate: "2026-12-01",
      today: "2026-12-10",
      claimsTaxFreeThreshold: true,
    });
    expect(during.noTfnRate).toBe(false);
    expect(during.graceUntil).toBe("2026-12-29");

    const after = deriveTaxScale({
      residency: "australian",
      exemption: "applied",
      startDate: "2026-02-02",
      today: "2026-12-10",
      claimsTaxFreeThreshold: true,
    });
    expect(after.label).toBe("No TFN quoted");
    expect(after.graceExpired).toBe(true);
  });

  it("keeps a working holiday maker off the tax-free threshold", () => {
    const scale = deriveTaxScale({
      residency: "working_holiday",
      tfn: "100000001",
      claimsTaxFreeThreshold: true,
      studyLoans: ["help"],
    });
    expect(scale.label).toBe("Working holiday maker");
    expect(scale.threshold).toBe(false);
    expect(scale.studyLoan).toBe(true);
  });
});
