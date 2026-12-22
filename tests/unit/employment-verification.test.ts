import { describe, expect, it } from "vitest";
import { decideExternalVerification, employerContactError, isSelfVerification } from "@/lib/profile/employment-decision";
import { shareableVerification } from "@/lib/profile/passport";
import { accountVerificationTone, IDENTITY_VERIFICATION, passportCounts } from "@/lib/profile/verification-centre";
import { createVerificationSecret, hashVerificationSecret, verificationSecretsMatch } from "@/lib/profile/verification-token";

describe("external employment verification", () => {
  it("stores a hash that is not the link secret", () => {
    const { token, tokenHash } = createVerificationSecret();
    expect(tokenHash).not.toBe(token);
    expect(tokenHash).toBe(hashVerificationSecret(token));
    expect(verificationSecretsMatch(tokenHash, token)).toBe(true);
    expect(verificationSecretsMatch(tokenHash, `${token}x`)).toBe(false);
  });

  it("does not verify from a link click, a dispute, or a missing start date", () => {
    expect(decideExternalVerification({ authorised: false, authority: "owner", workedThere: true, dispute: false, title: "Retail Assistant", startDate: "2022-01-01" }).status).toBe("unable_to_verify");
    expect(decideExternalVerification({ authorised: true, authority: "manager", workedThere: true, dispute: true, title: "Retail Assistant", startDate: "2022-01-01" }).status).toBe("disputed");
    expect(decideExternalVerification({ authorised: true, authority: "hr", workedThere: false, dispute: false, title: "Retail Assistant", startDate: "2022-01-01" }).status).toBe("unable_to_verify");
    const partial = decideExternalVerification({ authorised: true, authority: "owner", workedThere: true, dispute: false, title: "Retail Assistant", startDate: "" });
    expect(partial.status).toBe("partial");
    const verified = decideExternalVerification({ authorised: true, authority: "owner", workedThere: true, dispute: false, title: "Retail Assistant", startDate: "2022-01-01", endDate: "2024-06-01", employmentType: "casual" });
    expect(verified.status).toBe("verified");
    expect(verified.confirmed).toMatchObject({ title: "Retail Assistant", startDate: "2022-01-01", endDate: "2024-06-01", employmentType: "casual" });
  });

  it("accepts a personal email and requires consent", () => {
    expect(employerContactError("owner@gmail.com", true)).toBeNull();
    expect(employerContactError("owner@gmail.com", false)).toMatch(/agree/i);
    expect(employerContactError("not-an-email", true)).toMatch(/email/i);
  });

  it("blocks a candidate confirming their own record", () => {
    expect(isSelfVerification("user_1", "user_1")).toBe(true);
    expect(isSelfVerification(undefined, "user_1")).toBe(false);
  });

  it("treats a missing identity provider as not verified, and fully verified as a live identity pass", () => {
    expect(IDENTITY_VERIFICATION.status).toBe("not_available");
    const open = passportCounts({ experience: [] });
    expect(open.identity).toBe("not_available");
    expect(accountVerificationTone({ experience: [] })).toBe("incomplete");
    expect(accountVerificationTone({ experience: [], identity: { status: "processing", providerId: "didit", updatedAt: "2026-01-01" } })).toBe("partial");
    expect(accountVerificationTone({ experience: [], identity: { status: "verified", providerId: "didit", updatedAt: "2026-01-01" } })).toBe("complete");
  });

  it("keeps employer contact, the link secret, and the uploaded file off the shared profile", () => {
    const shared = shareableVerification({
      status: "verified",
      method: "external_link",
      tokenHash: "secret-hash",
      contactEmail: "owner@gmail.com",
      contactName: "Pat Owner",
      verifiedByName: "Pat Owner",
      confirmerRole: "owner",
      confirmed: { workedThere: true, title: "Retail Assistant", startDate: "2022-01-01" },
      evidence: { storageKey: "cand_1/letter.pdf", fileName: "letter.pdf", mimeType: "application/pdf", sizeBytes: 12, uploadedAt: "2026-01-01" },
    });
    expect(shared).not.toHaveProperty("tokenHash");
    expect(shared).not.toHaveProperty("contactEmail");
    expect(shared).not.toHaveProperty("evidence");
    expect(shared?.verifiedByName).toBe("Pat Owner");
    expect(shareableVerification({ status: "verified", method: "evidence" })?.status).toBe("documents_reviewed");
  });
});
