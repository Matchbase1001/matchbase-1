import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmFullyVerifyEmailCode, sendFullyVerifyEmailCode, submitFullyVerifyPack } from "@/server/actions/verification";
import { __resetVerificationEmailCodesForTests } from "@/server/auth/verification-code";
import { canPublishPublicly } from "@/lib/abn/legitimacy";
import { db } from "@/server/demo/store";
import type { Organisation } from "@/lib/domain/types";

const jar = vi.hoisted(() => new Map<string, string>());

vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string | { name: string }) => void jar.delete(typeof name === "string" ? name : name.name),
  }),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

vi.mock("@/server/auth/session", async () => {
  const actual = await vi.importActual<typeof import("@/server/auth/session")>("@/server/auth/session");
  return {
    ...actual,
    requireEmployer: async () => {
      const state = db();
      const org = state.organisations.find((o) => o.id === "org_test_fully_verify")!;
      const user = state.users.find((u) => u.id === "usr_test_fully_verify")!;
      const member = state.members.find((m) => m.orgId === org.id && m.userId === user.id)!;
      return {
        user,
        org,
        member,
        plan: state.plans[0]!,
        access: { assignedJobsOnly: false },
        can: () => true,
        hasFeature: () => true,
      };
    },
  };
});

function seedOrg(patch: Partial<Organisation> = {}) {
  const state = db();
  const now = new Date().toISOString();
  state.users = state.users.filter((u) => u.id !== "usr_test_fully_verify");
  state.members = state.members.filter((m) => m.orgId !== "org_test_fully_verify");
  state.organisations = state.organisations.filter((o) => o.id !== "org_test_fully_verify");
  state.users.push({ id: "usr_test_fully_verify", email: "owner@downunderkorea.com.au", name: "Riley Owner", createdAt: now, isDemo: false });
  const org: Organisation = {
    id: "org_test_fully_verify",
    name: "Down Under Kpop",
    slug: "down-under-kpop",
    industry: "Retail",
    headquarters: "Sydney",
    planId: "free",
    createdAt: now,
    isDemo: false,
    settings: {
      defaultCurrency: "AUD",
      timezone: "Australia/Sydney",
      clarificationAutopilot: false,
      clarificationResponseDays: 4,
      clarificationMaxReminders: 2,
      pipelineStages: [],
    },
    legalName: "DOWN UNDER KOREA PTY LTD",
    tradingName: "Down Under Kpop",
    workplaces: [{ id: "wp1", label: "12 Example St Sydney 2000" }],
    verification: {
      status: "abn_validated",
      source: "abr",
      checkedAt: now,
      checkedAbn: "17697291642",
      confirmedName: "DOWN UNDER KOREA PTY LTD",
      abr: { result: "active", legalName: "DOWN UNDER KOREA PTY LTD", businessNames: ["DOWN UNDER KPOP"] },
      authorityCheck: { status: "pending", method: "awaiting_authority_evidence", updatedAt: now },
    },
    ...patch,
  };
  state.organisations.push(org);
  state.members.push({
    id: "mem_test_fully_verify",
    orgId: org.id,
    userId: "usr_test_fully_verify",
    role: "owner",
    title: "Owner",
    assignedJobIds: [],
    joinedAt: now,
  });
  return org;
}

describe("Fully verify actions", () => {
  beforeEach(() => {
    jar.clear();
    __resetVerificationEmailCodesForTests();
    seedOrg();
  });

  afterEach(() => {
    const state = db();
    state.organisations = state.organisations.filter((o) => o.id !== "org_test_fully_verify");
    state.users = state.users.filter((u) => u.id !== "usr_test_fully_verify");
    state.members = state.members.filter((m) => m.orgId !== "org_test_fully_verify");
  });

  it("queues pending_review for document-only submit without domain email", async () => {
    const res = await submitFullyVerifyPack({
      method: "business_documents",
      evidence: [
        {
          docType: "asic_extract",
          fileName: "asic.pdf",
          declaredName: "DOWN UNDER KOREA PTY LTD",
          declaredAbn: "17697291642",
          declaredAddress: "12 Example St Sydney",
        },
      ],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data?.autoVerified).toBe(false);
    expect(res.data?.recommendation).toBe("approve");
    const org = db().organisations.find((o) => o.id === "org_test_fully_verify")!;
    expect(org.verification?.status).toBe("pending_review");
    expect(org.verification?.aiAssessment?.recommendation).toBe("approve");
    expect(org.verification?.submissions?.length).toBe(1);
    expect(canPublishPublicly(org)).toBe(false);
  });

  it("auto-verifies on dual-signal email + strong documents", async () => {
    const sent = await sendFullyVerifyEmailCode("ops@downunderkorea.com.au");
    expect(sent.ok).toBe(true);
    if (!sent.ok) return;
    const confirmed = await confirmFullyVerifyEmailCode("ops@downunderkorea.com.au", sent.data!.demoCode!);
    expect(confirmed.ok).toBe(true);

    const res = await submitFullyVerifyPack({
      method: "business_documents",
      evidence: [
        {
          docType: "bank_letter",
          fileName: "bank.pdf",
          declaredName: "DOWN UNDER KOREA PTY LTD",
          declaredAbn: "17 697 291 642",
          declaredAddress: "12 Example St Sydney 2000",
        },
      ],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data?.autoVerified).toBe(true);
    const org = db().organisations.find((o) => o.id === "org_test_fully_verify")!;
    expect(org.verification?.status).toBe("business_verified");
    expect(org.abn).toBe("17697291642");
    expect(canPublishPublicly(org)).toBe(true);
  });

  it("weak docs stay pending even with email verified", async () => {
    const sent = await sendFullyVerifyEmailCode("ops@downunderkorea.com.au");
    if (!sent.ok) throw new Error(sent.error);
    await confirmFullyVerifyEmailCode("ops@downunderkorea.com.au", sent.data!.demoCode!);

    const res = await submitFullyVerifyPack({
      method: "business_documents",
      evidence: [
        {
          docType: "ato_correspondence",
          fileName: "public.pdf",
          declaredName: "Totally Different Co",
          declaredAbn: "51000000761",
        },
      ],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data?.autoVerified).toBe(false);
    const org = db().organisations.find((o) => o.id === "org_test_fully_verify")!;
    expect(org.verification?.status).toBe("pending_review");
    expect(canPublishPublicly(org)).toBe(false);
  });
});
