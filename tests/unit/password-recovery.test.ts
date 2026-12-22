import { describe, expect, it } from "vitest";
import { allowedResetOrigin, isHomeRecoveryLanding, passwordResetEmailHref, passwordResetRedirectTo, recoverySite } from "@/lib/auth/password-recovery";

describe("password recovery landings", () => {
  it("treats a Site URL fallback with a reset code as a recovery visit", () => {
    expect(isHomeRecoveryLanding(new URL("https://www.matchbase.com.au/?code=abc"))).toBe(true);
    expect(isHomeRecoveryLanding(new URL("https://www.matchbase.com.au/?token_hash=abc&type=recovery"))).toBe(true);
    expect(isHomeRecoveryLanding(new URL("https://www.matchbase.com.au/?type=recovery"))).toBe(true);
  });

  it("leaves ordinary home visits and Google returns alone", () => {
    expect(isHomeRecoveryLanding(new URL("https://www.matchbase.com.au/"))).toBe(false);
    expect(isHomeRecoveryLanding(new URL("https://www.matchbase.com.au/?code=abc&state=google"))).toBe(false);
    expect(isHomeRecoveryLanding(new URL("https://www.matchbase.com.au/auth/callback?code=abc"))).toBe(false);
  });

  it("keeps employer and seeker reset pages distinct", () => {
    expect(recoverySite("employer")).toBe("employer");
    expect(recoverySite("seeker")).toBe("seeker");
    expect(recoverySite(null)).toBe("seeker");
  });
});

describe("password reset redirect", () => {
  it("sends the email back to the host that requested the reset", () => {
    const headers = new Headers({ host: "www.matchbase.com.au", "x-forwarded-proto": "https" });
    expect(passwordResetRedirectTo("seeker", headers, "https://matchbase.com.au")).toBe("https://www.matchbase.com.au/auth/recovery?site=seeker");
    expect(passwordResetRedirectTo("employer", headers, "https://matchbase.com.au")).toBe("https://www.matchbase.com.au/auth/recovery?site=employer");
  });

  it("falls back when the host is not a Matchbase site", () => {
    expect(allowedResetOrigin("evil.example", "https")).toBeNull();
    const headers = new Headers({ host: "evil.example", "x-forwarded-proto": "https" });
    expect(passwordResetRedirectTo("seeker", headers, "https://matchbase.com.au")).toBe("https://matchbase.com.au/auth/recovery?site=seeker");
  });

  it("puts the recovery token on the Matchbase reset link", () => {
    const headers = new Headers({ host: "www.matchbase.com.au", "x-forwarded-proto": "https" });
    expect(passwordResetEmailHref("seeker", headers, "https://matchbase.com.au", "abc123")).toBe(
      "https://www.matchbase.com.au/auth/recovery?site=seeker&token_hash=abc123&type=recovery",
    );
  });
});
