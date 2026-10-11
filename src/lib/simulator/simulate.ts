import type { EssentialOutcome, Facts, MatchResult, Requirement } from "@/lib/domain/types";
import { evaluateApplication, type EvaluateOptions } from "@/lib/matching/evaluate";

export interface SimApplicant {
  applicationId: string;
  name: string;
  facts: Facts;
}

export interface PoolSnapshot {
  total: number;
  counts: Record<EssentialOutcome, number>;
  strongPreferred: number;
  clarificationNeeded: number;
  results: Map<string, MatchResult>;
}

export interface RequirementPressure {
  requirementId: string;
  label: string;
  /** Applicants for whom this is the only unmet essential requirement. */
  soleBlocker: number;
  notMet: number;
  unknown: number;
}

export interface SimulationDiff {
  before: Omit<PoolSnapshot, "results">;
  after: Omit<PoolSnapshot, "results">;
  newlyMeeting: { applicationId: string; name: string; reason: string }[];
  noLongerMeeting: { applicationId: string; name: string; reason: string }[];
  tradeoffs: string[];
  pressureBefore: RequirementPressure[];
  pressureAfter: RequirementPressure[];
}

export const STRONG_PREFERENCE_THRESHOLD = 70;

export function snapshotPool(jobId: string, version: number, requirements: Requirement[], applicants: SimApplicant[], opts: EvaluateOptions): PoolSnapshot {
  const counts: Record<EssentialOutcome, number> = { meets: 0, does_not_meet: 0, insufficient_info: 0, needs_review: 0 };
  const results = new Map<string, MatchResult>();
  let strongPreferred = 0;
  let clarificationNeeded = 0;
  for (const a of applicants) {
    const r = evaluateApplication({ applicationId: a.applicationId, jobId, requirementsVersion: version, requirements, facts: a.facts }, opts);
    results.set(a.applicationId, r);
    counts[r.essential]++;
    if (r.essential === "meets" && (r.preferenceScore ?? 100) >= STRONG_PREFERENCE_THRESHOLD) strongPreferred++;
    if (r.missing.length > 0 && r.essential !== "does_not_meet") clarificationNeeded++;
  }
  return { total: applicants.length, counts, strongPreferred, clarificationNeeded, results };
}

export function requirementPressure(requirements: Requirement[], results: Iterable<MatchResult>): RequirementPressure[] {
  const essentials = requirements.filter((r) => r.kind === "essential");
  const stats = new Map(essentials.map((r) => [r.id, { requirementId: r.id, label: r.label, soleBlocker: 0, notMet: 0, unknown: 0 }]));
  for (const res of results) {
    const failed = res.criteria.filter((c) => c.kind === "essential" && c.status === "not_met");
    for (const c of res.criteria) {
      const s = stats.get(c.requirementId);
      if (!s) continue;
      if (c.status === "not_met") s.notMet++;
      if (c.status === "unknown") s.unknown++;
    }
    if (failed.length === 1) {
      const s = stats.get(failed[0].requirementId);
      if (s) s.soleBlocker++;
    }
  }
  return [...stats.values()].sort((a, b) => b.soleBlocker - a.soleBlocker || b.notMet - a.notMet);
}

/**
 * Compares the current requirements with a hypothetical set. Pure: it never
 * mutates the job. Applying a scenario is a separate, permission-checked action.
 */
