import { describe, expect, it } from "vitest";
import { INTERVIEW_READY_PREVIEW, readyPoolLabel, screenApplicants } from "@/lib/matching/screen";
import type { CriterionStatus, EssentialOutcome, MatchResult, PipelineStage } from "@/lib/domain/types";
import { req } from "./fixtures";

const workRights = req({ id: "wr", label: "Work rights", attribute: "work_rights", spec: { type: "yes_no", expected: true } });
const saturday = req({
  id: "sat",
  label: "Saturday availability",
  attribute: "availability",
  spec: { type: "time_range", slot: { day: "sat", start: 12 * 60, end: 20 * 60 } },
});
const skill = req({ id: "sk", label: "Customer service", attribute: "skills", spec: { type: "multi_choice", options: ["Customer service"], accepted: ["Customer service"], minMatches: 1 } });

function applicant(id: string, email: string, stage: PipelineStage = "applied", updatedAt = "2026-10-01T00:00:00Z") {
  return { id, email, appliedAt: updatedAt, updatedAt, stage };
}

function match(id: string, essential: EssentialOutcome, score: number, statuses: Record<string, CriterionStatus>, summary = "Summary"): MatchResult {
  return {
    applicationId: id,
    jobId: "job",
    requirementsVersion: 1,
    essential,
    preferenceScore: score,
    preferenceCoverage: 1,
    criteria: Object.entries(statuses).map(([requirementId, status]) => ({
      requirementId,
      label: requirementId,
      kind: "essential" as const,
      weight: 0,
      status,
      score: status === "met" ? 1 : 0,
      explanation: "",
      missing: [],
    })),
    missing: [],
    compromises: [],
    summary,
    computedAt: "2026-10-01T00:00:00Z",
  };
}

const requirements = [workRights, saturday, skill];

describe("screenApplicants", () => {
  it("keeps the latest application for a duplicate email and counts skipped import rows", () => {
    const applicants = [
      applicant("old", "Ada@Example.com", "applied", "2026-09-01T00:00:00Z"),
      applicant("new", "ada@example.com", "applied", "2026-10-01T00:00:00Z"),
      applicant("other", "bo@example.com"),
    ];
    const matches = new Map([
      ["old", match("old", "meets", 10, { wr: "met", sat: "met", sk: "met" })],
      ["new", match("new", "meets", 80, { wr: "met", sat: "met", sk: "met" }, "Meets the role.")],
      ["other", match("other", "meets", 70, { wr: "met", sat: "met", sk: "met" })],
    ]);
    const funnel = screenApplicants({ requirements, applicants, match: (id) => matches.get(id), skippedDuplicates: 4 });
    expect(funnel.received).toBe(7);
    expect(funnel.duplicatesRemoved).toBe(5);
    expect(funnel.unique).toBe(2);
    expect(funnel.ranked.map((r) => r.applicationId)).toEqual(["new", "other"]);
  });

  it("holds people with missing work rights or availability, and drops those who fail them", () => {
    const applicants = [applicant("no-rights", "a@example.com"), applicant("unknown-day", "b@example.com"), applicant("ready", "c@example.com")];
    const matches = new Map([
      ["no-rights", match("no-rights", "does_not_meet", 90, { wr: "not_met", sat: "met", sk: "met" })],
      ["unknown-day", match("unknown-day", "insufficient_info", 90, { wr: "met", sat: "unknown", sk: "met" })],
      ["ready", match("ready", "meets", 40, { wr: "met", sat: "met", sk: "met" })],
    ]);
    const funnel = screenApplicants({ requirements, applicants, match: (id) => matches.get(id) });
    expect(funnel.ineligible).toBe(1);
    expect(funnel.eligibilityPending).toBe(1);
    expect(funnel.eligible).toBe(1);
    expect(funnel.interviewReady).toBe(1);
    expect(funnel.ranked[0]?.applicationId).toBe("ready");
  });

  it("excludes interview and offer from ready-for-interview labels and returns the full eligible pool", () => {
    const applicants = Array.from({ length: INTERVIEW_READY_PREVIEW + 5 }, (_, i) =>
      applicant(`a${i}`, `p${i}@example.com`, "screening", `2026-10-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z`),
    );
    applicants.push(applicant("gap", "gap@example.com"));
    applicants.push(applicant("hired", "hired@example.com", "hired"));
    applicants.push(applicant("interviewing", "iv@example.com", "interview"));
    applicants.push(applicant("offered", "of@example.com", "offer"));
    const matches = new Map<string, MatchResult>();
    applicants.forEach((a, i) => {
      const failedSkill = a.id === "gap";
      matches.set(a.id, match(a.id, failedSkill ? "does_not_meet" : "meets", i, { wr: "met", sat: "met", sk: failedSkill ? "not_met" : "met" }));
    });
    const funnel = screenApplicants({ requirements, applicants, match: (id) => matches.get(id) });
    expect(funnel.roleFitGap).toBe(1);
    expect(funnel.roleFit).toBe(INTERVIEW_READY_PREVIEW + 8);
    expect(funnel.readyPool).toBe(INTERVIEW_READY_PREVIEW + 5);
    expect(funnel.interviewReady).toBe(INTERVIEW_READY_PREVIEW + 5);
    expect(funnel.beyondPreview).toBe(5);
    expect(funnel.alreadyAdvanced).toBe(3);
    expect(funnel.ranked).toHaveLength(INTERVIEW_READY_PREVIEW + 5);
    expect(funnel.ranked[0]?.rank).toBe(1);
    expect(funnel.ranked[0]?.score).toBeGreaterThan(funnel.ranked[1]?.score ?? 0);
    expect(funnel.ranked.some((r) => r.applicationId === "hired" || r.applicationId === "gap" || r.applicationId === "interviewing" || r.applicationId === "offered")).toBe(false);
  });

  it("labels stages truthfully for the ready pool", () => {
    expect(readyPoolLabel("shortlisted")).toBe("Ready for interview consideration");
    expect(readyPoolLabel("interview")).toBe("At interview");
    expect(readyPoolLabel("offer")).toBe("Offer stage");
    expect(readyPoolLabel("hired")).toBe("Hired");
  });
});
