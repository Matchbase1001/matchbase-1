import { beforeEach, describe, expect, it } from "vitest";
import { emptyAvailability } from "@/lib/domain/time";
import type { Candidate, Job, Requirement } from "@/lib/domain/types";
import { hoursFit } from "@/lib/matching/hours-fit";
import { compareVacancyRank } from "@/lib/matching/rank";
import { db, resetDemoState } from "@/server/demo/store";
import { searchMarketplace } from "@/server/queries/marketplace";

beforeEach(() => {
  resetDemoState();
});

function openJob(orgId: string): Job {
  const job = db().jobs.find((j) => j.orgId === orgId && j.status === "open");
  if (!job) throw new Error("Expected an open demo job");
  return job;
}

describe("hoursFit", () => {
  it("treats missing job or candidate hours as unknown, not failure", () => {
    expect(hoursFit({}).status).toBe("unknown");
    expect(hoursFit({ jobHours: { min: 20, max: 30 } }).status).toBe("unknown");
  });

  it("compares preferred hours when both sides are present", () => {
    expect(hoursFit({ jobHours: { min: 20, max: 28 }, preferredHours: { min: 18, max: 30 } }).status).toBe("aligned");
    expect(hoursFit({ jobHours: { min: 35, max: 40 }, preferredHours: { min: 10, max: 20 } }).status).toBe("misaligned");
  });

  it("falls back to shared availability totals when preferences are absent", () => {
    const av = emptyAvailability();
    av.days.mon = { status: "available", blocks: [{ start: 9 * 60, end: 17 * 60 }] };
    av.days.tue = { status: "available", blocks: [{ start: 9 * 60, end: 17 * 60 }] };
    av.days.wed = { status: "available", blocks: [{ start: 9 * 60, end: 17 * 60 }] };
    expect(hoursFit({ jobHours: { min: 20, max: 30 }, availability: av }).status).toBe("aligned");
  });
});

describe("compareVacancyRank", () => {
  it("orders essentials before preference score, then hours, then recency", () => {
    const base = { preferenceScore: 50, promoted: false, hoursFit: "unknown" as const, profileUpdatedAt: "2026-01-01T00:00:00Z" };
    expect(
      compareVacancyRank({ ...base, essential: "meets" }, { ...base, essential: "insufficient_info", preferenceScore: 99 }),
    ).toBeLessThan(0);
    expect(
      compareVacancyRank({ ...base, essential: "meets", preferenceScore: 80 }, { ...base, essential: "meets", preferenceScore: 70 }),
    ).toBeLessThan(0);
    expect(
      compareVacancyRank(
        { ...base, essential: "meets", preferenceScore: 80, hoursFit: "aligned" },
        { ...base, essential: "meets", preferenceScore: 80, hoursFit: "misaligned" },
      ),
    ).toBeLessThan(0);
  });

  it("applies promotion only among equal preference scores", async () => {
    const a = { essential: "meets" as const, preferenceScore: 86, promoted: true, hoursFit: "unknown" as const, profileUpdatedAt: "2026-01-01T00:00:00Z" };
    const b = { essential: "meets" as const, preferenceScore: 87, promoted: false, hoursFit: "unknown" as const, profileUpdatedAt: "2026-01-01T00:00:00Z" };
    const c = { essential: "meets" as const, preferenceScore: 86, promoted: false, hoursFit: "unknown" as const, profileUpdatedAt: "2026-01-01T00:00:00Z" };
    expect(compareVacancyRank(a, b)).toBeGreaterThan(0);
    expect(compareVacancyRank(a, c)).toBeLessThan(0);
  });
});

