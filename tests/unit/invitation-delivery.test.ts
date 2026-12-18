import { beforeEach, describe, expect, it, vi } from "vitest";
import { resendEmploymentInvitation, sendEmploymentInvitation } from "@/server/actions/employment-invitations";
import { INVITATION_RESEND_MIN_INTERVAL_MS } from "@/lib/workforce/invitation-delivery";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import { integrations } from "@/config/env";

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

beforeEach(() => {
  jar.clear();
  const s = state();
  s.employmentInvitations = [];
  // The seed now employs Sam at Northwind; these tests need him as an outside candidate.
  s.employees = (s.employees ?? []).filter((e) => !(e.candidateId === "cand_sam" && (e.sourceInvitationId || e.orgId === "org_northwind")));
});

describe("employment invitation delivery honesty", () => {
  it("sets not_configured and returns a copyable link when email is off — never emailed:true", async () => {
    expect(integrations.email).toBe(false);
    asMaya();
    const res = await sendEmploymentInvitation({
      candidateId: "cand_sam",
      roleTitle: "Retail Team Member",
      message: "Join us",
      expiresInDays: 14,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data!.emailed).toBe(false);
    expect(res.data!.deliveryStatus).toBe("not_configured");
    expect(res.data!.inviteLink).toMatch(/\/candidate\/invitations/);
    const inv = state().employmentInvitations!.find((i) => i.id === res.data!.invitationId)!;
    expect(inv.deliveryStatus).toBe("not_configured");
    expect(inv.lastDeliveryAttemptAt).toBeTruthy();
  });

  it("rate-limits resend within 60 seconds", async () => {
    asMaya();
    const sent = await sendEmploymentInvitation({
      candidateId: "cand_sam",
      roleTitle: "Retail Team Member",
      message: "",
      expiresInDays: 14,
    });
    expect(sent.ok).toBe(true);
    if (!sent.ok) return;
    const again = await resendEmploymentInvitation(sent.data!.invitationId);
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.error).toMatch(/Wait \d+s/);
    expect(INVITATION_RESEND_MIN_INTERVAL_MS).toBe(60_000);
  });

  it("allows resend after the interval and stays honest about email", async () => {
    asMaya();
    const sent = await sendEmploymentInvitation({
      candidateId: "cand_sam",
      roleTitle: "Retail Team Member",
      message: "",
      expiresInDays: 14,
    });
    expect(sent.ok).toBe(true);
    if (!sent.ok) return;
    const inv = state().employmentInvitations!.find((i) => i.id === sent.data!.invitationId)!;
    inv.lastDeliveryAttemptAt = new Date(Date.now() - INVITATION_RESEND_MIN_INTERVAL_MS - 1000).toISOString();
    const resent = await resendEmploymentInvitation(inv.id);
    expect(resent.ok).toBe(true);
    if (!resent.ok) return;
    expect(resent.data!.emailed).toBe(false);
    expect(resent.data!.deliveryStatus).toBe("not_configured");
    expect(resent.data!.inviteLink).toBeTruthy();
  });
});
