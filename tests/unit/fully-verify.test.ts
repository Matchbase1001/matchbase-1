import { describe, expect, it } from "vitest";
import { canPublishPublicly } from "@/lib/abn/legitimacy";
import { assessVerificationEvidence, dualSignalAutoVerifyEligible } from "@/lib/verification/assess";
import type { Organisation } from "@/lib/domain/types";

const org: Pick<Organisation, "name" | "legalName" | "tradingName" | "workplaces" | "verification" | "abn"> = {
  name: "Down Under Kpop",
  legalName: "DOWN UNDER KOREA PTY LTD",
  tradingName: "Down Under Kpop",
  abn: undefined,
  workplaces: [{ id: "wp1", label: "12 Example St Sydney 2000" }],
  verification: {
    status: "abn_validated",
    source: "abr",
    checkedAt: "2026-10-26T00:00:00Z",
    checkedAbn: "17697291642",
    confirmedName: "DOWN UNDER KOREA PTY LTD",
    abr: { result: "active", legalName: "DOWN UNDER KOREA PTY LTD", businessNames: ["DOWN UNDER KPOP"] },
  },
};

describe("Fully verify AI assessment", () => {
  it("approves strong document evidence matching name and ABN", () => {
    const assessment = assessVerificationEvidence({
      org,
      method: "business_documents",
      domainEmailVerified: false,
      evidence: [
        {
          id: "1",
          docType: "asic_extract",
          fileName: "asic.pdf",
          declaredName: "DOWN UNDER KOREA PTY LTD",
          declaredAbn: "17 697 291 642",
          declaredAddress: "12 Example St Sydney",
        },
      ],
    });
    expect(assessment.recommendation).toBe("approve");
    expect(assessment.score).toBeGreaterThanOrEqual(70);
  });

  it("keeps weak unrelated docs out of approve", () => {
    const assessment = assessVerificationEvidence({
      org,
      method: "business_documents",
      domainEmailVerified: true,
      evidence: [
        {
          id: "1",
          docType: "ato_correspondence",
          fileName: "abr-printout.pdf",
          declaredName: "I love sprite",
          declaredAbn: "51000000761",
        },
      ],
    });
    expect(assessment.recommendation).not.toBe("approve");
    expect(dualSignalAutoVerifyEligible(assessment, true)).toBe(false);
  });

  it("dual-signal requires AI approve and domain email", () => {
    const assessment = assessVerificationEvidence({
      org,
      method: "business_documents",
      domainEmailVerified: true,
      evidence: [
        {
          id: "1",
          docType: "bank_letter",
          fileName: "bank.pdf",
          declaredName: "Down Under Korea",
          declaredAbn: "17697291642",
          declaredAddress: "Example St Sydney 2000",
        },
      ],
    });
    expect(assessment.recommendation).toBe("approve");
    expect(dualSignalAutoVerifyEligible(assessment, true)).toBe(true);
    expect(dualSignalAutoVerifyEligible(assessment, false)).toBe(false);
  });

  it("domain email alone is not enough to auto-verify", () => {
    const assessment = assessVerificationEvidence({
      org,
      method: "domain_email",
      domainEmailVerified: true,
      evidence: [],
    });
    expect(assessment.recommendation).toBe("need_more_info");
    expect(dualSignalAutoVerifyEligible(assessment, true)).toBe(false);
  });

  it("publish gate still requires business_verified", () => {
    expect(canPublishPublicly({ verification: { status: "abn_validated", source: "abr", checkedAt: "" } })).toBe(false);
    expect(canPublishPublicly({ verification: { status: "pending_review", source: "manual", checkedAt: "" } })).toBe(false);
    expect(canPublishPublicly({ verification: { status: "business_verified", source: "manual", checkedAt: "" } })).toBe(true);
  });
});
