import { describe, expect, it } from "vitest";
import { challengeFor, isValidChallenge, mobileReturn, openHandoffCode, sealHandoffCode } from "@/server/auth/mobile-handoff";
import { applicationReturnPath } from "@/lib/jobs/public-link";

const session = { accessToken: "access-token-value", refreshToken: "refresh-token-value", expiresAt: "2027-01-01T00:00:00.000Z" };
const verifier = "v".repeat(43);

describe("phone app sign-in handoff", () => {
  it("only the app holding the verifier can open the code", () => {
    const code = sealHandoffCode(session, challengeFor(verifier));
    expect(openHandoffCode(code, verifier)).toEqual({ ok: true, session });
    expect(openHandoffCode(code, "w".repeat(43))).toEqual({ ok: false, reason: "verifier" });
  });

  it("keeps the session unreadable in the link", () => {
    const code = sealHandoffCode(session, challengeFor(verifier));
    expect(code).not.toContain("access-token-value");
    expect(Buffer.from(code.split(".")[3] ?? "", "base64url").toString()).not.toContain("refresh-token-value");
  });

  it("expires after two minutes and rejects tampering", () => {
    const now = Date.UTC(2027, 0, 1);
    const code = sealHandoffCode(session, challengeFor(verifier), now);
    expect(openHandoffCode(code, verifier, now + 119_000).ok).toBe(true);
    expect(openHandoffCode(code, verifier, now + 121_000)).toEqual({ ok: false, reason: "expired" });
    const parts = code.split(".");
    parts[3] = `${parts[3].slice(0, -2)}AA`;
    expect(openHandoffCode(parts.join("."), verifier, now)).toEqual({ ok: false, reason: "invalid" });
  });

  it("accepts only PKCE-shaped challenges and returns to the app's own address", () => {
    expect(isValidChallenge(challengeFor(verifier))).toBe(true);
    expect(isValidChallenge("short")).toBe(false);
    expect(isValidChallenge("x".repeat(43) + "/evil")).toBe(false);
    expect(mobileReturn({ error: "cancelled" })).toBe("matchbase://auth?error=cancelled");
  });

  it("lets website sign-up return to the handoff page and nowhere new", () => {
    expect(applicationReturnPath("/auth/mobile/finish")).toBe("/auth/mobile/finish");
    expect(applicationReturnPath("/auth/mobile/finish/../../employer")).toBeNull();
    expect(applicationReturnPath("/employer/dashboard")).toBeNull();
  });
});
