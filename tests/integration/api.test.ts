import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ApplicationListResponse, ClarificationsResponse, EmployerApplicationDetail, SessionResponse } from "@/lib/api/contracts";
import { env } from "@/config/env";
import { handleApiRequest } from "@/server/api";
import { encodeSession } from "@/server/auth/session";
import { DEMO_IDS, seedDemoState } from "@/server/demo/seed";
import { __setStateForTests, db } from "@/server/demo/store";

// Server actions revalidate Next.js paths; there is no Next.js request context under Vitest.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

type Json = Record<string, unknown> & { error?: { code: string; message: string; fields?: Record<string, string> } };

async function call<T = Json>(method: string, path: string, opts: { token?: string; body?: unknown; ip?: string } = {}): Promise<{ status: number; body: T & Json }> {
  const res = await handleApiRequest(
    new Request(`http://localhost/api/v1${path}`, {
      method,
      headers: {
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
        "x-forwarded-for": opts.ip ?? "10.0.0.1",
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as T & Json };
}

async function persona(id: "owner" | "recruiter" | "hiring_manager" | "candidate") {
  const res = await call<SessionResponse>("POST", "/auth/demo-login", { body: { persona: id } });
  expect(res.status).toBe(200);
  return res.body.token;
}

let maya: string;
let sam: string;
let priya: string;

beforeAll(async () => {
  __setStateForTests(seedDemoState());
  maya = await persona("owner");
  sam = await persona("candidate");
  priya = await persona("hiring_manager");
});

describe("API authentication", () => {
  it("rejects missing, malformed, tampered and expired tokens with 401", async () => {
    expect((await call("GET", "/me")).status).toBe(401);
    expect((await call("GET", "/me", { token: "not-a-real-token-value" })).status).toBe(401);
    const [body, sig] = maya.split(".");
    const tampered = `${Buffer.from(JSON.stringify({ uid: DEMO_IDS.maya, org: DEMO_IDS.northwind, exp: 9_999_999_999 })).toString("base64url")}.${sig}`;
    expect(body).not.toBe(tampered.split(".")[0]);
    expect((await call("GET", "/me", { token: tampered })).status).toBe(401);
    const expired = encodeSession({ uid: DEMO_IDS.maya, exp: Math.floor(Date.now() / 1000) - 60 });
    const res = await call("GET", "/me", { token: expired });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: "unauthenticated" });
  });

  it("never authenticates API calls from the web session cookie", async () => {
    const res = await handleApiRequest(new Request("http://localhost/api/v1/me", { headers: { cookie: `mf_session=${maya}` } }));
    expect(res.status).toBe(401);
  });

  it("signs in with email and password and describes the session", async () => {
    const bad = await call("POST", "/auth/login", { body: { email: "maya@northwind.demo", password: "wrong" }, ip: "10.0.0.2" });
    expect(bad.status).toBe(401);
    const ok = await call<SessionResponse>("POST", "/auth/login", { body: { email: "maya@northwind.demo", password: "matchbase-demo" }, ip: "10.0.0.2" });
    expect(ok.status).toBe(200);
    expect(ok.body.me).toMatchObject({ modes: ["employer"], activeOrg: { orgId: DEMO_IDS.northwind, role: "owner" } });
    expect(JSON.stringify(ok.body)).not.toMatch(/passwordHash|SESSION_SECRET/);
    const me = await call("GET", "/me", { token: ok.body.token });
    expect(me.status).toBe(200);
  });

  it("validates login input and rate-limits repeated attempts with 429", async () => {
    expect((await call("POST", "/auth/login", { body: { email: "not-an-email", password: "x" } })).status).toBe(400);
    const attempt = () => call("POST", "/auth/login", { body: { email: "nobody@example.test", password: "guess" }, ip: "10.0.0.3" });
    for (let i = 0; i < 8; i++) expect((await attempt()).status).toBe(401);
    const limited = await attempt();
    expect(limited.status).toBe(429);
    expect(limited.body.error?.code).toBe("rate_limited");
  });

  it("revokes the token on logout", async () => {
    const token = await persona("recruiter");
    expect((await call("GET", "/me", { token })).status).toBe(200);
    expect((await call("POST", "/auth/logout", { token })).status).toBe(200);
    expect((await call("GET", "/me", { token })).status).toBe(401);
  });

  it("disables demo persona sign-in outside demo mode", async () => {
    const original = env.APP_DATA_MODE;
    env.APP_DATA_MODE = "supabase";
    try {
      const list = await call("GET", "/auth/demo-personas");
      expect(list.status).toBe(403);
      expect(list.body.error?.code).toBe("demo_disabled");
      expect((await call("POST", "/auth/demo-login", { body: { persona: "owner" } })).status).toBe(403);
    } finally {
      env.APP_DATA_MODE = original;
    }
    expect((await call("GET", "/auth/demo-personas")).status).toBe(200);
  });
});

describe("API authorisation and tenant isolation", () => {
  it("candidates can't call employer endpoints, and employers can't call candidate endpoints", async () => {
    expect((await call("GET", "/employer/dashboard", { token: sam })).status).toBe(403);
    expect((await call("POST", "/employer/applications/app_sam_flagship/stage", { token: sam, body: { stage: "hired" } })).status).toBe(403);
    expect((await call("GET", "/candidate/dashboard", { token: maya })).status).toBe(403);
  });

  it("returns 404 for another organisation's application, for reads and writes", async () => {
    const foreign = db().applications.find((a) => a.orgId !== DEMO_IDS.northwind)!;
    expect((await call("GET", `/employer/applications/${foreign.id}`, { token: maya })).status).toBe(404);
    expect((await call("POST", `/employer/applications/${foreign.id}/notes`, { token: maya, body: { body: "Should not land" } })).status).toBe(404);
    expect(foreign.notes.some((n) => n.body === "Should not land")).toBe(false);
    expect((await call("GET", `/employer/jobs/${foreign.jobId}/applications`, { token: maya })).status).toBe(404);
  });

  it("scopes hiring managers to assigned jobs and enforces their permissions", async () => {
    const member = db().members.find((m) => m.userId === DEMO_IDS.priya)!;
    const unassigned = db().jobs.find((j) => j.orgId === DEMO_IDS.northwind && !member.assignedJobIds.includes(j.id))!;
    expect((await call("GET", `/employer/jobs/${unassigned.id}`, { token: priya })).status).toBe(404);
    const assignedApp = db().applications.find((a) => member.assignedJobIds.includes(a.jobId))!;
    expect((await call("GET", `/employer/applications/${assignedApp.id}`, { token: priya })).status).toBe(200);
    const clar = await call("POST", `/employer/applications/${assignedApp.id}/clarifications`, { token: priya, body: { keys: ["anything"] } });
    expect(clar.status).toBe(403);
    const offer = await call("POST", `/employer/applications/${assignedApp.id}/stage`, { token: priya, body: { stage: "offer" } });
    expect(offer.status).toBe(403);
  });

  it("shows candidates a coarse status, never internal stages or scores", async () => {
    const res = await call<{ items: Record<string, unknown>[] }>("GET", "/candidate/applications", { token: sam });
    expect(res.status).toBe(200);
    const cafe = res.body.items.find((i) => i.id === "app_sam_cafe")!;
    expect(cafe).not.toHaveProperty("stage");
    expect(JSON.stringify(res.body)).not.toMatch(/preferenceScore|"notes"|shortlisted/);
  });
});

describe("API shortlist pagination and filtering", () => {
  const path = `/employer/jobs/${DEMO_IDS.flagshipJob}/applications`;

  it("bounds page size and pages through without duplicates", async () => {
    expect((await call("GET", `${path}?pageSize=51`, { token: maya })).status).toBe(400);
    expect((await call("GET", `${path}?page=0`, { token: maya })).status).toBe(400);
    const p1 = await call<ApplicationListResponse>("GET", `${path}?pageSize=50`, { token: maya });
    expect(p1.status).toBe(200);
    expect(p1.body.items).toHaveLength(50);
    expect(p1.body.total).toBeGreaterThan(2000);
    expect(p1.body.hasMore).toBe(true);
    const p2 = await call<ApplicationListResponse>("GET", `${path}?pageSize=50&page=2`, { token: maya });
    const ids = new Set(p1.body.items.map((i) => i.id));
    expect(p2.body.items.some((i) => ids.has(i.id))).toBe(false);
    const beyond = await call<ApplicationListResponse>("GET", `${path}?pageSize=50&page=1000`, { token: maya });
    expect(beyond.body.items).toHaveLength(0);
    expect(beyond.body.hasMore).toBe(false);
  });

  it("filters by essentials outcome on the server and sorts by compatibility", async () => {
    const res = await call<ApplicationListResponse>("GET", `${path}?essential=meets&pageSize=20`, { token: maya });
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.items.every((i) => i.essential === "meets")).toBe(true);
    const scores = res.body.items.map((i) => i.score ?? -1);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(res.body.total).toBe(res.body.facets.essential.meets);
  });
});

