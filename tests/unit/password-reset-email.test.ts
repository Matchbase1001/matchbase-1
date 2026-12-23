import { describe, expect, it } from "vitest";
import { matchbaseEmailLogoUrl } from "@/server/services/email-brand";
import { passwordResetEmailFrom, passwordResetHtml } from "@/server/services/password-reset-email";

describe("password reset email sender", () => {
  it("always shows Matchbase as the sender name", () => {
    expect(passwordResetEmailFrom()).toMatch(/^Matchbase <.+@.+>$/);
  });

  it("includes the Matchbase logo in the reset email", () => {
    const html = passwordResetHtml("https://www.matchbase.com.au/auth/recovery?site=seeker&token_hash=abc&type=recovery");
    expect(html).toContain(`src="${matchbaseEmailLogoUrl()}"`);
    expect(html).toContain('alt="Matchbase"');
    expect(html).toContain("match");
    expect(html).toContain("base");
  });
});
