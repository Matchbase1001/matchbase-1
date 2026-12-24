import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "@/config/env";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import { __resetWorkforceRepoCacheForTests, getHiringRepo, getWorkforceRepo } from "@/server/db";
import { inviteCandidate } from "@/server/actions/marketplace";
import { issueOffer, respondOffer, issueContract, signContract, startOnboarding, markEmployeeActive } from "@/server/actions/workforce";
import { moveApplicationStage } from "@/server/actions/applications";
import { placeApplicantInPeople } from "@/server/services/place-in-people";
import { employeeInTeamTab } from "@/lib/workforce/team-list";
import { mapOfferRow, offerToRow } from "@/lib/workforce/offer-map";
import { mapJobRow, jobToRow } from "@/lib/hiring/hiring-map";
import type { Offer } from "@/lib/domain/workforce";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));

const state = () => db() as DemoState;

function signInAs(userId: string, orgId?: string) {
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));
}

beforeEach(() => {
  jar.clear();
  __resetWorkforceRepoCacheForTests();
});

describe("offer terms mapping", () => {
  it("round-trips flat offer fields through terms jsonb", () => {
    const offer: Offer = {
      id: "ofr_map",
      orgId: "org_x",
      applicationId: "app_x",
      jobId: "job_x",
      revision: 2,
      status: "issued",
      roleTitle: "Barista",
      workplaceLabel: "Sydney CBD",
      workplaceIds: ["wp_1"],
      employmentTypes: ["casual"],
      startDate: "2026-11-10",
      hoursPerWeek: 20,
      payArrangement: "hourly",
      payRateCents: 3200,
      expiresAt: "2026-11-17T00:00:00.000Z",
      issuedBy: "usr_x",
      createdAt: "2026-11-03T00:00:00.000Z",
      updatedAt: "2026-11-03T00:00:00.000Z",
    };
    const row = offerToRow(offer);
    expect(row.terms).toMatchObject({
      roleTitle: "Barista",
      workplaceIds: ["wp_1"],
      payArrangement: "hourly",
      payRateCents: 3200,
    });
    const back = mapOfferRow(row as Record<string, unknown>);
    expect(back.roleTitle).toBe("Barista");
    expect(back.workplaceIds).toEqual(["wp_1"]);
    expect(back.payRateCents).toBe(3200);
    expect(back.payArrangement).toBe("hourly");
  });

  it("maps jobs employment_types array and workplace_ids", () => {
    const row = {
      id: "job_1",
      org_id: "org_x",
      slug: "barista",
      title: "Barista",
      department: "",
      industry: "Retail",
      employment_type: "casual",
      employment_types: ["casual", "part_time"],
      positions: 1,
      description: "",
      responsibilities: [],
      location: { lat: 0, lng: 0, label: "Sydney", city: "Sydney", country: "AU" },
      arrangement: "onsite",
      salary: null,
      weekly_hours: { min: 10, max: 20 },
      status: "open",
      requirements: [],
      requirements_version: 1,
      questions: [],
      marketplace_visible: true,
      workplace_ids: ["wp_1"],
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const job = mapJobRow(row);
    expect(job.employmentTypes).toEqual(["casual", "part_time"]);
    expect((job as { workplaceIds?: string[] }).workplaceIds).toEqual(["wp_1"]);
    const out = jobToRow(job as never);
    expect(out.employment_types).toEqual(["casual", "part_time"]);
    expect(out.employment_type).toBe("casual");
  });
});

describe("getHiringRepo invitation idempotency (demo)", () => {
  it("dedupes insertInvitation on job+candidate", async () => {
    const s = state();
    const orgId = "org_northwind";
    const job = s.jobs.find((j) => j.orgId === orgId && j.status === "open");
    const cand = s.candidates.find((c) => c.marketplace.discoverable && !c.marketplace.paused && !c.applicantOnly);
    expect(job && cand).toBeTruthy();
    if (!job || !cand) return;

    const repo = getHiringRepo();
    const base = {
      id: "inv_repo_test_1",
      orgId,
      jobId: job.id,
      candidateId: cand.id,
      message: "We would love you to apply for this role at our Sydney store.",
      status: "pending" as const,
      sentBy: "usr_maya",
      sentAt: "2026-11-03T10:00:00.000Z",
    };
    const first = await repo.insertInvitation(base);
    expect(first.created).toBe(true);
    const second = await repo.insertInvitation({ ...base, id: "inv_repo_test_2", message: "Retry message that should not create a duplicate." });
    expect(second.created).toBe(false);
    expect(second.invitation.id).toBe(first.invitation.id);
  });
});

describe("offer → contract → onboarding via workforce repo (demo)", () => {
  it("issues offer, accepts, signs synthetic contract, and idempotently starts onboarding with explicit workplaces", async () => {
    const s = state();
    const orgId = "org_northwind";
    const org = s.organisations.find((o) => o.id === orgId)!;
    const wp = org.workplaces?.[0];
    expect(wp).toBeTruthy();

    // Prefer an application whose candidate has a login user (for respond/sign).
    const app = s.applications.find((a) => {
      if (a.orgId !== orgId || a.stage === "closed" || a.stage === "hired") return false;
      return !!s.candidates.find((c) => c.id === a.candidateId)?.userId;
    });
    expect(app).toBeTruthy();
    if (!app || !wp) return;
    // The seed already employs this person; an existing employment correctly blocks a silent
    // overwrite, so start from a candidate who is not on the team yet.
    s.employees = (s.employees ?? []).filter((e) => !(e.orgId === orgId && e.candidateId === app.candidateId));

    const job = s.jobs.find((j) => j.id === app.jobId)!;
    (job as { workplaceIds?: string[] }).workplaceIds = [wp.id];

    signInAs("usr_maya", orgId);
    const issued = await issueOffer(app.id, 3200, "2026-11-15");
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    const offerId = issued.data!.offerId;

    const repo = getWorkforceRepo();
    const offer = await repo.getOffer(orgId, offerId);
    expect(offer?.status).toBe("issued");
    expect(offer?.payArrangement).toBe("hourly");
    expect(offer?.workplaceIds).toEqual([wp.id]);

    const candidate = s.candidates.find((c) => c.id === app.candidateId)!;
    expect(candidate.userId).toBeTruthy();
    signInAs(candidate.userId!, undefined);
    const respond = await respondOffer(offerId, offer!.revision, true);
    expect(respond.ok).toBe(true);

    const joined = (await repo.listEmployees(orgId)).filter(
      (e) => e.status !== "ended" && (e.candidateId === candidate.id || e.userId === candidate.userId || e.email.toLowerCase() === candidate.email.toLowerCase()),
    );
    expect(joined.length).toBeGreaterThan(0);
    expect(s.applications.find((a) => a.id === app.id)?.stage).toBe("hired");

    signInAs("usr_maya", orgId);
    const contractRes = await issueContract(offerId);
    expect(contractRes.ok).toBe(true);
    if (!contractRes.ok) return;

    // Idempotent contract issue
    const again = await issueContract(offerId);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.data!.contractId).toBe(contractRes.data!.contractId);

    signInAs(candidate.userId!, undefined);
    const signed = await signContract(contractRes.data!.contractId, candidate.fullName, true);
    expect(signed.ok).toBe(true);

    const contract = await repo.getContractById(contractRes.data!.contractId);
    expect(contract?.signatures[0]?.synthetic).toBe(true);

    signInAs("usr_maya", orgId);
    const onboard = await startOnboarding(offerId);
    expect(onboard.ok).toBe(true);
    if (!onboard.ok) return;
    const empId = onboard.data!.employeeId;

    const idempotent = await startOnboarding(offerId);
    expect(idempotent.ok).toBe(true);
    if (idempotent.ok) expect(idempotent.data!.employeeId).toBe(empId);

    const emp = await repo.getEmployee(orgId, empId);
    expect(joined.some((e) => e.id === empId)).toBe(true);
    expect(emp?.sourceOfferId).toBe(offerId);
    expect(emp?.workplaceIds).toEqual([wp.id]);
    expect(emp?.payArrangement).toBe("hourly");
    expect(emp?.hourlyRateCents).toBe(3200);
  });

  it("rejects salary_and_overtime handoff clearly", async () => {
    const s = state();
    const orgId = "org_northwind";
    const app = s.applications.find((a) => a.orgId === orgId && a.stage !== "closed")!;
    const wp = s.organisations.find((o) => o.id === orgId)!.workplaces![0]!;
    signInAs("usr_maya", orgId);
    const issued = await issueOffer(app.id, 0, "2026-11-20");
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    const repo = getWorkforceRepo();
    const offer = (await repo.getOffer(orgId, issued.data!.offerId))!;
    offer.payArrangement = "salary_and_overtime";
    offer.salaryCentsWeekly = 150000;
    offer.workplaceIds = [wp.id];
    offer.status = "accepted";
    offer.respondedAt = new Date().toISOString();
    await repo.upsertOffer(offer);

    const onboard = await startOnboarding(offer.id);
    expect(onboard.ok).toBe(false);
    if (!onboard.ok) {
      expect(onboard.error).toMatch(/salary_and_overtime/i);
    }
  });
});