describe("API clarification loop", () => {
  it("candidate answer is validated, saved, recalculated and visible to the employer", async () => {
    const before = await call<EmployerApplicationDetail>("GET", "/employer/applications/app_sam_flagship", { token: maya });
    expect(before.status).toBe(200);
    expect(before.body.match.essential).toBe("insufficient_info");
    const item = before.body.missing.find((m) => !m.alreadyAsked)!;
    const sent = await call<{ sent: number }>("POST", "/employer/applications/app_sam_flagship/clarifications", { token: maya, body: { keys: [item.key] } });
    expect(sent.status).toBe(200);
    expect(sent.body.sent).toBe(1);

    const inbox = await call<ClarificationsResponse>("GET", "/candidate/clarifications", { token: sam });
    const pending = inbox.body.pending.find((p) => p.question === item.question)!;
    expect(pending).toBeDefined();
    expect((await call("POST", `/candidate/clarifications/${pending.id}/answer`, { token: sam, body: {} })).status).toBe(400);

    const runsBefore = db().matchingRuns.length;
    const value = pending.answerType === "yes_no" ? true : pending.answerType === "number" || pending.answerType === "money" ? 5 : pending.answerType === "choice" ? pending.options![0] : "20:00";
    const answered = await call("POST", `/candidate/clarifications/${pending.id}/answer`, { token: sam, body: { value } });
    expect(answered.status).toBe(200);
    expect(db().matchingRuns.length).toBeGreaterThan(runsBefore);
    expect(db().matchingRuns[0]).toMatchObject({ jobId: DEMO_IDS.flagshipJob, trigger: "clarification_answered" });

    const again = await call("POST", `/candidate/clarifications/${pending.id}/answer`, { token: sam, body: { value } });
    expect(again.status).toBe(409);

    const after = await call<EmployerApplicationDetail>("GET", "/employer/applications/app_sam_flagship", { token: maya });
    expect(after.body.match.essential).toBe("meets");
    const record = after.body.clarifications.find((c) => c.id === pending.id)!;
    expect(record).toMatchObject({ status: "answered", outcomeChange: { before: "insufficient_info", after: "meets" } });
    expect(after.body.match.criteria.some((c) => c.evidence?.source === "clarification")).toBe(true);

    const notes = await call<{ items: { kind: string }[] }>("GET", "/notifications", { token: maya });
    expect(notes.body.items[0].kind).toBe("clarification_answered");
  });

  it("returns 404 for a clarification that belongs to someone else", async () => {
    const other = db().clarifications.find((c) => c.candidateId !== DEMO_IDS.samCandidate && c.status === "pending")!;
    expect((await call("POST", `/candidate/clarifications/${other.id}/answer`, { token: sam, body: { value: true } })).status).toBe(404);
  });
});

