import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { diditSignatureV2Valid } from "@/lib/profile/didit-signature";
import { identityIsVerified, identityOutcome } from "@/lib/profile/identity-outcome";
import { personaSignatureValid } from "@/lib/profile/persona-signature";
import { diditSessionIdFromPayload, mapDiditStatus } from "@/server/verification/didit";

describe("identity verification outcome", () => {
  it("awards a badge only when a live provider passes", () => {
    expect(identityOutcome("manual_review", { status: "passed" }).awardBadge).toBe(false);
    expect(identityOutcome("didit", { status: "pending" })).toMatchObject({ status: "processing", awardBadge: false });
    expect(identityOutcome("persona", { status: "pending" })).toMatchObject({ status: "processing", awardBadge: false });
    expect(identityOutcome("persona", { status: "unavailable", reason: "Persona could not be reached." }).awardBadge).toBe(false);
    const passed = identityOutcome("persona", { status: "passed" });
    expect(passed).toMatchObject({ status: "verified", awardBadge: true });
    expect(passed.note).toEqual(expect.any(String));
    expect(identityIsVerified({ status: "verified", providerId: "didit" })).toBe(true);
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

  it("accepts a current Didit V2 signature and rejects a stale or altered one", () => {
    const secret = "didit_whsec_test";
    const body = JSON.stringify({ session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", status: "Approved", webhook_type: "status.updated" });
    const timestamp = "1700000000";
    const canonical = JSON.stringify({ session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", status: "Approved", webhook_type: "status.updated" });
    const signature = createHmac("sha256", secret).update(canonical, "utf8").digest("hex");
    const now = 1700000000 * 1000;
    expect(diditSignatureV2Valid(secret, signature, timestamp, body, now)).toBe(true);
    expect(diditSignatureV2Valid(secret, signature, timestamp, body.replace("Approved", "Declined"), now)).toBe(false);
    expect(diditSignatureV2Valid(secret, signature, timestamp, body, now + 10 * 60 * 1000)).toBe(false);
  });

  it("treats only Didit Approved as a pass", () => {
    expect(mapDiditStatus("Approved", "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")).toEqual({ status: "passed", providerRef: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" });
    expect(mapDiditStatus("APPROVED", "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee").status).toBe("passed");
    expect(mapDiditStatus("In Review", "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee").status).toBe("pending");
    expect(mapDiditStatus("Declined", "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee").status).toBe("failed");
    expect(diditSessionIdFromPayload({ session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" })).toBe("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    expect(diditSessionIdFromPayload({ session_id: "inq_123" })).toBeNull();
  });
});
