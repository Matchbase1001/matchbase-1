/**
 * Job actions on the live site (APP_DATA_MODE=supabase).
 *
 * The demo store throws "forbidden" whenever it is touched in Supabase mode, so
 * these tests prove the employer job journey goes through the hiring repository
 * only: create a draft, publish it, edit details and requirements, change the
 * application form, hide it from search, close it and delete it.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "@/lib/domain/types";
import { emptyJobDetails } from "@/lib/jobs/details";
import type { EmployerContext } from "@/server/auth/session";

const jar = vi.hoisted(() => new Map<string, string>());
const live = vi.hoisted(() => ({ ctx: null as unknown as EmployerContext, jobs: new Map<string, Job>(), calls: [] as string[], audits: [] as string[] }));

vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/server/services/audit", () => ({
  audit: () => {
    throw new Error("demo audit() must not run in Supabase mode");
  },
  notify: () => {},
}));
vi.mock("@/server/services/notifications", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/services/notifications")>()),
  recordAuditEvent: async (entry: { action: string }) => void live.audits.push(entry.action),
}));

vi.mock("@/server/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/db")>();
  const repo = {
    async getJob(orgId: string, jobId: string) {
      const j = live.jobs.get(jobId);
      return j && j.orgId === orgId ? structuredClone(j) : null;
    },
    async listJobs(orgId: string, opts?: { status?: string }) {
      return [...live.jobs.values()].filter((j) => j.orgId === orgId && (!opts?.status || j.status === opts.status)).map((j) => structuredClone(j));
    },
    async listApplications() {
      return [];
    },
    async upsertJob(job: Job) {
      live.calls.push(`upsert:${job.status}`);
      const prev = live.jobs.get(job.id);
      const saved = {
        ...structuredClone(job),
        requirementsVersion: prev && JSON.stringify(prev.requirements) !== JSON.stringify(job.requirements) ? prev.requirementsVersion + 1 : job.requirementsVersion,
      };
      live.jobs.set(job.id, saved);
      return structuredClone(saved);
    },
    async deleteJob(orgId: string, jobId: string) {
      live.calls.push("delete");
      const j = live.jobs.get(jobId);
      if (!j || j.orgId !== orgId) return false;
      live.jobs.delete(jobId);
      return true;
    },
  };
  return { ...actual, getHiringRepo: () => repo };
});

vi.mock("@/server/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth/session")>();
  return { ...actual, requireEmployer: async () => live.ctx };
});

import { createJob, deleteJob, setJobStatus, setMarketplaceVisibility, updateJobDetails, updateQuestions, updateRequirements } from "@/server/actions/jobs";
import { getEmployerContext, startSession } from "@/server/auth/session";
import { runWithDataMode } from "@/server/db/mode";
import { DEMO_IDS } from "@/server/demo/seed";
import { db } from "@/server/demo/store";

const asLive = <T>(fn: () => Promise<T>) => runWithDataMode("supabase", fn);

function details(title: string) {
  return {
    ...emptyJobDetails(),
    title,
    description: "Serve customers, keep the floor tidy and run the register during busy weekend trade.",
    city: "Sydney",
    locationLabel: "Sydney NSW 2000",
    country: "Australia",
    lat: -33.87,
    lng: 151.21,
    employmentTypes: ["casual"],
    arrangement: "onsite",
  } as Parameters<typeof createJob>[0];
}

beforeAll(async () => {
  await startSession("usr_maya", DEMO_IDS.northwind);
  const ctx = await getEmployerContext();
  if (!ctx) throw new Error("no demo employer context");
  live.ctx = ctx;
});

beforeEach(() => {
  live.jobs.clear();
  live.calls.length = 0;
  live.audits.length = 0;
});

describe("employer job actions in Supabase mode", () => {
  it("creates a draft, publishes it and never touches the demo store", async () => {
    const draft = await asLive(() => createJob(details("Weekend Store Assistant"), [], false));
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    const saved = live.jobs.get(draft.data!.jobId)!;
    expect(saved.status).toBe("draft");
    expect(saved.orgId).toBe(live.ctx.org.id);
    expect(saved.questions.length).toBeGreaterThan(0);

    const published = await asLive(() => createJob(details("Weekend Store Assistant"), [], true, draft.data!.jobId));
    expect(published.ok).toBe(true);
    expect(live.jobs.get(draft.data!.jobId)!.status).toBe("open");
    expect(live.calls).toEqual(["upsert:draft", "upsert:open"]);
    expect(live.audits).toEqual(["job.created", "job.published"]);
  });

  it("edits details, requirements and the form, then closes and deletes the job", async () => {
    const created = await asLive(() => createJob(details("Barista"), [], true));
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const id = created.data!.jobId;

    expect((await asLive(() => updateJobDetails(id, details("Head Barista")))).ok).toBe(true);
    expect(live.jobs.get(id)!.title).toBe("Head Barista");
    const versionBefore = live.jobs.get(id)!.requirementsVersion;

    const seeded = db().jobs.find((j) => j.requirements.length >= 2)!.requirements;
    const req = await asLive(() => updateRequirements(id, seeded));
    expect(req.ok).toBe(true);
    expect(live.jobs.get(id)!.requirementsVersion).toBeGreaterThan(versionBefore);

    const form = live.jobs.get(id)!.questions;
    expect((await asLive(() => updateQuestions(id, form))).ok).toBe(true);
    expect((await asLive(() => setMarketplaceVisibility(id, false))).ok).toBe(true);
    expect(live.jobs.get(id)!.marketplaceVisible).toBe(false);
    expect((await asLive(() => setJobStatus(id, "closed"))).ok).toBe(true);
    expect(live.jobs.get(id)!.status).toBe("closed");

    expect((await asLive(() => deleteJob(id))).ok).toBe(true);
    expect(live.jobs.has(id)).toBe(false);
  });

  it("returns not found for another organisation's job", async () => {
    live.jobs.set("job_other", { ...structuredClone([...live.jobs.values()][0] ?? ({} as Job)), id: "job_other", orgId: "org_someone_else", title: "Theirs", status: "open" } as Job);
    const res = await asLive(() => setJobStatus("job_other", "closed")).catch((e: Error) => ({ ok: false, error: e.message }));
    expect(res.ok).toBe(false);
    expect(live.jobs.get("job_other")!.status).toBe("open");
  });
});
