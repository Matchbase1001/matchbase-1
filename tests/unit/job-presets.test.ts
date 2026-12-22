import { describe, expect, it } from "vitest";
import type { AnswerValue, Job } from "@/lib/domain/types";
import { answersToFacts, buildDefaultQuestions } from "@/lib/forms/questions";
import { emptyJobDetails } from "@/lib/jobs/details";
import { BTS_POPUP_EVENT, eventDayLabels, JOB_PRESETS, MERCH_KNOWLEDGE_OPTIONS } from "@/lib/jobs/presets";
import { jobDetailsSchema, validateRequirements } from "@/lib/jobs/schema";
import { evaluateApplication } from "@/lib/matching/evaluate";
import { screenApplicants } from "@/lib/matching/screen";

function presetJob(key: string): Job {
  const preset = JOB_PRESETS.find((p) => p.key === key)!;
  const d = preset.details(emptyJobDetails());
  return {
    id: `job_${key}`,
    orgId: "org_1",
    slug: key,
    title: d.title,
    requirements: preset.requirements(),
    requirementsVersion: 1,
    location: { lat: d.lat as number, lng: d.lng as number, label: d.locationLabel, country: "Australia" },
    questions: [],
  } as unknown as Job;
}

/** A small deterministic random generator, so the test is the same every run. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

describe("BTS pop-up presets", () => {
  it("covers 4 to 16 February 2027 day by day", () => {
    const days = eventDayLabels(BTS_POPUP_EVENT);
    expect(days).toHaveLength(13);
    expect(days[0]).toMatch(/4 Feb/);
    expect(days.at(-1)).toMatch(/16 Feb/);
  });

  for (const preset of JOB_PRESETS) {
    it(`${preset.label}: valid, fair and fully asked`, () => {
      const details = preset.details(emptyJobDetails());
      expect(jobDetailsSchema.safeParse(details).success).toBe(true);
      const checked = validateRequirements(preset.requirements());
      expect(checked.ok ? [] : checked.issues).toEqual([]);
      const job = presetJob(preset.key);
      const asked = new Set(buildDefaultQuestions(job).map((q) => q.attribute));
      for (const r of job.requirements) expect(asked.has(r.attribute)).toBe(true);
      const weights = job.requirements.filter((r) => r.kind === "preferred").reduce((n, r) => n + r.weight, 0);
      expect(weights).toBe(100);
    });
  }

  it("ranks 10,000 applicants so the top 160 retail hires are clearly separated", () => {
    const job = presetJob("bts-retail");
    const questions = buildDefaultQuestions(job);
    const byAttr = (a: string) => questions.find((q) => q.attribute === a)!.id;
    const days = eventDayLabels(BTS_POPUP_EVENT);
    const rand = rng(42);
    const people = Array.from({ length: 10_000 }, (_, i) => {
      const answers: Record<string, AnswerValue> = {
        [byAttr("work_rights")]: rand() > 0.08,
        [byAttr("custom:event_days")]: rand() > 0.35 ? days : days.filter(() => rand() > 0.3),
        [byAttr("custom:venue_travel")]: rand() > 0.1,
        [byAttr("custom:work_months")]: Math.floor(rand() ** 2 * 60),
        [byAttr("custom:retail_months")]: Math.floor(rand() ** 1.5 * 30),
        [byAttr("custom:events_worked")]: Math.floor(rand() ** 2 * 12),
        [byAttr("custom:merch_knowledge")]: MERCH_KNOWLEDGE_OPTIONS.filter(() => rand() > 0.45),
      };
      const facts = answersToFacts(job, questions, answers, new Date("2027-01-10T00:00:00Z"));
      const match = evaluateApplication({ applicationId: `a${i}`, jobId: job.id, requirementsVersion: 1, requirements: job.requirements, facts });
      return { id: `a${i}`, answers, match, appliedAt: new Date(Date.UTC(2027, 0, 1) + i * 60_000).toISOString() };
    });
    const matches = new Map(people.map((p) => [p.id, p.match]));
    const funnel = screenApplicants({
      requirements: job.requirements,
      applicants: people.map((p) => ({ id: p.id, email: `${p.id}@x.test`, appliedAt: p.appliedAt, updatedAt: p.appliedAt, stage: "applied" as const })),
      match: (id) => matches.get(id),
    });
    const top = funnel.ranked.slice(0, 160);
    const cutScore = top.at(-1)!.score!;
    const tiedAtCut = funnel.ranked.filter((r) => r.score === cutScore).length;
    const byId = new Map(people.map((p) => [p.id, p]));
    const avg = (rows: typeof top, a: string) => rows.reduce((n, r) => n + Number(byId.get(r.applicationId)!.answers[byAttr(a)]), 0) / rows.length;
    const rest = funnel.ranked.slice(160);
    console.log(
      `[rank] eligible ${funnel.readyPool} of 10000 · score at #160 ${cutScore} (${tiedAtCut} share it) · retail months top ${avg(top, "custom:retail_months").toFixed(1)} vs rest ${avg(rest, "custom:retail_months").toFixed(1)} · events top ${avg(top, "custom:events_worked").toFixed(1)} vs rest ${avg(rest, "custom:events_worked").toFixed(1)}`,
    );
    // Everyone ranked has passed every essential.
    for (const r of funnel.ranked.slice(0, 500)) {
      const p = byId.get(r.applicationId)!;
      expect(p.answers[byAttr("work_rights")]).toBe(true);
      expect((p.answers[byAttr("custom:event_days")] as string[]).length).toBe(13);
      expect(Number(p.answers[byAttr("custom:work_months")])).toBeGreaterThanOrEqual(1);
    }
    expect(avg(top, "custom:retail_months")).toBeGreaterThan(avg(rest, "custom:retail_months"));
    // Ties at the cut-off are broken by who applied first.
    const atCut = funnel.ranked.filter((r) => r.score === cutScore);
    const applied = atCut.map((r) => byId.get(r.applicationId)!.appliedAt);
    expect([...applied].sort()).toEqual(applied);
  });
});

describe("who sees the BTS presets", async () => {
  const { presetKeysForOrg } = await import("@/lib/jobs/presets");
  it("only Down Under Korea on the live site, everyone in the demo", () => {
    expect(presetKeysForOrg("org_530c3f6faf7c4c8f", false)).toHaveLength(4);
    expect(presetKeysForOrg("org_someone_else", false)).toEqual([]);
    expect(presetKeysForOrg("org_someone_else", true)).toHaveLength(4);
  });
});
