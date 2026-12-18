import { describe, expect, it } from "vitest";
import { canPublishPublicly } from "@/lib/abn/legitimacy";
import { organisationVerificationFromColumns } from "@/lib/abn/columns";

describe("organisation verification columns", () => {
  it("rebuilds a hand-verified organisation so it can publish", () => {
    const verification = organisationVerificationFromColumns({
      verificationStatus: "business_verified",
      verificationSource: "manual",
      verificationCheckedAt: "2026-12-18T00:00:00.000Z",
      verificationSummary: {
        reason: "Confirmed by Matchbase while the Register lookup was unavailable.",
        checkedAbn: "17697291642",
        confirmedName: "DOWN UNDER KOREA PTY LTD",
        abr: { result: "unavailable" },
        authorityCheck: { status: "passed", method: "staff_review", updatedAt: "2026-12-18T00:00:00.000Z" },
      },
    });
    expect(verification?.status).toBe("business_verified");
    expect(verification?.source).toBe("manual");
    expect(verification?.checkedAbn).toBe("17697291642");
    expect(verification?.abr).toEqual({ result: "unavailable" });
    expect(canPublishPublicly({ verification })).toBe(true);
  });

  it("leaves an organisation unverified when the status column is missing", () => {
    expect(organisationVerificationFromColumns({})).toBeUndefined();
    expect(canPublishPublicly({})).toBe(false);
  });
});