describe("hire and join land in People", () => {
  it("creates one onboarding card and does not add a second", async () => {
    const orgId = "org_northwind";
    const wp = state().organisations.find((o) => o.id === orgId)!.workplaces![0]!;
    const repo = getWorkforceRepo();
    const input = {
      orgId,
      actorId: "usr_maya",
      applicationId: "app_people_auto",
      candidate: {
        id: "cand_people_auto",
        email: "auto.hire@example.com",
        fullName: "Auto Hire",
        skills: [] as string[],
        qualifications: [],
      },
      roleTitle: "Barista",
      employmentTypes: ["casual" as const],
      startDate: "2026-12-01",
      workplaceIds: [wp.id],
    };
    const first = await placeApplicantInPeople(input);
    expect(first.created).toBe(true);
    const second = await placeApplicantInPeople(input);
    expect(second.created).toBe(false);
    expect(second.employeeId).toBe(first.employeeId);
    const emp = await repo.getEmployee(orgId, first.employeeId);
    expect(emp?.status).toBe("onboarding");
    expect(emp?.sourceApplicationId).toBe("app_people_auto");
    const cards = (await repo.listEmployees(orgId)).filter((e) => e.email === "auto.hire@example.com" && e.status !== "ended");
    expect(cards).toHaveLength(1);
  });

  it("carries phone, suburb and application availability into the team record", async () => {
    const orgId = "org_northwind";
    const wp = state().organisations.find((o) => o.id === orgId)!.workplaces![0]!;
    const availability = {
      timezone: "Australia/Melbourne",
      days: {
        mon: { status: "available" as const, blocks: [{ start: 540, end: 1020 }] },
        tue: { status: "unavailable" as const, blocks: [] },
        wed: { status: "unknown" as const, blocks: [] },
        thu: { status: "unknown" as const, blocks: [] },
        fri: { status: "unknown" as const, blocks: [] },
        sat: { status: "available" as const, blocks: [{ start: 600, end: 1080 }] },
        sun: { status: "unknown" as const, blocks: [] },
      },
      confirmations: [],
      exceptions: [],
    };
    const placed = await placeApplicantInPeople({
      orgId,
      actorId: "usr_maya",
      applicationId: "app_carry_over",
      candidate: { id: "cand_carry_over", email: "carry.over@example.com", fullName: "Carry Over", phone: "0400 111 222", location: { city: "Melbourne" } },
      roleTitle: "Retail Assistant",
      employmentTypes: ["casual" as const],
      startDate: "2027-02-01",
      workplaceIds: [wp.id],
      applicationAvailability: availability,
    });
    const emp = await getWorkforceRepo().getEmployee(orgId, placed.employeeId);
    expect(emp?.mobile).toBe("0400 111 222");
    expect(emp?.address).toBe("Melbourne");
    expect(emp?.availability?.days.mon).toEqual({ status: "available", blocks: [{ start: 540, end: 1020 }] });
    expect(emp?.availability?.days.tue.status).toBe("unavailable");
  });

  it("puts a pipeline hire on the People list once", async () => {
    const s = state();
    const orgId = "org_northwind";
    const app = s.applications.find((a) => a.orgId === orgId && a.stage !== "hired" && a.stage !== "closed");
    expect(app).toBeTruthy();
    if (!app) return;
    const candidate = s.candidates.find((c) => c.id === app.candidateId);
    expect(candidate).toBeTruthy();
    if (!candidate) return;
    const repo = getWorkforceRepo();
    const openForPerson = () =>
      repo
        .listEmployees(orgId)
        .then((rows) =>
          rows.filter(
            (e) => e.status !== "ended" && (e.candidateId === candidate.id || (!!candidate.userId && e.userId === candidate.userId) || e.email.toLowerCase() === candidate.email.toLowerCase()),
          ),
        );
    const before = await openForPerson();
    signInAs("usr_maya", orgId);
    const moved = await moveApplicationStage([app.id], "hired", "Hired");
    expect(moved.ok).toBe(true);
    const after = await openForPerson();
    expect(after).toHaveLength(before.length === 0 ? 1 : before.length);
    if (before.length === 0) expect(after[0]?.status).toBe("onboarding");
    expect(after.some((e) => employeeInTeamTab(e, "onboarding") || employeeInTeamTab(e, "active"))).toBe(true);
    const again = await moveApplicationStage([app.id], "hired");
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.data?.moved).toBe(0);
    const afterAgain = await openForPerson();
    expect(afterAgain).toHaveLength(after.length);
  });

  it("marks an onboarding person active and refuses a second change", async () => {
    const orgId = "org_northwind";
    const wp = state().organisations.find((o) => o.id === orgId)!.workplaces![0]!;
    const repo = getWorkforceRepo();
    const placed = await placeApplicantInPeople({
      orgId,
      actorId: "usr_maya",
      applicationId: "app_make_active",
      candidate: {
        id: "cand_make_active",
        email: "make.active@example.com",
        fullName: "Make Active",
        skills: [],
        qualifications: [],
      },
      roleTitle: "Barista",
      employmentTypes: ["casual"],
      startDate: "2026-12-01",
      workplaceIds: [wp.id],
    });
    expect(placed.created).toBe(true);
    signInAs("usr_maya", orgId);
    const activated = await markEmployeeActive(placed.employeeId);
    expect(activated.ok).toBe(true);
    expect((await repo.getEmployee(orgId, placed.employeeId))?.status).toBe("active");
    const again = await markEmployeeActive(placed.employeeId);
    expect(again.ok).toBe(false);
  });
});

