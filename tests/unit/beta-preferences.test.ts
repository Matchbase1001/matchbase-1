import { describe, expect, it } from "vitest";
import { preferencesHrefBlocked } from "@/server/beta/mode";

describe("beta preferences", () => {
  it("blocks Preferences links only while beta mode is on", () => {
    expect(preferencesHrefBlocked("/candidate/preferences", true)).toBe(true);
    expect(preferencesHrefBlocked("/candidate/preferences/edit", true)).toBe(true);
    expect(preferencesHrefBlocked("/candidate/preferences", false)).toBe(false);
    expect(preferencesHrefBlocked("/candidate/profile", true)).toBe(false);
  });
});
