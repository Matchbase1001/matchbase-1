import { describe, expect, it } from "vitest";
import { seedDemoState, DEMO_IDS, DEMO_PASSWORD, DEMO_PORTAL_EMAIL } from "@/server/demo/seed";
import { verifyPassword } from "@/server/auth/password";
import { portalHome } from "@/server/auth/portal-admin";
import { evaluateApplication } from "@/lib/matching/evaluate";

describe("demo seed", () => {
  const started = performance.now();
  const state = seedDemoState(new Date("2026-10-11T10:00:00Z"));
  const ms = performance.now() - started;

  it("produces the documented volumes", () => {
    expect(state.organisations).toHaveLength(6);
    expect(state.jobs).toHaveLength(15);
    expect(state.candidates.filter((c) => !c.applicantOnly).length).toBeGreaterThanOrEqual(300);
    expect(state.applications.length).toBeGreaterThan(3400);
    expect(state.applications.filter((a) => a.jobId === DEMO_IDS.flagshipJob).length).toBeGreaterThanOrEqual(2400);
    expect(ms).toBeLessThan(15_000);
  });

  it("seeds a demo admin who can open the portal without a password change", () => {
    const admin = state.users.find((user) => user.id === DEMO_IDS.portalAdmin);
    expect(admin).toMatchObject({ name: "Matchbase Admin", email: DEMO_PORTAL_EMAIL, platformRole: "portal_admin", isDemo: true });
    expect(admin?.mustChangePassword).toBeFalsy();
    expect(portalHome(admin!)).toBe("/admin-portal");
    const cred = state.credentials.find((item) => item.userId === DEMO_IDS.portalAdmin);
    expect(verifyPassword(DEMO_PASSWORD, cred?.passwordHash ?? "")).toBe(true);
    expect(state.members.some((member) => member.userId === DEMO_IDS.portalAdmin)).toBe(false);
  });

  it("seeds Andy Kang / Hybe Collective as a fresh employer with no jobs or applications", () => {
    expect(state.organisations.some((o) => o.id === DEMO_IDS.hybe && o.name === "Hybe Collective")).toBe(true);
    expect(state.users.some((u) => u.id === DEMO_IDS.andy && u.name === "Andy Kang")).toBe(true);
    expect(state.members.some((m) => m.orgId === DEMO_IDS.hybe && m.userId === DEMO_IDS.andy && m.role === "owner")).toBe(true);
    expect(state.jobs.filter((j) => j.orgId === DEMO_IDS.hybe)).toHaveLength(0);
    expect(state.applications.filter((a) => a.orgId === DEMO_IDS.hybe)).toHaveLength(0);
    const hybe = state.organisations.find((o) => o.id === DEMO_IDS.hybe);
    expect(hybe?.verification?.status).toBe("abn_validated");
    expect(hybe?.verification?.checkedAbn).toBe("17697291642");
    expect(hybe?.verification?.abr?.legalName).toBe("DOWN UNDER KOREA PTY LTD");
    expect(hybe?.abn).toBeUndefined();
    expect(hybe?.legalName).toBe("DOWN UNDER KOREA PTY LTD");
  });

  it("never closes applications without a human decision", () => {
    for (const app of state.applications.filter((a) => a.stage === "closed")) {
      const last = app.stageHistory[app.stageHistory.length - 1];
      expect(last.by).not.toBe("system");
    }
  });

  it("never marks seeded credentials as independently verified", () => {
    for (const c of state.candidates) for (const q of c.qualifications) expect(q.source).not.toBe("verified");
  });

  it("sets up Sam's flagship application with missing Saturday finish time", () => {
    const job = state.jobs.find((j) => j.id === DEMO_IDS.flagshipJob)!;
    const app = state.applications.find((a) => a.id === "app_sam_flagship")!;
    const r = evaluateApplication(
      { applicationId: app.id, jobId: job.id, requirementsVersion: 1, requirements: job.requirements, facts: app.facts },
      { now: new Date("2026-10-11T10:00:00Z"), jobCountry: "Australia" },
    );
    expect(r.essential).toBe("insufficient_info");
    expect(r.missing.map((m) => m.question)).toContain("Are you available to work on Saturdays until 8 PM?");
  });

  it("has a realistic outcome mix for the high-volume job", () => {
    const job = state.jobs.find((j) => j.id === DEMO_IDS.flagshipJob)!;
    const counts: Record<string, number> = {};
    for (const app of state.applications.filter((a) => a.jobId === job.id)) {
      const r = evaluateApplication({ applicationId: app.id, jobId: job.id, requirementsVersion: 1, requirements: job.requirements, facts: app.facts }, { jobCountry: "Australia" });
      counts[r.essential] = (counts[r.essential] ?? 0) + 1;
    }
    console.info("flagship outcomes", counts, `seed ${Math.round(ms)}ms`);
    expect(counts.meets).toBeGreaterThan(200);
    expect(counts.insufficient_info).toBeGreaterThan(50);
    expect(counts.does_not_meet).toBeGreaterThan(50);
  });
});
