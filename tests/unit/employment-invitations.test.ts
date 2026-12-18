import { beforeEach, describe, expect, it, vi } from "vitest";
import { respondEmploymentInvitation, sendEmploymentInvitation, withdrawEmploymentInvitation } from "@/server/actions/employment-invitations";
import { effectiveInvitationStatus } from "@/server/services/employment-invitations";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";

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
const asMaya = () => signInAs("usr_maya", "org_northwind");
const asSam = () => signInAs("usr_sam");

beforeEach(() => {
  jar.clear();
  const s = state();
  s.employmentInvitations = [];
  // Remove anything these tests created for Sam; seeded records stay.
  // The seed now employs Sam at Northwind; these tests need him as an outside candidate.
  s.employees = (s.employees ?? []).filter((e) => !(e.candidateId === "cand_sam" && (e.sourceInvitationId || e.orgId === "org_northwind")));
  s.onboardingTasks = (s.onboardingTasks ?? []).filter((t) => !String(t.employeeId).startsWith("emp_inv_"));
  s.payrollProfiles = (s.payrollProfiles ?? []).filter((p) => !String(p.employeeId).startsWith("emp_inv_"));
});

async function sendToSam() {
  asMaya();
  const res = await sendEmploymentInvitation({ candidateId: "cand_sam", roleTitle: "Retail Team Member", message: "Join us", expiresInDays: 14 });
  if (!res.ok) throw new Error(res.error);
  return res.data!.invitationId;
}

