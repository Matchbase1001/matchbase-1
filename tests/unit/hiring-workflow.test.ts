import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Application, Candidate, CriterionResult } from "@/lib/domain/types";
import { emptyJobDetails } from "@/lib/jobs/details";
import { UNTITLED_DRAFT } from "@/lib/jobs/schema";
import { matchHighlights } from "@/lib/matching/highlights";
import { toggleMarkedForReview } from "@/server/actions/applications";
import { createJob, setJobStatus } from "@/server/actions/jobs";
import { getEmployerContext, startSession } from "@/server/auth/session";
import { DEMO_IDS } from "@/server/demo/seed";
import { db } from "@/server/demo/store";
import { parseApplicationFilters, PIPELINE_STAGES, queryApplications } from "@/server/queries/applications";
import { resumeFor } from "@/server/queries/resume";

const jar = vi.hoisted(() => new Map<string, string>());

vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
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

beforeAll(async () => {
  await startSession("usr_maya", DEMO_IDS.northwind);
});

// ---------------------------------------------------------------------------
// Shortlist highlights
// ---------------------------------------------------------------------------

const crit = (label: string, kind: "essential" | "preferred", status: CriterionResult["status"], weight = 1, score = status === "met" ? 1 : 0): CriterionResult => ({
  requirementId: label,
  label,
  kind,
  weight,
  status,
  score,
  explanation: `A long explanation about ${label} that we don't want in the shortlist.`,
  missing: [],
});

describe("shortlist highlights", () => {
  it("names the strongest preferred criteria and the main gap, never the long explanations", () => {
    const h = matchHighlights({
      criteria: [
        crit("Work rights", "essential", "met"),
        crit("Retail experience", "preferred", "met", 3),
        crit("Weekend availability", "preferred", "met", 5),
        crit("Barista skills", "preferred", "partial", 2, 0.8),
        crit("Forklift licence", "preferred", "not_met", 1),
        crit("Lives nearby", "preferred", "unknown", 4),
        crit("First aid", "preferred", "met", 1),
      ],
    });
    expect(h).toEqual({ strengths: ["Weekend availability", "Retail experience", "Barista skills"], gap: "Lives nearby", moreGaps: 1 });
  });

  it("is empty when the job has no preferred criteria", () => {
    expect(matchHighlights({ criteria: [crit("Work rights", "essential", "met")] })).toEqual({ strengths: [], gap: undefined, moreGaps: 0 });
  });
});

// ---------------------------------------------------------------------------
// Resume
// ---------------------------------------------------------------------------

describe("which resume an employer sees", () => {
  const doc = (storageKey: string, uploadedAt: string) => ({ id: storageKey, kind: "resume" as const, fileName: "cv.pdf", mimeType: "application/pdf", sizeBytes: 1000, uploadedAt, storageKey });
  const app = (documents: ReturnType<typeof doc>[]) => ({ orgId: "org_a", documents }) as unknown as Application;
  const cand = (resume?: ReturnType<typeof doc>, applicantOnly = false) => ({ id: "cand_1", resume, applicantOnly }) as unknown as Candidate;

  it("shows the newer of the application copy and the profile resume", () => {
    expect(resumeFor(app([doc("org_a/old.pdf", "2026-10-01")]), cand(doc("cand_1/new.pdf", "2026-10-10")))).toMatchObject({ source: "profile", stored: true });
    expect(resumeFor(app([doc("org_a/new.pdf", "2026-10-12")]), cand(doc("cand_1/old.pdf", "2026-10-10")))).toMatchObject({ source: "application", stored: true });
  });

  it("flags seeded demo records that have no file, and ignores files outside the expected storage area", () => {
    expect(resumeFor(app([doc("demo/resumes/x.pdf", "2026-10-01")]), cand())).toMatchObject({ stored: false });
    expect(resumeFor(app([doc("org_b/stolen.pdf", "2026-10-01")]), cand(doc("cand_2/other.pdf", "2026-10-02")))).toBeNull();
    expect(resumeFor(app([]), cand(doc("cand_1/cv.pdf", "2026-10-02"), true))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

describe("saving a job as a draft", () => {
  it("keeps a half-finished job as a private draft, blocks publishing it, then finishes the same draft", async () => {
    const before = db().jobs.length;
    const saved = await createJob({ ...emptyJobDetails(), title: "", description: "" }, [], false);
    if (!saved.ok || !saved.data) throw new Error("Draft was not saved");
    const id = saved.data.jobId;
    const draft = db().jobs.find((j) => j.id === id)!;
    expect(draft).toMatchObject({ title: UNTITLED_DRAFT, status: "draft", marketplaceVisible: false });

    const early = await setJobStatus(id, "open");
    expect(early).toMatchObject({ ok: false, error: expect.stringMatching(/Finish the job before publishing/) });

    const notYet = await createJob({ ...emptyJobDetails(), title: "Barista", description: "short" }, [], true, id);
    expect(notYet.ok).toBe(false);

    const done = await createJob(
      { ...emptyJobDetails(), title: "Weekend Barista", description: "Make great coffee for our weekend market customers.", locationLabel: "Surry Hills 2010" },
      [],
      true,
      id,
    );
    expect(done).toMatchObject({ ok: true, data: { jobId: id } });
    expect(db().jobs.find((j) => j.id === id)).toMatchObject({ title: "Weekend Barista", status: "open", slug: `weekend-barista-${id.slice(-6)}` });
    expect(db().jobs.length).toBe(before + 1);
  });
});

// ---------------------------------------------------------------------------
// Applications list
// ---------------------------------------------------------------------------

describe("applications list", () => {
  it("pins people marked for review to the top, whatever the sort", async () => {
    const ctx = (await getEmployerContext())!;
    const filters = parseApplicationFilters({}, DEMO_IDS.flagshipJob);
    const last = queryApplications(ctx, filters).allRows.at(-1)!;
    expect(last.markedForReview).toBe(false);
    expect((await toggleMarkedForReview(last.id)).ok).toBe(true);
    for (const sort of ["score", "recent", "name", "missing"]) {
      const rows = queryApplications(ctx, parseApplicationFilters({ sort }, DEMO_IDS.flagshipJob)).allRows;
      const marked = rows.filter((r) => r.markedForReview).length;
      expect(rows.slice(0, marked).every((r) => r.markedForReview)).toBe(true);
      expect(rows.slice(0, marked).map((r) => r.id)).toContain(last.id);
    }
    await toggleMarkedForReview(last.id);
  });

  it("counts every hiring stage, and each stage tab shows exactly its people", async () => {
    const ctx = (await getEmployerContext())!;
    const all = queryApplications(ctx, parseApplicationFilters({}, DEMO_IDS.flagshipJob));
    expect(Object.keys(all.facets.stage)).toEqual([...PIPELINE_STAGES]);
    expect(Object.values(all.facets.stage).reduce((a, b) => a + b, 0)).toBe(all.total);
    for (const stage of PIPELINE_STAGES) {
      const one = queryApplications(ctx, parseApplicationFilters({ stage }, DEMO_IDS.flagshipJob));
      expect(one.total).toBe(all.facets.stage[stage]);
      expect(one.allRows.every((r) => r.stage === stage)).toBe(true);
    }
  });
});
