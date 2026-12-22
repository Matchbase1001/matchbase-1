import { describe, expect, it } from "vitest";
import { passwordResetEmailFrom } from "@/server/services/password-reset-email";

describe("password reset email sender", () => {
  it("always shows Matchbase as the sender name", () => {
    expect(passwordResetEmailFrom()).toMatch(/^Matchbase <.+@.+>$/);
  });
});
