import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import {
  __resetWorkforceRepoCacheForTests,
  getMessagingRepo,
} from "@/server/db";
import { sendChatMessage } from "@/server/actions/chat";
import { openTeamDirect, sendTeamMessage } from "@/server/actions/team-chat";
import { canAccessRoom, canUseTeamChat } from "@/lib/chat/team-auth";
import { MESSAGING_DENIAL, classifyMessagingDenial } from "@/lib/chat/messaging-denial";
import { authSnapshotFromDemo } from "@/server/services/team-chat";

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
  jar.set(
    SESSION_COOKIE,
    encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }),
  );
}

function makeCoworkers(s: DemoState, orgId: string) {
  s.employees ??= [];
  for (const [id, name, email] of [
    ["usr_msg_ana", "Ana Msg", "ana.msg@test.demo"],
    ["usr_msg_bo", "Bo Msg", "bo.msg@test.demo"],
  ] as const) {
    if (!s.users.some((u) => u.id === id)) s.users.push({ id, name, email, createdAt: "2026-01-01T00:00:00.000Z", isDemo: true });
  }
  const mk = (id: string, userId: string, fullName: string) => ({
    id,
    orgId,
    userId,
    fullName,
    email: `${id}@demo.test`,
    workplaceIds: ["wp_northwind_sydney"],
    roleTitle: "Retail Team Member",
    skills: ["Customer service"],
    qualifications: [],
    employmentTypes: ["casual" as const],
    startDate: "2026-01-05",
    status: "active" as const,
    leave: [],
    maxWeeklyHours: 38,
    rulesVerified: false,
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  const a = mk("emp_msg_ana", "usr_msg_ana", "Ana Msg");
  const b = mk("emp_msg_bo", "usr_msg_bo", "Bo Msg");
  s.employees = s.employees.filter((e) => e.id !== a.id && e.id !== b.id && e.userId !== a.userId && e.userId !== b.userId);
  s.employees.push(a as never, b as never);
  return [a, b] as const;
}

beforeEach(() => {
  jar.clear();
  __resetWorkforceRepoCacheForTests();
});

describe("getMessagingRepo team idempotency + authz (demo)", () => {
  it("dedupes appendTeamMessage by clientId via the repo", async () => {
    const s = state();
    const orgId = "org_northwind";
    const [a, b] = makeCoworkers(s, orgId);
    signInAs(a.userId!, orgId);
    const opened = await openTeamDirect(orgId, b.userId!);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;

    const repo = getMessagingRepo();
    const at = "2026-11-03T10:00:00.000Z";
    const first = await repo.appendTeamMessage(opened.data!.conversationId, {
      id: "msg_repo_1",
      senderUserId: a.userId!,
      body: "Cover?",
      at,
      clientId: "client-repo-1",
    });
    const second = await repo.appendTeamMessage(opened.data!.conversationId, {
      id: "msg_repo_1b",
      senderUserId: a.userId!,
      body: "Cover?",
      at,
      clientId: "client-repo-1",
    });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.message.id).toBe(first.message.id);

    const conv = await repo.getTeamConversation(opened.data!.conversationId);
    expect(conv?.messages.filter((m) => m.clientId === "client-repo-1")).toHaveLength(1);
  });

  it("denies send after employment ends (access revocation)", async () => {
    const s = state();
    const orgId = "org_northwind";
    const [a, b] = makeCoworkers(s, orgId);
    signInAs(a.userId!, orgId);
    const opened = await openTeamDirect(orgId, b.userId!);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;

    const emp = (s.employees ?? []).find((e) => e.id === "emp_msg_ana")!;
    emp.status = "ended";
    const snap = authSnapshotFromDemo(s);
    const conv = (await getMessagingRepo().getTeamConversation(opened.data!.conversationId))!;
    expect(canUseTeamChat(snap, orgId, a.userId!)).toBe(false);
    expect(canAccessRoom(snap, conv, a.userId!)).toBe(false);

    const res = await sendTeamMessage(opened.data!.conversationId, "still here?", "client-after-end");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      // Team rooms stay enumeration-safe: revoked looks like not-found.
      expect(res.error).toBe(MESSAGING_DENIAL.notFound);
      expect(classifyMessagingDenial(res.error)).toBe("notFound");
    }
  });

  it("rejects a stranger guessing a conversation id", async () => {
    const s = state();
    const orgId = "org_northwind";
    const [a, b] = makeCoworkers(s, orgId);
    signInAs(a.userId!, orgId);
    const opened = await openTeamDirect(orgId, b.userId!);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;

    if (!s.users.some((u) => u.id === "usr_stranger_msg_repo")) {
      s.users.push({
        id: "usr_stranger_msg_repo",
        name: "Stranger",
        email: "stranger.msg@test.demo",
        createdAt: "2026-01-01T00:00:00.000Z",
        isDemo: true,
      });
    }
    signInAs("usr_stranger_msg_repo", orgId);
    const res = await sendTeamMessage(opened.data!.conversationId, "intruder", "x");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe(MESSAGING_DENIAL.notFound);
  });

  it("denies team send when the session expired (reconnect path)", async () => {
    jar.clear();
    const res = await sendTeamMessage("tch_missing", "hello", "client-expired");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe(MESSAGING_DENIAL.sessionExpired);
      expect(classifyMessagingDenial(res.error)).toBe("sessionExpired");
    }
  });
});

