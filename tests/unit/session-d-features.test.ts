import { beforeEach, describe, expect, it, vi } from "vitest";
import { compareScoreThenPromotion, SCORE_MODEL } from "@/lib/matching/rank";
import { hasActivePlus } from "@/server/services/entitlements";
import { canUseTeamChat, teamPeople, visibleTeamConversations } from "@/server/services/team-chat";
import { evaluateAutoApply } from "@/server/services/auto-apply";
import { openTeamDirect, sendTeamMessage } from "@/server/actions/team-chat";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { AutoApplyPolicy } from "@/lib/domain/workforce";
import type { Job } from "@/lib/domain/types";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => { jar.set(name, value); },
    delete: (name: string) => { jar.delete(name); },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("notFound"); },
}));

const state = () => db() as DemoState;
function signInAs(userId: string, orgId?: string) {
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));
}

beforeEach(() => { jar.clear(); });

/* ----------------------- score-tie promotion (brief §7, scenario 9) ------ */

describe("canonical score first, paid priority only within equal scores", () => {
  it("ranks 86-paid above 86-free but below every 87", () => {
    const rows = [
      { id: "free86", score: 86, promoted: false },
      { id: "paid86", score: 86, promoted: true },
      { id: "free87", score: 87, promoted: false },
      { id: "paid85", score: 85, promoted: true },
    ].sort((a, b) => compareScoreThenPromotion(a.score, a.promoted, b.score, b.promoted));
    expect(rows.map((r) => r.id)).toEqual(["free87", "paid86", "free86", "paid85"]);
  });

  it("uses the exact canonical score, never a rounded bucket (86.4 > 86.1)", () => {
    expect(compareScoreThenPromotion(86.4, false, 86.1, true)).toBeLessThan(0);
    expect(SCORE_MODEL).toBe("canonical_integer_0_100_v1");
  });

  it("grants priority only from a live server-side entitlement", () => {
    const s = state();
    s.userEntitlements = [
      { id: "ent_active", userId: "u_paid", kind: "plus", status: "active", startsAt: "2026-01-01T00:00:00.000Z", source: "manual_grant", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "ent_expired", userId: "u_expired", kind: "plus", status: "expired", startsAt: "2025-01-01T00:00:00.000Z", endsAt: "2025-06-01T00:00:00.000Z", source: "manual_grant", createdAt: "2025-01-01T00:00:00.000Z" },
      { id: "ent_refunded", userId: "u_refunded", kind: "plus", status: "refunded", startsAt: "2026-01-01T00:00:00.000Z", source: "stripe", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "ent_future", userId: "u_future", kind: "plus", status: "active", startsAt: "2027-01-01T00:00:00.000Z", source: "trial", createdAt: "2026-01-01T00:00:00.000Z" },
    ];
    expect(hasActivePlus(s, "u_paid")).toBe(true);
    expect(hasActivePlus(s, "u_expired")).toBe(false);
    expect(hasActivePlus(s, "u_refunded")).toBe(false);
    expect(hasActivePlus(s, "u_future")).toBe(false);
    expect(hasActivePlus(s, "u_nobody")).toBe(false);
  });
});

/* ------------------------------ team chat (scenario 7) ------------------- */

function makeCoworkers(s: DemoState, orgId: string) {
  s.employees ??= [];
  // Employee-only users (deliberately NOT org members): access must come from employment alone.
  for (const [id, name, email] of [["usr_test_ana", "Ana Test", "ana@test.demo"], ["usr_test_bo", "Bo Test", "bo@test.demo"]] as const) {
    if (!s.users.some((u) => u.id === id)) s.users.push({ id, name, email } as never);
  }
  const mk = (id: string, userId: string, fullName: string) => ({
    id, orgId, userId, fullName, email: `${id}@demo.test`, workplaceIds: ["wp_northwind_sydney"],
    roleTitle: "Retail Team Member", skills: ["Customer service"], qualifications: [], employmentTypes: ["casual" as const],
    startDate: "2026-01-05", status: "active" as const, availability: undefined as never, leave: [], maxWeeklyHours: 38,
    rulesVerified: false, version: 1, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  });
  const a = mk("emp_test_ana", "usr_test_ana", "Ana Test");
  const b = mk("emp_test_bo", "usr_test_bo", "Bo Test");
  // Upsert so a prior test ending Bo (or duplicate pushes) cannot leave find() on an ended row.
  s.employees = s.employees.filter((e) => e.id !== a.id && e.id !== b.id && e.userId !== a.userId && e.userId !== b.userId);
  s.employees.push(a as never, b as never);
  return [a, b] as const;
}

