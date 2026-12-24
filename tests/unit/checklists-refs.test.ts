import { describe, expect, it } from "vitest";
import { pruneRuns, validateChecklist } from "@/lib/workforce/checklists";
import { REFERENCE_QUESTIONS } from "@/lib/references";

describe("checklists", () => {
  it("keeps 30 days of ticks", () => {
    const runs = { "2026-11-01": {}, "2026-11-30": { "0": { by: "A", at: "" } }, "2026-12-25": {} };
    expect(Object.keys(pruneRuns(runs, "2026-12-25"))).toEqual(["2026-11-30", "2026-12-25"]);
  });
  it("checks name and items", () => {
    expect(validateChecklist("Opening", ["  ", ""])).toBe("Add at least one item.");
    expect(validateChecklist("O", ["x"])).toBe("Give the checklist a name.");
    expect(validateChecklist("Opening", ["Count till"])).toBeNull();
  });
});

describe("reference questions", () => {
  it("are job-related and fixed", () => {
    expect(REFERENCE_QUESTIONS.map((q) => q.id)).toEqual(["relationship", "reliability", "customers", "strengths", "improve", "rehire"]);
  });
});
