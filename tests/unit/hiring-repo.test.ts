import { beforeEach, describe, expect, it } from "vitest";
import type { Application, CandidateInvitation, ClarificationRequest } from "@/lib/domain/types";
import { emptyAvailability } from "@/lib/domain/time";
import { __resetWorkforceRepoCacheForTests, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import { newId } from "@/server/util/ids";

const state = () => db() as DemoState;

beforeEach(() => {
  __resetWorkforceRepoCacheForTests();
});

function sampleApplication(overrides: Partial<Application> = {}): Application {
  const now = new Date().toISOString();
  return {
    id: newId("app"),
    orgId: "org_northwind",
    jobId: "job_hiring_repo_a",
    candidateId: "cand_hiring_repo_a",
    source: "hosted_form",
    stage: "applied",
    stageHistory: [{ from: null, to: "applied", at: now, by: "system" }],
    facts: {},
    answers: {},
    documents: [],
    notes: [],
    markedForReview: false,
    appliedAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function sampleClarification(overrides: Partial<ClarificationRequest> = {}): ClarificationRequest {
  const now = new Date().toISOString();
  return {
    id: newId("clr"),
    orgId: "org_northwind",
    jobId: "job_hiring_repo_a",
    applicationId: "app_hiring_repo_a",
    candidateId: "cand_hiring_repo_a",
    requirementId: "req_1",
    attribute: "years_experience",
    question: "How many years of experience do you have?",
    reason: "Essential requirement",
    answerType: "number",
    status: "pending",
    createdBy: "autopilot",
    createdAt: now,
    dueAt: now,
    remindersSent: 0,
    ...overrides,
  };
}

function sampleInvitation(overrides: Partial<CandidateInvitation> = {}): CandidateInvitation {
  return {
    id: newId("inv"),
    orgId: "org_northwind",
    jobId: "job_hiring_repo_a",
    candidateId: "cand_hiring_repo_a",
    message: "We would love you to apply for this role on our team.",
    status: "pending",
    sentBy: "usr_owner",
    sentAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("getHiringRepo demo idempotency", () => {
  it("insertApplication returns existing row on (jobId, candidateId) retry", async () => {
    const repo = getHiringRepo();
    const first = sampleApplication();
    const created = await repo.insertApplication(first);
    expect(created.created).toBe(true);
    expect(created.application.id).toBe(first.id);

    const retry = await repo.insertApplication(
      sampleApplication({
        id: newId("app"),
        jobId: first.jobId,
        candidateId: first.candidateId,
        stage: "screening",
      }),
    );
    expect(retry.created).toBe(false);
    expect(retry.application.id).toBe(first.id);
    expect(retry.application.stage).toBe("applied");
    expect(state().applications.filter((a) => a.jobId === first.jobId && a.candidateId === first.candidateId)).toHaveLength(1);
  });

  it("insertClarification returns existing pending row on open unique key", async () => {
    const repo = getHiringRepo();
    const first = sampleClarification();
    const created = await repo.insertClarification(first);
    expect(created.created).toBe(true);

    const retry = await repo.insertClarification(
      sampleClarification({
        id: newId("clr"),
        applicationId: first.applicationId,
        requirementId: first.requirementId,
        attribute: first.attribute,
        question: "Different wording same attribute",
      }),
    );
    expect(retry.created).toBe(false);
    expect(retry.request.id).toBe(first.id);
    expect(retry.request.question).toBe(first.question);
  });

  it("insertClarification allows a new pending after prior is answered", async () => {
    const repo = getHiringRepo();
    const first = sampleClarification({ attribute: "skills" });
    await repo.insertClarification(first);
    first.status = "answered";
    await repo.upsertClarification(first);

    const again = await repo.insertClarification(
      sampleClarification({
        id: newId("clr"),
        attribute: "skills",
        applicationId: first.applicationId,
        requirementId: first.requirementId,
      }),
    );
    expect(again.created).toBe(true);
    expect(again.request.id).not.toBe(first.id);
  });

  it("insertInvitation returns existing row on (jobId, candidateId) retry", async () => {
    const repo = getHiringRepo();
    const first = sampleInvitation();
    const created = await repo.insertInvitation(first);
    expect(created.created).toBe(true);

    const retry = await repo.insertInvitation(
      sampleInvitation({
        id: newId("inv"),
        jobId: first.jobId,
        candidateId: first.candidateId,
        message: "A different personal message that is long enough.",
      }),
    );
    expect(retry.created).toBe(false);
    expect(retry.invitation.id).toBe(first.id);
    expect(retry.invitation.message).toBe(first.message);
    expect(state().candidateInvitations.filter((i) => i.jobId === first.jobId && i.candidateId === first.candidateId)).toHaveLength(1);
  });

  it("listDiscoverableCandidates respects hidden org and paused flags", async () => {
    const repo = getHiringRepo();
    const at = new Date().toISOString();
    const candId = newId("cand");
    state().candidates.unshift({
      id: candId,
      fullName: "Disco Cover",
      preferredName: "Disco",
      email: `${candId}@demo.test`,
      location: { lat: 0, lng: 0, label: "Sydney", city: "Sydney", country: "AU" },
      headline: "Barista",
      summary: "",
      searchStatus: "actively_looking",
      experience: [],
      skills: ["Coffee"],
      qualifications: [],
      yearsExperience: 2,
      availability: emptyAvailability("Australia/Sydney"),
      preferences: {
        desiredTitles: [],
        industries: [],
        employmentTypes: [],
        arrangements: [],
        preferredLocations: [],
        willingToRelocate: false,
      },
      marketplace: { discoverable: true, paused: false, hiddenOrgIds: [] },
      consents: [],
      notificationPrefs: {
        inApp: true,
        email: false,
        clarificationRequests: true,
        invitations: true,
        jobRecommendations: true,
        maxClarificationsPerWeek: 3,
      },
      applicantOnly: false,
      isDemo: true,
      profileUpdatedAt: at,
      availabilityUpdatedAt: at,
      salaryUpdatedAt: at,
      createdAt: at,
    });

    const visible = await repo.listDiscoverableCandidates({ viewerOrgId: "org_northwind" });
    expect(visible.some((c) => c.id === candId)).toBe(true);

    const row = state().candidates.find((c) => c.id === candId)!;
    row.marketplace.hiddenOrgIds.push("org_northwind");
    const hidden = await repo.listDiscoverableCandidates({ viewerOrgId: "org_northwind" });
    expect(hidden.some((c) => c.id === candId)).toBe(false);

    row.marketplace.hiddenOrgIds = [];
    row.marketplace.paused = true;
    const paused = await repo.listDiscoverableCandidates({ viewerOrgId: "org_northwind" });
    expect(paused.some((c) => c.id === candId)).toBe(false);
  });
});