describe("searchMarketplace", () => {
  it("paginates the directory without a hard 60-only cap when no vacancy is selected", async () => {
    const orgId = db().organisations[0]!.id;
    const page1 = await searchMarketplace(orgId, { page: 1, pageSize: 10 });
    expect(page1.ranked).toBe(false);
    expect(page1.previews.length).toBeLessThanOrEqual(10);
    expect(page1.total).toBeGreaterThanOrEqual(page1.previews.length);
    expect(page1.pages).toBe(Math.max(1, Math.ceil(page1.total / 10)));
    if (page1.pages > 1) {
      const page2 = await searchMarketplace(orgId, { page: 2, pageSize: 10 });
      expect(page2.previews[0]?.id).not.toBe(page1.previews[0]?.id);
    }
  });

  it("requires an open vacancy for role-specific ranking and separates essential tiers", async () => {
    const orgId = db().organisations.find((o) => o.id === "org_northwind")?.id ?? db().organisations[0]!.id;
    const job = openJob(orgId);
    const ranked = await searchMarketplace(orgId, { jobId: job.id, page: 1, pageSize: 20 });
    expect(ranked.ranked).toBe(true);
    expect(ranked.job?.id).toBe(job.id);
    expect(ranked.previews.every((p) => p.match && p.rank)).toBe(true);
    for (let i = 1; i < ranked.previews.length; i++) {
      const prev = ranked.previews[i - 1]!;
      const cur = ranked.previews[i]!;
      expect(prev.rank!).toBeLessThan(cur.rank!);
      expect(
        compareVacancyRank(
          {
            essential: prev.match!.essential,
            preferenceScore: prev.match!.preferenceScore,
            promoted: !!prev.promoted,
            hoursFit: prev.match!.hoursFit.status,
            profileUpdatedAt: prev.profileUpdatedAt,
          },
          {
            essential: cur.match!.essential,
            preferenceScore: cur.match!.preferenceScore,
            promoted: !!cur.promoted,
            hoursFit: cur.match!.hoursFit.status,
            profileUpdatedAt: cur.profileUpdatedAt,
          },
        ),
      ).toBeLessThanOrEqual(0);
    }
  });

  it("respects paused discovery and hidden-employer visibility", async () => {
    const state = db();
    const orgId = state.organisations[0]!.id;
    const visible = state.candidates.find((c) => c.marketplace.discoverable && !c.marketplace.paused && !c.applicantOnly)!;
    const before = await searchMarketplace(orgId, { pageSize: 100 });
    expect(before.previews.some((p) => p.id === visible.id) || before.total > 0).toBe(true);

    visible.marketplace.paused = true;
    const paused = await searchMarketplace(orgId, { pageSize: 200 });
    expect(paused.previews.some((p) => p.id === visible.id)).toBe(false);

    visible.marketplace.paused = false;
    visible.marketplace.hiddenOrgIds = [orgId];
    const hidden = await searchMarketplace(orgId, { pageSize: 200 });
    expect(hidden.previews.some((p) => p.id === visible.id)).toBe(false);
  });

  it("does not treat missing essentials as a hard filter unless requested", async () => {
    const orgId = db().organisations[0]!.id;
    const job = openJob(orgId);
    const all = await searchMarketplace(orgId, { jobId: job.id, pageSize: 50 });
    const meetsOnly = await searchMarketplace(orgId, { jobId: job.id, essential: "meets", pageSize: 50 });
    expect(all.total).toBeGreaterThanOrEqual(meetsOnly.total);
    if (all.previews.some((p) => p.match?.essential === "insufficient_info")) {
      expect(meetsOnly.previews.every((p) => p.match?.essential === "meets")).toBe(true);
    }
  });
});

describe("marketplace ranking with synthetic candidates", () => {
  it("ranks a clear meets-essentials candidate above unknown evidence for the same vacancy", async () => {
    const state = db();
    const org = state.organisations.find((o) => o.id === "org_northwind") ?? state.organisations[0]!;
    const job = openJob(org.id);
    const skillReq = job.requirements.find((r) => r.attribute === "skills" && r.kind === "essential") as Requirement | undefined;
    const accepted = skillReq && skillReq.spec.type === "multi_choice" ? skillReq.spec.accepted[0] : "Customer service";
    const city = "Rankville";

    const base = state.candidates.find((c) => c.marketplace.discoverable && !c.applicantOnly)!;
    const strong: Candidate = {
      ...structuredClone(base),
      id: "cand_rank_strong",
      skills: [accepted, ...base.skills],
      workRights: true,
      location: { ...base.location, city, label: city },
      marketplace: { discoverable: true, paused: false, hiddenOrgIds: [] },
      applicantOnly: false,
      profileUpdatedAt: "2026-01-02T00:00:00Z",
    };
    const unknown: Candidate = {
      ...structuredClone(base),
      id: "cand_rank_unknown",
      skills: [],
      workRights: undefined,
      location: { ...base.location, city, label: city },
      marketplace: { discoverable: true, paused: false, hiddenOrgIds: [] },
      applicantOnly: false,
      profileUpdatedAt: "2026-01-03T00:00:00Z",
    };
    // Give the strong candidate enough facts to clear common essential gates when present.
    for (const req of job.requirements.filter((r) => r.kind === "essential")) {
      if (req.attribute === "years_experience") strong.yearsExperience = Math.max(strong.yearsExperience, 5);
      if (req.spec.type === "weekly_availability" || req.spec.type === "time_range") {
        const slots = req.spec.type === "weekly_availability" ? req.spec.slots : [req.spec.slot];
        for (const slot of slots) {
          strong.availability.days[slot.day] = { status: "available", blocks: [{ start: slot.start, end: slot.end }] };
        }
      }
    }
    state.candidates.push(strong, unknown);

    const result = await searchMarketplace(org.id, { jobId: job.id, city, pageSize: 20 });
    const strongRow = result.previews.find((p) => p.id === strong.id);
    const unknownRow = result.previews.find((p) => p.id === unknown.id);
    expect(strongRow?.match?.essential).toBeDefined();
    expect(unknownRow?.match?.essential).toBeDefined();
    expect(strongRow!.rank!).toBeLessThan(unknownRow!.rank!);
    expect(["meets", "needs_review"]).toContain(strongRow!.match!.essential);
    expect(["insufficient_info", "does_not_meet", "needs_review"]).toContain(unknownRow!.match!.essential);
  });
});