describe("hiring chat idempotency via messaging repo (demo)", () => {
  it("dedupes hiring sends with the same clientId", async () => {
    const s = state();
    const conv = (s.conversations ?? [])[0];
    expect(conv).toBeTruthy();
    if (!conv) return;

    // Sign in as an org member who can message this candidate thread.
    const member = s.members.find((m) => m.orgId === conv.orgId);
    expect(member).toBeTruthy();
    if (!member) return;
    signInAs(member.userId, conv.orgId);

    const before = conv.messages.filter((m) => m.clientId === "hire-client-1").length;
    const form = new FormData();
    form.set("conversationId", conv.id);
    form.set("body", "Hello again");
    form.set("clientId", "hire-client-1");
    const first = await sendChatMessage(form);
    const second = await sendChatMessage(form);
    expect(first.ok && second.ok).toBe(true);
    const after = (await getMessagingRepo().getHiringConversation(conv.id))?.messages.filter((m) => m.clientId === "hire-client-1") ?? [];
    expect(after.length).toBe(before + 1);
  });

  it("denies hiring send when session expired", async () => {
    jar.clear();
    const form = new FormData();
    form.set("conversationId", "chat_any");
    form.set("body", "hi");
    form.set("clientId", "hire-expired");
    const res = await sendChatMessage(form);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe(MESSAGING_DENIAL.sessionExpired);
      expect(classifyMessagingDenial(res.error)).toBe("sessionExpired");
    }
  });

  it("denies hiring send after employer membership is revoked", async () => {
    const s = state();
    const conv = (s.conversations ?? [])[0];
    expect(conv).toBeTruthy();
    if (!conv) return;
    const member = s.members.find((m) => m.orgId === conv.orgId);
    expect(member).toBeTruthy();
    if (!member) return;
    signInAs(member.userId, conv.orgId);

    // Soft-revoke: drop membership for this request (restored after assert).
    const kept = s.members.filter((m) => !(m.orgId === conv.orgId && m.userId === member.userId));
    const removed = s.members.filter((m) => m.orgId === conv.orgId && m.userId === member.userId);
    s.members = kept;

    const form = new FormData();
    form.set("conversationId", conv.id);
    form.set("body", "still chatting?");
    form.set("clientId", "hire-revoked");
    const res = await sendChatMessage(form);
    s.members = [...kept, ...removed];

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe(MESSAGING_DENIAL.revokedAccess);
      expect(classifyMessagingDenial(res.error)).toBe("revokedAccess");
    }
  });
});