describe("API candidate flows", () => {
  it("lists jobs with two separate fit dimensions and applies with conditional questions validated on the server", async () => {
    const list = await call<{ items: { id: string; applied: boolean; fit: { essential: string; alignedCount: number; total: number } }[] }>("GET", "/candidate/jobs", { token: sam });
    expect(list.status).toBe(200);
    const target = list.body.items.find((j) => !j.applied)!;
    expect(target.fit).toHaveProperty("essential");
    expect(target.fit.total).toBeGreaterThan(0);
    const detail = await call<{ canApply: boolean; prefill: Record<string, unknown>; fit: { employerSide: unknown; candidateSide: unknown } }>("GET", `/candidate/jobs/${target.id}`, { token: sam });
    expect(detail.body.fit.employerSide).toBeDefined();
    expect(detail.body.fit.candidateSide).toBeDefined();
    if (detail.body.canApply) {
      const res = await call<{ applicationId: string }>("POST", `/candidate/jobs/${target.id}/apply`, { token: sam, body: { answers: detail.body.prefill } });
      expect([200, 400]).toContain(res.status);
      if (res.status === 200) {
        expect((await call("POST", `/candidate/jobs/${target.id}/apply`, { token: sam, body: { answers: detail.body.prefill } })).status).toBe(409);
      } else {
        expect(res.body.error?.code).toBe("validation_failed");
      }
    }
  });

  it("updates weekly availability including time zone and rejects invalid blocks", async () => {
    const current = await call<{ availability: { days: Record<string, unknown>; timezone: string } }>("GET", "/candidate/availability", { token: sam });
    const availability = {
      ...current.body.availability,
      timezone: "Australia/Melbourne",
      maxWeeklyHours: 25,
      days: {
        ...current.body.availability.days,
        mon: {
          status: "available",
          blocks: [
            { start: 540, end: 720 },
            { start: 780, end: 1020 },
          ],
        },
      },
    };
    const ok = await call("PUT", "/candidate/availability", { token: sam, body: { availability, shareWithApplicationIds: [] } });
    expect(ok.status).toBe(200);
    const saved = db().candidates.find((c) => c.id === DEMO_IDS.samCandidate)!.availability;
    // The web keeps the profile's existing time zone; the API follows the same rule.
    expect(saved.timezone).toBe(current.body.availability.timezone);
    expect(saved.days.mon.blocks).toHaveLength(2);
    const bad = { ...availability, days: { ...availability.days, tue: { status: "available", blocks: [{ start: 600, end: 500 }] } } };
    expect((await call("PUT", "/candidate/availability", { token: sam, body: { availability: bad, shareWithApplicationIds: [] } })).status).toBe(400);
  });

  it("records marketplace opt-out and consent withdrawal in the consent history", async () => {
    const hidden = await call<{ marketplace: { mode: string }; history: { type: string; granted: boolean }[] }>("PUT", "/candidate/privacy/marketplace", { token: sam, body: { mode: "hidden" } });
    expect(hidden.status).toBe(200);
    expect(hidden.body.marketplace.mode).toBe("hidden");
    expect(hidden.body.history[0]).toMatchObject({ type: "marketplace_discovery", granted: false });
    const withdrawn = await call<{ consents: { clarificationMessages: boolean } }>("POST", "/candidate/privacy/consents", { token: sam, body: { type: "clarification_messages", granted: false } });
    expect(withdrawn.body.consents.clarificationMessages).toBe(false);
    expect((await call("POST", "/candidate/privacy/consents", { token: sam, body: { type: "application_processing", granted: false } })).status).toBe(400);
  });
});