export function simulate(args: {
  jobId: string;
  version: number;
  baseRequirements: Requirement[];
  scenarioRequirements: Requirement[];
  applicants: SimApplicant[];
  opts: EvaluateOptions;
}): SimulationDiff {
  const before = snapshotPool(args.jobId, args.version, args.baseRequirements, args.applicants, args.opts);
  const after = snapshotPool(args.jobId, args.version + 1, args.scenarioRequirements, args.applicants, args.opts);

  const newlyMeeting: SimulationDiff["newlyMeeting"] = [];
  const noLongerMeeting: SimulationDiff["noLongerMeeting"] = [];
  for (const a of args.applicants) {
    const b = before.results.get(a.applicationId)!;
    const s = after.results.get(a.applicationId)!;
    if (b.essential !== "meets" && s.essential === "meets") {
      const unblocked = b.criteria.find((c) => c.kind === "essential" && c.status !== "met");
      newlyMeeting.push({
        applicationId: a.applicationId,
        name: a.name,
        reason: unblocked ? `Previously: ${unblocked.explanation}` : "Now meets all essentials",
      });
    } else if (b.essential === "meets" && s.essential !== "meets") {
      const blocker = s.criteria.find((c) => c.kind === "essential" && c.status !== "met");
      noLongerMeeting.push({
        applicationId: a.applicationId,
        name: a.name,
        reason: blocker ? blocker.explanation : "No longer meets essentials",
      });
    }
  }

  const tradeoffs = describeTradeoffs(args.baseRequirements, args.scenarioRequirements);
  const strip = (p: PoolSnapshot) => ({
    total: p.total,
    counts: p.counts,
    strongPreferred: p.strongPreferred,
    clarificationNeeded: p.clarificationNeeded,
  });
  return {
    before: strip(before),
    after: strip(after),
    newlyMeeting,
    noLongerMeeting,
    tradeoffs,
    pressureBefore: requirementPressure(args.baseRequirements, before.results.values()),
    pressureAfter: requirementPressure(args.scenarioRequirements, after.results.values()),
  };
}

export function describeTradeoffs(base: Requirement[], next: Requirement[]): string[] {
  const out: string[] = [];
  const byId = new Map(base.map((r) => [r.id, r]));
  for (const r of next) {
    const prev = byId.get(r.id);
    if (!prev) {
      out.push(`Adds ${r.kind} requirement “${r.label}”.`);
      continue;
    }
    if (prev.kind !== r.kind) {
      out.push(
        r.kind === "preferred"
          ? `“${r.label}” becomes preferred: candidates without it are no longer screened out, but may need more training or flexibility.`
          : `“${r.label}” becomes essential: candidates without it will not meet essential requirements.`,
      );
    }
    if (prev.weight !== r.weight && r.kind === "preferred" && prev.kind === "preferred") {
      out.push(`“${r.label}” weight ${prev.weight} → ${r.weight}.`);
    }
    const a = prev.spec;
    const b = r.spec;
    if (a.type === "salary_range" && b.type === "salary_range" && a.max !== b.max) {
      const pct = Math.round(((b.max - a.max) / a.max) * 100);
      out.push(pct > 0 ? `Raising the maximum pay by ${pct}% increases labour cost per hire.` : `Lowering the maximum pay by ${Math.abs(pct)}% may reduce applicant alignment.`);
    }
    if (a.type === "numeric" && b.type === "numeric" && a.min !== b.min && b.min !== undefined && a.min !== undefined) {
      out.push(
        b.min < a.min
          ? `Accepting ${b.min} instead of ${a.min} ${a.unit ?? ""} may increase onboarding and training effort.`
          : `Requiring ${b.min} ${a.unit ?? ""} narrows the pool to more experienced applicants.`,
      );
    }
    if (a.type === "location_radius" && b.type === "location_radius" && a.radiusKm !== b.radiusKm) {
      out.push(`Commute radius ${a.radiusKm} km → ${b.radiusKm} km; longer commutes can affect reliability of shift cover.`);
    }
    if (a.type === "weekly_availability" && b.type === "weekly_availability") {
      if (a.slots.length !== b.slots.length || a.minSlots !== b.minSlots) {
        out.push(`Availability requirement: ${a.minSlots} of ${a.slots.length} shifts → ${b.minSlots} of ${b.slots.length}. Fewer guaranteed shifts per hire may require more hires.`);
      }
    }
    if (a.type === "date" && b.type === "date" && a.latest !== b.latest) {
      out.push(`Start-date flexibility changed (${a.latest ?? "none"} → ${b.latest ?? "none"}).`);
    }
  }
  for (const r of base) {
    if (!next.some((n) => n.id === r.id)) out.push(`Removes “${r.label}”.`);
  }
  return out;
}
