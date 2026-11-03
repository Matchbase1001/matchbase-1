import { describe, expect, it } from "vitest";
import { UnsupportedPayrollCase } from "@/lib/payroll/calc";
import { getRulePackById, listRulePacks, resolveRulePack } from "@/lib/payroll/rule-packs/registry";
import { RETAIL_PROVISIONAL_V1_ID } from "@/lib/payroll/rule-packs/retail-provisional-v1";
import { HOSPITALITY_PROVISIONAL_V1_ID } from "@/lib/payroll/rule-packs/hospitality-provisional-v1";

describe("rule pack registry (fail closed)", () => {
  it("lists synthetic + provisional packs and never ships reviewed live packs", () => {
    const packs = listRulePacks();
    expect(packs.map((p) => p.id)).toEqual(
      expect.arrayContaining(["synthetic_au_demo_v1", RETAIL_PROVISIONAL_V1_ID, HOSPITALITY_PROVISIONAL_V1_ID]),
    );
    expect(packs.every((p) => p.jurisdiction === "AU")).toBe(true);
    expect(packs.some((p) => p.status === "reviewed")).toBe(false);
    expect(getRulePackById(RETAIL_PROVISIONAL_V1_ID)?.status).toBe("pending_review");
  });

  it("resolves by id + as-of date inside effective window", () => {
    const pack = resolveRulePack({ packId: RETAIL_PROVISIONAL_V1_ID, asOfDate: "2026-06-15" });
    expect(pack.id).toBe(RETAIL_PROVISIONAL_V1_ID);
    expect(pack.instrumentStyle).toBe("general_retail_2020_provisional");
  });

  it("fails closed for unknown pack id", () => {
    expect(() => resolveRulePack({ packId: "not_a_real_pack", asOfDate: "2026-06-15" })).toThrow(UnsupportedPayrollCase);
    expect(() => resolveRulePack({ packId: "not_a_real_pack", asOfDate: "2026-06-15" })).toThrow(/Unknown rule pack/);
  });

  it("fails closed when as-of date is outside pack effective window", () => {
    expect(() => resolveRulePack({ packId: RETAIL_PROVISIONAL_V1_ID, asOfDate: "2020-01-01" })).toThrow(UnsupportedPayrollCase);
    expect(() => resolveRulePack({ packId: RETAIL_PROVISIONAL_V1_ID, asOfDate: "2020-01-01" })).toThrow(/does not cover/);
  });
});
