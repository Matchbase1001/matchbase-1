import { describe, expect, it } from "vitest";
import type { Offer } from "@/lib/domain/workforce";
import {
  applyOfferHandoffToEmployee,
  buildOfferHandoffPreview,
  workplaceIdsForOffer,
} from "@/lib/workforce/offer-handoff";

const offer = (over: Partial<Offer> = {}): Offer => ({
  id: "off_1",
  orgId: "org_a",
  applicationId: "app_1",
  jobId: "job_1",
  revision: 2,
  status: "accepted",
  roleTitle: "Barista",
  workplaceLabel: "Harbour Cafe",
  employmentTypes: ["casual"],
  startDate: "2026-11-10",
  hoursPerWeek: 20,
  payRateCents: 3200,
  expiresAt: "2026-12-01T00:00:00.000Z",
  issuedBy: "usr_1",
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  ...over,
});

describe("offer → employment handoff", () => {
  it("maps workplace label to org workplace id", () => {
    const ids = workplaceIdsForOffer(offer(), {
      workplaces: [
        { id: "wp_other", label: "Warehouse" },
        { id: "wp_cafe", label: "Harbour Cafe" },
      ],
    });
    expect(ids).toEqual(["wp_cafe"]);
  });

  it("seeds workplaces, hours and rate on create", () => {
    const preview = buildOfferHandoffPreview({
      offer: offer(),
      org: { workplaces: [{ id: "wp_cafe", label: "Harbour Cafe" }] },
    });
    expect(preview.workplaceIds).toEqual(["wp_cafe"]);
    expect(preview.hoursPerWeek).toBe(20);
    const emp = applyOfferHandoffToEmployee(
      {
        id: "emp_1",
        orgId: "org_a",
        fullName: "Sam",
        email: "sam@example.test",
        workplaceIds: [],
        roleTitle: "Barista",
        skills: [],
        qualifications: [],
        employmentTypes: ["casual"],
        startDate: "2026-11-10",
        status: "onboarding",
        leave: [],
        version: 1,
        createdAt: "2026-11-01T00:00:00.000Z",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
      preview,
      { mode: "create", overwriteConflictingTerms: false },
    );
    expect(emp.workplaceIds).toEqual(["wp_cafe"]);
    expect(emp.maxWeeklyHours).toBe(20);
    expect(emp.hourlyRateCents).toBe(3200);
    expect(emp.sourceOfferRevision).toBe(2);
  });

  it("surfaces conflicts when linking existing employment without overwrite", () => {
    const preview = buildOfferHandoffPreview({
      offer: offer(),
      org: { workplaces: [{ id: "wp_cafe", label: "Harbour Cafe" }] },
      prior: {
        id: "emp_prior",
        orgId: "org_a",
        fullName: "Sam",
        email: "sam@example.test",
        workplaceIds: ["wp_old"],
        roleTitle: "Supervisor",
        skills: [],
        qualifications: [],
        employmentTypes: ["full_time"],
        startDate: "2026-01-01",
        hourlyRateCents: 4000,
        maxWeeklyHours: 38,
        status: "active",
        leave: [],
        version: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    });
    expect(preview.conflicts.length).toBeGreaterThan(0);
    expect(preview.conflicts.some((c) => /role/i.test(c))).toBe(true);
  });
});
