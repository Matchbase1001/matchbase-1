import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { identityIsVerified, identityOutcome } from "@/lib/profile/identity-outcome";
import { personaSignatureValid } from "@/lib/profile/persona-signature";
import { passportCounts } from "@/lib/profile/verification-centre";

describe("identity verification outcome", () => {
  it("awards a badge only when a live provider passes", () => {
    expect(identityOutcome("manual_review", { status: "passed" }).awardBadge).toBe(false);
    expect(identityOutcome("persona", { status: "pending" })).toMatchObject({ status: "processing", awardBadge: false });
    expect(identityOutcome("persona", { status: "unavailable", reason: "Persona could not be reached." }).awardBadge).toBe(false);
    const passed = identityOutcome("persona", { status: "passed" });
    expect(passed).toMatchObject({ status: "verified", awardBadge: true });
    expect(passed.note).toEqual(expect.any(String));
    expect(identityIsVerified({ status: "verified", providerId: "persona" })).toBe(true);
    expect(identityIsVerified({ status: "verified", providerId: "manual_review" })).toBe(false);
    expect(identityIsVerified({ status: "processing", providerId: "persona" })).toBe(false);
  });

  it("rejects a missing, stale, or altered Persona signature", () => {
    const secret = "whsec_test";
    const body = "{\"data\":{\"id\":\"inq_123\"}}";
    const timestamp = "1700000000";
    const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
    const now = 1700000000 * 1000;
    expect(personaSignatureValid(secret, `t=${timestamp},v1=${signature}`, body, now)).toBe(true);
    expect(personaSignatureValid(secret, `t=${timestamp},v1=${signature}`, body + " ", now)).toBe(false);
    expect(personaSignatureValid(secret, null, body, now)).toBe(false);
    expect(personaSignatureValid(secret, `t=${timestamp},v1=${signature}`, body, now + 10 * 60 * 1000)).toBe(false);
  });

  it("counts an issuer-verified qualification and ignores a document upload", () => {
    const counts = passportCounts({
      experience: [],
      skills: [],
      qualifications: [
        { name: "Certificate III", source: "verified" },
        { name: "RSA", source: "evidence_uploaded" },
      ],
    });
    expect(counts.qualificationsVerified).toBe(1);
    expect(counts.identity).toBe("not_available");
  });
});
