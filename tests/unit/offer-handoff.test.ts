import { describe, expect, it } from "vitest";
import type { Offer } from "@/lib/domain/workforce";
import {
  applyOfferHandoffToEmployee,
  buildOfferHandoffPreview,
  resolveOfferPayArrangement,
  resolveWorkplacesForOffer,
  validateOrgWorkplaceIds,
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
  payArrangement: "hourly",
  payRateCents: 3200,
  expiresAt: "2026-12-01T00:00:00.000Z",
  issuedBy: "usr_1",
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  ...over,
});

const org = {
  workplaces: [
    { id: "wp_other", label: "Warehouse" },
    { id: "wp_cafe", label: "Harbour Cafe" },
  ],
};

describe("offer workplace resolution", () => {
  it("maps exact workplace IDs", () => {
    const r = resolveWorkplacesForOffer({
      offer: offer({ workplaceIds: ["wp_cafe"] }),
      org,
    });
    expect(r).toEqual({ status: "resolved", workplaceIds: ["wp_cafe"], source: "explicit_ids" });
  });

  it("rejects unknown workplace IDs", () => {
    const r = resolveWorkplacesForOffer({
      offer: offer({ workplaceIds: ["wp_foreign"] }),
      org,
    });
    expect(r.status).toBe("blocked");
  });

  it("exact label resolves; unknown label does not guess first workplace", () => {
    const ok = resolveWorkplacesForOffer({ offer: offer({ workplaceIds: undefined }), org });
    expect(ok).toMatchObject({ status: "resolved", workplaceIds: ["wp_cafe"], source: "exact_label" });

    const blocked = resolveWorkplacesForOffer({
      offer: offer({ workplaceLabel: "Unknown Branch", workplaceIds: undefined }),
      org,
    });
    expect(blocked.status).toBe("blocked");
    if (blocked.status === "blocked") {
      expect(blocked.reason).toMatch(/will not guess|No workplace matches/i);
      expect(blocked.candidates.map((c) => c.id)).not.toEqual(["wp_other"]);
    }
  });

  it("ambiguous labels require resolution", () => {
    const multi = {
      workplaces: [
        { id: "wp_a", label: "Cafe North" },
        { id: "wp_b", label: "Cafe South" },
      ],
    };
    const r = resolveWorkplacesForOffer({
      offer: offer({ workplaceLabel: "Cafe", workplaceIds: undefined }),
      org: multi,
    });
    expect(r.status).toBe("blocked");
  });

  it("employer choice validates org membership", () => {
    expect(validateOrgWorkplaceIds(org, ["wp_cafe"]).ok).toBe(true);
    expect(validateOrgWorkplaceIds(org, ["wp_x"]).ok).toBe(false);
  });
});

describe("offer pay arrangement", () => {
  it("transfers hourly terms", () => {
    const pay = resolveOfferPayArrangement(offer());
    expect(pay).toEqual({ ok: true, payArrangement: "hourly", payRateCents: 3200 });
  });

  it("keeps salaried with weekly amount — does not invent hourly", () => {
    const pay = resolveOfferPayArrangement(
      offer({
        payArrangement: "salaried",
        payRateCents: undefined,
        salaryCentsWeekly: 150_000,
      }),
    );
    expect(pay).toEqual({ ok: true, payArrangement: "salaried", salaryCentsWeekly: 150_000 });
    const preview = buildOfferHandoffPreview({
      offer: offer({
        payArrangement: "salaried",
        payRateCents: undefined,
        salaryCentsWeekly: 150_000,
        workplaceIds: ["wp_cafe"],
      }),
      org,
    });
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
    expect(emp.payArrangement).toBe("salaried");
    expect(emp.salaryCentsWeekly).toBe(150_000);
    expect(emp.hourlyRateCents).toBeUndefined();
  });

  it("rejects salary_and_overtime and contradictory legacy terms", () => {
    expect(resolveOfferPayArrangement(offer({ payArrangement: "salary_and_overtime" })).ok).toBe(false);
    expect(
      resolveOfferPayArrangement(
        offer({ payArrangement: undefined, payRateCents: 3200, salaryCentsWeekly: 100_000 }),
      ).ok,
    ).toBe(false);
  });
});

describe("offer handoff conflicts", () => {
  it("surfaces workplace/role/pay conflicts for existing employment", () => {
    const preview = buildOfferHandoffPreview({
      offer: offer({ workplaceIds: ["wp_cafe"] }),
      org,
      prior: {
        id: "emp_prior",
        orgId: "org_a",
        fullName: "Sam",
        email: "sam@example.test",
        workplaceIds: ["wp_other"],
        roleTitle: "Supervisor",
        skills: [],
        qualifications: [],
        employmentTypes: ["full_time"],
        startDate: "2026-01-01",
        hourlyRateCents: 4000,
        payArrangement: "hourly",
        maxWeeklyHours: 38,
        status: "active",
        leave: [],
        version: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    });
    expect(preview.blockers).toEqual([]);
    expect(preview.conflicts.length).toBeGreaterThan(0);
  });

  it("blocks when workplace cannot be resolved", () => {
    const preview = buildOfferHandoffPreview({
      offer: offer({ workplaceLabel: "Nowhere", workplaceIds: undefined }),
      org,
    });
    expect(preview.blockers.length).toBeGreaterThan(0);
    expect(() =>
      applyOfferHandoffToEmployee(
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
      ),
    ).toThrow(/blockers/i);
  });
});
