import { describe, expect, it } from "vitest";
import { abnChecksumValid, abnFormatError } from "@/lib/abn/format";
import { canActAsVerifiedOrganisation, canPublishPublicly } from "@/lib/abn/legitimacy";
import {
  SUBMISSION_STATUS,
  authorityPathway,
  canDecideAccessRequest,
  canSubmitApplication,
  relationshipOptions,
} from "@/lib/verification/business";
import type { BusinessVerificationApplication } from "@/lib/domain/types";

const active: BusinessVerificationApplication = {
  step: 5,
  updatedAt: "2026-12-02T00:00:00.000Z",
  business: {
    abn: "51824753556",
    tradingName: "",
    address: "",
    confirmed: true,
    lookupResult: "active",
    legalName: "NORTHWIND PTY LTD",
    entityType: "Australian Private Company",
    abnStatus: "Active",
  },
  person: {
    legalName: "Maya Chen",
    title: "Director",
    workEmail: "maya@northwind.example",
    phone: "0400000000",
    relationship: "director",
  },
  identity: { status: "unavailable", providerId: "manual_review", note: "No provider is connected.", updatedAt: "2026-12-02T00:00:00.000Z" },
  authority: { pathway: "owner_director", status: "manual_review", note: "Review", evidenceNote: "I am the director named on the company extract." },
};

describe("business verification rules", () => {
  it("rejects an ABN that is not 11 digits or fails the checksum", () => {
    expect(abnFormatError("1234")).toMatch(/11 digits/);
    expect(abnChecksumValid("51824753557")).toBe(false);
    expect(abnFormatError("51 824 753 557")).toMatch(/isn't a valid ABN/);
  });

  it("does not treat an unconfirmed or inactive ABN as ready to submit", () => {
    expect(canSubmitApplication({ ...active, business: { ...active.business!, confirmed: false, lookupResult: "inactive", abnStatus: "Cancelled" } }).ok).toBe(false);
  });

  it("sends a company director without an existing organisation to manual authority review, not a pass", () => {
    expect(authorityPathway({ entityType: "Australian Private Company", relationship: "director" })).toBe("owner_director");
    expect(SUBMISSION_STATUS).toBe("pending_review");
    expect(SUBMISSION_STATUS).not.toBe("business_verified");
    const decision = canSubmitApplication(active);
    expect(decision).toEqual({ ok: true, pathway: "owner_director" });
  });

  it("routes a second claim of a verified ABN to an access request", () => {
    expect(authorityPathway({ entityType: "Australian Private Company", relationship: "owner", existingVerifiedOrgId: "org_existing" })).toBe("existing_org");
    const decision = canSubmitApplication(
      { ...active, authority: { pathway: "staff", status: "manual_review", note: "", evidenceNote: "" } },
      "org_existing",
    );
    expect(decision).toEqual({ ok: true, pathway: "existing_org" });
  });

  it("lets a sole trader use a personal-email path without treating the ABN as ownership", () => {
    expect(relationshipOptions("Individual/Sole Trader")).toEqual(["sole_trader", "authorised_representative", "other"]);
    expect(authorityPathway({ entityType: "Individual/Sole Trader", relationship: "sole_trader" })).toBe("sole_trader");
    const decision = canSubmitApplication({
      ...active,
      business: { ...active.business!, entityType: "Individual/Sole Trader" },
      person: { ...active.person!, relationship: "sole_trader", workEmail: "owner@gmail.com" },
    });
    expect(decision).toEqual({ ok: true, pathway: "sole_trader" });
  });

  it("stops someone approving their own request or a request for another organisation", () => {
    expect(canDecideAccessRequest({ actorUserId: "u1", actorRole: "owner", actorOrgId: "org", requesterUserId: "u1", targetOrgId: "org" }).ok).toBe(false);
    expect(canDecideAccessRequest({ actorUserId: "u2", actorRole: "recruiter", actorOrgId: "org", requesterUserId: "u1", targetOrgId: "org" }).ok).toBe(false);
    expect(canDecideAccessRequest({ actorUserId: "u2", actorRole: "admin", actorOrgId: "other", requesterUserId: "u1", targetOrgId: "org" }).ok).toBe(false);
    expect(canDecideAccessRequest({ actorUserId: "u2", actorRole: "admin", actorOrgId: "org", requesterUserId: "u1", targetOrgId: "org" }).ok).toBe(true);
  });

  it("blocks publishing for unverified, pending, and suspended organisations", () => {
    expect(canPublishPublicly({ verification: { status: "unverified", source: "manual", checkedAt: "2026-01-01" } })).toBe(false);
    expect(canPublishPublicly({ verification: { status: "pending_review", source: "abr", checkedAt: "2026-01-01" } })).toBe(false);
    expect(canPublishPublicly({ verification: { status: "abn_validated", source: "abr", checkedAt: "2026-01-01" } })).toBe(false);
    expect(canPublishPublicly({ verification: { status: "business_verified", source: "manual", checkedAt: "2026-01-01" } })).toBe(true);
    expect(canActAsVerifiedOrganisation({ verification: { status: "business_verified", source: "manual", checkedAt: "2026-01-01" }, suspendedAt: "2026-02-01" })).toBe(false);
  });
});
