import { describe, expect, it } from "vitest";
import { priorityOf, scoreShares, weightForPriority } from "@/lib/jobs/priority";

describe("job priority levels", () => {
  it("maps levels to weights and back", () => {
    expect(["must", "top", "high", "nice"].map((p) => weightForPriority(p as never))).toEqual([0, 60, 30, 10]);
    expect(priorityOf({ kind: "essential", weight: 0 })).toBe("must");
    expect(priorityOf({ kind: "preferred", weight: 50 })).toBe("top");
    expect(priorityOf({ kind: "preferred", weight: 20 })).toBe("high");
    expect(priorityOf({ kind: "preferred", weight: 5 })).toBe("nice");
  });

  it("splits the score between priorities", () => {
    const s = scoreShares([
      { kind: "preferred", weight: 60, label: "Available weekends" },
      { kind: "preferred", weight: 30, label: "Retail experience" },
      { kind: "preferred", weight: 10, label: "Speaks Korean" },
      { kind: "essential", weight: 0, label: "Right to work" },
    ]);
    expect(s).toEqual([
      { label: "Available weekends", percent: 60 },
      { label: "Retail experience", percent: 30 },
      { label: "Speaks Korean", percent: 10 },
    ]);
  });
});