describe("employment invitations", () => {
  it("an authorised employer sends; the candidate is notified; status is pending", async () => {
    const id = await sendToSam();
    const inv = state().employmentInvitations!.find((i) => i.id === id)!;
    expect(inv.status).toBe("pending");
    expect(inv.orgId).toBe("org_northwind");
    expect(state().notifications.some((n) => n.userId === "usr_sam" && n.title.includes("invited you to join"))).toBe(true);
  });

  it("a second live pending invitation is rejected", async () => {
    await sendToSam();
    asMaya();
    const res = await sendEmploymentInvitation({ candidateId: "cand_sam", roleTitle: "Again", message: "", expiresInDays: 14 });
    expect(res.ok).toBe(false);
  });

  it("accept creates one onboarding employment without copying Hiring availability", async () => {
    const id = await sendToSam();
    const cand = state().candidates.find((c) => c.id === "cand_sam")!;
    asSam();
    const res = await respondEmploymentInvitation(id, true);
    expect(res.ok).toBe(true);
    const inv = state().employmentInvitations!.find((i) => i.id === id)!;
    expect(inv.status).toBe("accepted");
    const emps = state().employees!.filter((e) => e.sourceInvitationId === id);
    expect(emps).toHaveLength(1);
    expect(emps[0]!.status).toBe("onboarding");
    expect(emps[0]!.candidateId).toBe("cand_sam");
    expect(emps[0]!.availability).toBeUndefined();
    expect(state().notifications.some((n) => n.userId === "usr_sam" && n.sourceKey === `availability:setup:${emps[0]!.id}`)).toBe(true);
    const hiringBefore = structuredClone(cand.availability);
    cand.availability = { ...cand.availability, timezone: "Pacific/Auckland" };
    expect(emps[0]!.availability).toBeUndefined();
    cand.availability = hiringBefore;
    expect(state().onboardingTasks!.some((t) => t.employeeId === emps[0]!.id)).toBe(true);
    expect(state().payrollProfiles!.some((p) => p.employeeId === emps[0]!.id)).toBe(true);
    const again = await respondEmploymentInvitation(id, true);
    expect(again.ok).toBe(true);
    expect(state().employees!.filter((e) => e.sourceInvitationId === id)).toHaveLength(1);
  });

  it("decline records the response and creates no employment", async () => {
    const id = await sendToSam();
    asSam();
    const res = await respondEmploymentInvitation(id, false);
    expect(res.ok).toBe(true);
    expect(state().employmentInvitations!.find((i) => i.id === id)!.status).toBe("declined");
    expect(state().employees!.some((e) => e.sourceInvitationId === id)).toBe(false);
  });

  it("an expired invitation cannot be accepted and is marked expired", async () => {
    const id = await sendToSam();
    const inv = state().employmentInvitations!.find((i) => i.id === id)!;
    inv.expiresAt = "2020-01-01T00:00:00.000Z";
    expect(effectiveInvitationStatus(inv)).toBe("expired");
    asSam();
    const res = await respondEmploymentInvitation(id, true);
    expect(res.ok).toBe(false);
    expect(state().employmentInvitations!.find((i) => i.id === id)!.status).toBe("expired");
    expect(state().employees!.some((e) => e.sourceInvitationId === id)).toBe(false);
  });

  it("omitting expiry leaves expiresAt unset and stays pending forever until answered", async () => {
    asMaya();
    const res = await sendEmploymentInvitation({
      candidateId: "cand_sam",
      roleTitle: "No expiry role",
      message: "",
      expiresInDays: null,
    });
    expect(res.ok).toBe(true);
    if (!res.ok || !res.data) throw new Error(!res.ok ? res.error : "missing data");
    const invitationId = res.data.invitationId;
    const inv = state().employmentInvitations!.find((i) => i.id === invitationId)!;
    expect(inv.expiresAt).toBeUndefined();
    expect(effectiveInvitationStatus(inv)).toBe("pending");
    asSam();
    expect((await respondEmploymentInvitation(inv.id, true)).ok).toBe(true);
  });

  it("a withdrawn invitation cannot be accepted", async () => {
    const id = await sendToSam();
    asMaya();
    expect((await withdrawEmploymentInvitation(id)).ok).toBe(true);
    asSam();
    const res = await respondEmploymentInvitation(id, true);
    expect(res.ok).toBe(false);
    expect(state().employees!.some((e) => e.sourceInvitationId === id)).toBe(false);
  });

  it("another candidate cannot respond to Sam's invitation", async () => {
    const id = await sendToSam();
    const s = state();
    const sam = s.candidates.find((c) => c.id === "cand_sam")!;
    const clone = structuredClone(sam);
    clone.id = "cand_other";
    clone.userId = "usr_other";
    clone.fullName = "Other Person";
    s.candidates.push(clone);
    s.users.push({ ...s.users.find((u) => u.id === "usr_sam")!, id: "usr_other", name: "Other Person", email: "other@example.demo", candidateId: "cand_other" });
    signInAs("usr_other");
    const res = await respondEmploymentInvitation(id, true);
    expect(res.ok).toBe(false);
    expect(state().employees!.some((e) => e.sourceInvitationId === id)).toBe(false);
  });

  it("another organisation's employer cannot withdraw Northwind's invitation", async () => {
    const id = await sendToSam();
    signInAs("usr_grace");
    const res = await withdrawEmploymentInvitation(id);
    expect(res.ok).toBe(false);
    expect(state().employmentInvitations!.find((i) => i.id === id)!.status).toBe("pending");
  });

  it("an existing live employment blocks a fresh invitation", async () => {
    const id = await sendToSam();
    asSam();
    await respondEmploymentInvitation(id, true);
    asMaya();
    const res = await sendEmploymentInvitation({ candidateId: "cand_sam", roleTitle: "Second", message: "", expiresInDays: 14 });
    expect(res.ok).toBe(false);
  });

  it("accept reuses a manual employee matched by email instead of creating a second card", async () => {
    const id = await sendToSam();
    const s = state();
    const cand = s.candidates.find((c) => c.id === "cand_sam")!;
    // Invite already pending, then employer also Adds manually with the same email.
    s.employees!.unshift({
      id: "emp_manual_jonah",
      orgId: "org_northwind",
      fullName: cand.fullName,
      email: cand.email,
      workplaceIds: [],
      roleTitle: "Retail Team Member",
      skills: [],
      qualifications: [],
      employmentTypes: ["casual"],
      startDate: "2026-01-01",
      status: "onboarding",
      leave: [],
      version: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    asSam();
    const res = await respondEmploymentInvitation(id, true);
    expect(res.ok).toBe(true);
    const jonahs = s.employees!.filter((e) => e.orgId === "org_northwind" && e.email.toLowerCase() === cand.email.toLowerCase() && e.status !== "ended");
    expect(jonahs).toHaveLength(1);
    expect(jonahs[0]!.id).toBe("emp_manual_jonah");
    expect(jonahs[0]!.candidateId).toBe("cand_sam");
    expect(jonahs[0]!.sourceInvitationId).toBe(id);
  });

  it("sending is blocked when a manual employee already shares the candidate email", async () => {
    const s = state();
    const cand = s.candidates.find((c) => c.id === "cand_sam")!;
    s.employees!.unshift({
      id: "emp_manual_block",
      orgId: "org_northwind",
      fullName: cand.fullName,
      email: cand.email,
      workplaceIds: [],
      roleTitle: "Team member",
      skills: [],
      qualifications: [],
      employmentTypes: ["casual"],
      startDate: "2026-01-01",
      status: "onboarding",
      leave: [],
      version: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    asMaya();
    const res = await sendEmploymentInvitation({
      candidateId: "cand_sam",
      roleTitle: "Retail",
      message: "",
      expiresInDays: 14,
    });
    expect(res.ok).toBe(false);
  });
});