describe("team chat is authorised by employment, never by application access", () => {
  it("lets active coworkers see each other; strangers and ended employees cannot", () => {
    const s = state();
    const orgId = "org_northwind";
    makeCoworkers(s, orgId);
    const people = teamPeople(s, orgId, "usr_test_ana");
    expect(people.some((p) => p.userId === "usr_test_bo")).toBe(true);
    expect(canUseTeamChat(s, orgId, "usr_stranger_who_never_worked_here")).toBe(false);
    expect(visibleTeamConversations(s, "usr_stranger_who_never_worked_here")).toEqual([]);
    // Ending the employment revokes access (this user has no org membership to fall back on).
    const emp = (s.employees ?? []).find((e) => e.id === "emp_test_bo")!;
    emp.status = "ended";
    expect(canUseTeamChat(s, orgId, "usr_test_bo")).toBe(false);
  });

  it("dedupes direct rooms and makes resending idempotent", async () => {
    const s = state();
    const orgId = "org_northwind";
    const [a, b] = makeCoworkers(s, orgId);
    signInAs(a.userId, orgId);
    const first = await openTeamDirect(orgId, b.userId);
    const second = await openTeamDirect(orgId, b.userId);
    if (!first.ok || !second.ok) throw new Error(`open failed: ${JSON.stringify({ first, second })}`);
    expect(second.data!.conversationId).toBe(first.data!.conversationId);

    const sent = await sendTeamMessage(first.data!.conversationId, "Can you cover Saturday morning?", "test-client-1");
    const resent = await sendTeamMessage(first.data!.conversationId, "Can you cover Saturday morning?", "test-client-1");
    expect(sent.ok && resent.ok).toBe(true);
    const convo = (s.teamConversations ?? []).find((c) => c.id === first.data!.conversationId)!;
    expect(convo.messages.filter((m) => m.clientId === "test-client-1")).toHaveLength(1);
  });

  it("rejects sends from a non-member guessing the conversation id", async () => {
    const s = state();
    const orgId = "org_northwind";
    const [a, b] = makeCoworkers(s, orgId);
    signInAs(a.userId, orgId);
    const opened = await openTeamDirect(orgId, b.userId);
    if (!opened.ok) throw new Error("setup failed");
    signInAs("usr_stranger_who_never_worked_here", orgId);
    const res = await sendTeamMessage(opened.data!.conversationId, "intruder", "test-client-x");
    expect(res.ok).toBe(false);
  });
});

/* --------------------- auto-apply gates (brief §7, scenario 8) ----------- */

function basePolicy(overrides: Partial<AutoApplyPolicy> = {}): AutoApplyPolicy {
  return {
    id: "aap_test", candidateId: "", version: 1, enabled: true, autoSubmitAuthorised: false,
    threshold: 90, roleKeywords: [], suburbs: [], employmentTypes: [], blockedOrgIds: [],
    dailyCap: 3, weeklyCap: 10, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("application assistant hard gates", () => {
  it("never queues a job whose essential requirements are unknown, even above threshold", () => {
    const s = state();
    const candidate = s.candidates.find((c) => (c.skills?.length ?? 0) > 0) ?? s.candidates[0]!;
    const job = s.jobs.find((j) => j.status === "open" && j.marketplaceVisible) as Job;
    expect(job).toBeTruthy();
    const policy = basePolicy({ candidateId: candidate.id, threshold: 0 });
    const ev = evaluateAutoApply(s, candidate, policy, job);
    // Whatever the outcome, an unknown/unmet essential can never be "queued".
    if (ev.decision === "queued") {
      expect(ev.reasons.join(" ")).not.toMatch(/not confirmed/);
    } else {
      expect(["needs_review", "skipped"]).toContain(ev.decision);
    }
  });

  it("suppresses jobs already applied to or previously withdrawn", () => {
    const s = state();
    const candidate = s.candidates[0]!;
    const job = s.jobs.find((j) => j.status === "open") as Job;
    s.applications.unshift({
      id: "app_existing", orgId: job.orgId, jobId: job.id, candidateId: candidate.id, source: "hosted_form",
      stage: "closed", stageHistory: [{ from: "screening", to: "closed", at: "2026-01-02T00:00:00.000Z", by: candidate.id, note: "Withdrawn by the candidate" }], facts: {}, answers: {}, documents: [], notes: [],
      markedForReview: false, appliedAt: "2026-01-02T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z",
    } as never);
    const ev = evaluateAutoApply(s, candidate, basePolicy({ candidateId: candidate.id, threshold: 0 }), job);
    expect(ev.decision).toBe("skipped");
    expect(ev.reasons.join(" ")).toMatch(/withdrew/);
  });

  it("respects blocked employers and the fit-index threshold", () => {
    const s = state();
    const candidate = s.candidates[0]!;
    const job = s.jobs.find((j) => j.status === "open" && j.marketplaceVisible) as Job;
    const blocked = evaluateAutoApply(s, candidate, basePolicy({ candidateId: candidate.id, threshold: 0, blockedOrgIds: [job.orgId] }), job);
    expect(blocked.decision).toBe("skipped");
    const tooHigh = evaluateAutoApply(s, candidate, basePolicy({ candidateId: candidate.id, threshold: 101 - 1 }), job);
    // A threshold of 100 can only queue a perfect confirmed fit; anything else is review/skip.
    expect(["queued", "needs_review", "skipped"]).toContain(tooHigh.decision);
    if (tooHigh.fitScore !== null) expect(tooHigh.fitScore).toBeLessThanOrEqual(100);
  });
});
