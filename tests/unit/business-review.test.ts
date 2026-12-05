import { beforeEach, describe, expect, it, vi } from "vitest";
import { reviewOutcome } from "@/lib/abn/review";
import type { Organisation, User } from "@/lib/domain/types";
import { reviewBusiness } from "@/server/actions/admin";
import { db } from "@/server/demo/store";

const session = vi.hoisted(() => ({ user: null as User | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth/session")>();
  return { ...actual, getSessionUser: async () => (session.user ? { user: session.user } : null) };
});

const NOW = new Date("2026-10-14T00:00:00Z");
const reviewer: User = {
  id: "usr_reviewer",
  name: "Reviewer",
  email: "reviewer@matchbase.test",
  platformRole: "platform_admin",
  createdAt: "2026-01-01T00:00:00.000Z",
  isDemo: false,
};
const ctx = { reviewerId: reviewer.id, now: NOW, checkedAbnHeldByVerifiedOrg: false };
const pending: Pick<Organisation, "abn" | "verification"> = {
  verification: {
    status: "pending_review",
    source: "manual",
    checkedAt: "2026-10-01T00:00:00Z",
    checkedAbn: "84000000083",
    abr: { result: "unavailable" },
  },
};

describe("review rules", () => {
  it("verifying sets business_verified by hand and keeps the signup evidence", () => {
    const outcome = reviewOutcome(pending, { decision: "verify", note: "Checked ASIC extract and director ID." }, ctx);
    expect(outcome).toMatchObject({
      ok: true,
      verification: { status: "business_verified", source: "manual", reviewedBy: "usr_reviewer", reason: "Checked ASIC extract and director ID.", checkedAbn: "84000000083", abr: { result: "unavailable" } },
    });
  });

  it("needs a real note", () => {
    expect(reviewOutcome(pending, { decision: "verify", note: "  ok  " }, ctx)).toMatchObject({ ok: false, error: expect.stringMatching(/at least 10/) });
  });

  it("refuses a no-op", () => {
    expect(reviewOutcome(pending, { decision: "pending", note: "Still waiting for documents." }, ctx)).toMatchObject({ ok: false });
  });

  it("records the signup ABN when verifying, and never one held by a verified organisation", () => {
    expect(reviewOutcome(pending, { decision: "verify", note: "Checked ASIC extract.", recordAbn: true }, ctx)).toMatchObject({ ok: true, abn: "84000000083" });
    // recordAbn is ignored on restrict — restriction itself still succeeds.
    expect(reviewOutcome(pending, { decision: "restrict", note: "Couldn't confirm the business.", recordAbn: true }, ctx)).toMatchObject({
      ok: true,
      verification: { status: "restricted" },
    });
    expect(reviewOutcome(pending, { decision: "verify", note: "Checked ASIC extract.", recordAbn: true }, { ...ctx, checkedAbnHeldByVerifiedOrg: true })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/verified organisation/),
    });
    // Already has a canonical ABN — verify without reassignment.
    expect(reviewOutcome({ ...pending, abn: "51000000680" }, { decision: "verify", note: "Checked ASIC extract.", recordAbn: true }, ctx)).toMatchObject({
      ok: true,
      abn: undefined,
      verification: { status: "business_verified" },
    });
  });
});

describe("reviewBusiness action", () => {
  const maya = () => db().users.find((u) => u.id === "usr_maya")!;

  beforeEach(() => {
    session.user = null;
  });

  it("is only for platform admins", async () => {
    session.user = maya();
    const res = await reviewBusiness("org_northwind", { decision: "restrict", note: "Trying to restrict myself." });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/platform admins/) });
    expect(db().organisations.find((o) => o.id === "org_northwind")?.verification?.status).toBe("business_verified");
  });

  it("restricting pauses open jobs and tells the owner; verifying restores publishing", async () => {
    session.user = reviewer;
    const openBefore = db().jobs.filter((j) => j.orgId === "org_harbourline" && j.status === "open").map((j) => j.id);
    expect(openBefore.length).toBeGreaterThan(0);

    const restricted = await reviewBusiness("org_harbourline", { decision: "restrict", note: "Director didn't respond to our checks." });
    expect(restricted).toMatchObject({ ok: true, data: { pausedJobs: openBefore.length } });
    const org = db().organisations.find((o) => o.id === "org_harbourline")!;
    expect(org.verification).toMatchObject({ status: "restricted", source: "manual", reviewedBy: "usr_reviewer" });
    expect(db().jobs.filter((j) => openBefore.includes(j.id)).every((j) => j.status === "paused")).toBe(true);
    const ownerIds = db().members.filter((m) => m.orgId === org.id && m.role === "owner").map((m) => m.userId);
    expect(db().notifications.some((n) => ownerIds.includes(n.userId) && n.title === "Publishing is paused")).toBe(true);
    expect(db().jobs.filter((j) => openBefore.includes(j.id)).every((j) => j.marketplaceVisible === false)).toBe(true);
    expect(db().auditLogs[0]).toMatchObject({ action: "organisation.verification_reviewed", actorId: "usr_reviewer", orgId: org.id });

    const verified = await reviewBusiness("org_harbourline", { decision: "verify", note: "Director confirmed by phone and ASIC." });
    expect(verified).toMatchObject({ ok: true, data: { pausedJobs: 0 } });
    expect(org.verification?.status).toBe("business_verified");
  });
});
