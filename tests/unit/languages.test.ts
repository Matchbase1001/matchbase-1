import { describe, expect, it } from "vitest";
import { languageChoiceValues } from "@/lib/forms/questions";

describe("language levels", () => {
  it("a fluent speaker also counts as conversational and basic", () => {
    expect(languageChoiceValues([{ name: "Korean", level: "fluent" }, { name: "English", level: "native" }])).toEqual([
      "Korean (basic)",
      "Korean (conversational)",
      "Korean (fluent)",
      "English (basic)",
      "English (conversational)",
      "English (fluent)",
      "English (native)",
    ]);
  });
  it("a basic speaker doesn't meet conversational", () => {
    expect(languageChoiceValues([{ name: "Korean", level: "basic" }])).not.toContain("Korean (conversational)");
  });
});