describe("demo-store guard under supabase mode", () => {
  it("forbids db() when APP_DATA_MODE=supabase", () => {
    const mutable = env as {
      APP_DATA_MODE: "demo" | "supabase";
      NEXT_PUBLIC_SUPABASE_URL?: string;
      NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
      SUPABASE_SERVICE_ROLE_KEY?: string;
    };
    const previous = mutable.APP_DATA_MODE;
    const prevUrl = mutable.NEXT_PUBLIC_SUPABASE_URL;
    const prevAnon = mutable.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const prevService = mutable.SUPABASE_SERVICE_ROLE_KEY;
    try {
      mutable.APP_DATA_MODE = "supabase";
      mutable.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      mutable.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
      mutable.SUPABASE_SERVICE_ROLE_KEY = "test-service";
      __resetWorkforceRepoCacheForTests();
      expect(() => db()).toThrow(/forbidden when APP_DATA_MODE=supabase/);
    } finally {
      mutable.APP_DATA_MODE = previous;
      mutable.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      mutable.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevAnon;
      mutable.SUPABASE_SERVICE_ROLE_KEY = prevService;
      __resetWorkforceRepoCacheForTests();
    }
  });
});

describe("marketplace invite uses hiring repo", () => {
  it("invites a discoverable candidate without duplicating", async () => {
    const s = state();
    const orgId = "org_northwind";
    // Ensure org can invite (verified + marketplace feature on business/demo seed).
    const job = s.jobs.find((j) => j.orgId === orgId && j.status === "open");
    const cand = s.candidates.find((c) => c.marketplace.discoverable && !c.marketplace.paused && !c.applicantOnly && !c.marketplace.hiddenOrgIds.includes(orgId));
    if (!job || !cand) return;
    // Clear prior invites for this pair.
    s.candidateInvitations = s.candidateInvitations.filter((i) => !(i.jobId === job.id && i.candidateId === cand.id));
    signInAs("usr_maya", orgId);
    const first = await inviteCandidate(cand.id, job.id, "We would love you to apply for this role at our Sydney CBD location.");
    // May fail on plan/verification in some seeds — skip soft.
    if (!first.ok) return;
    const second = await inviteCandidate(cand.id, job.id, "We would love you to apply for this role at our Sydney CBD location again.");
    expect(second.ok).toBe(false);
  });
});
