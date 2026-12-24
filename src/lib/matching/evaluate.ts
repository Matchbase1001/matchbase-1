import type { AttributeKey, AvailabilitySlot, CriterionResult, CriterionStatus, EssentialOutcome, Fact, Facts, MatchResult, MissingInfo, Requirement, RequirementSpec } from "@/lib/domain/types";
import { matchedSkill } from "@/lib/domain/skill-match";
import { DAY_LABELS, coversSlot, formatMinutes, formatSlot } from "@/lib/domain/time";
import { convertPeriod, distanceKm, formatMoney, toAnnual } from "./units";

/**
 * Deterministic, explainable two-stage matching.
 *
 * Stage 1 checks essential requirements. Unknown information is never treated
 * as failure: it yields "insufficient_info" plus a targeted clarification.
 * Stage 2 scores only the preferred criteria the employer selected, weighted
 * by their configured weights. No hidden signals, no protected characteristics.
 */

export interface EvaluateOptions {
  now?: Date;
  /** Job country, used to phrase work-authorisation questions. */
  jobCountry?: string;
  hoursPerWeek?: number;
}

type Partial_ = Omit<CriterionResult, "requirementId" | "label" | "kind" | "weight">;

/** Requirement-level confirmation recorded from a clarification answer. */
export function confirmationKey(requirementId: string): AttributeKey {
  return `custom:req-${requirementId}`;
}

export function evaluateRequirement(req: Requirement, facts: Facts, opts: EvaluateOptions = {}): CriterionResult {
  const base = { requirementId: req.id, label: req.label, kind: req.kind, weight: req.weight };
  const confirmation = facts[confirmationKey(req.id)];

  // An explicit yes/no confirmation from the candidate settles non-availability criteria.
  if (confirmation?.value.kind === "boolean" && req.spec.type !== "weekly_availability" && req.spec.type !== "time_range") {
    const yes = confirmation.value.value;
    if (req.spec.type === "document" && yes) {
      return {
        ...base,
        status: "needs_review",
        score: 0.5,
        explanation: `Candidate says they can provide ${req.spec.documentType}; not yet uploaded.`,
        evidence: { source: confirmation.source, detail: "Clarification answer" },
        missing: [],
      };
    }
    return {
      ...base,
      status: yes ? "met" : "not_met",
      score: yes ? 1 : 0,
      explanation: yes ? `Candidate confirmed: ${req.label.toLowerCase()}.` : `Candidate indicated they do not meet: ${req.label.toLowerCase()}.`,
      evidence: { source: confirmation.source, detail: "Clarification answer (self-reported)" },
      missing: [],
    };
  }

  const fact = facts[req.attribute];
  const partial = evaluateSpec(req, req.spec, fact, opts);
  return { ...base, ...partial };
}

function unknown(req: Requirement, reason: string, missing: MissingInfo[]): Partial_ {
  return { status: "unknown", score: 0, explanation: reason, missing };
}

function evidenceOf(fact: Fact, detail: string) {
  return { source: fact.source, detail: fact.evidence ? `${detail} — “${fact.evidence}”` : detail };
}

function genericQuestion(req: Requirement): string {
  const label = req.label.trim();
  if (label.endsWith("?")) return label;
  return `Can you confirm the following: ${label}?`;
}

function evaluateSpec(req: Requirement, spec: RequirementSpec, fact: Fact | undefined, opts: EvaluateOptions): Partial_ {
  const now = opts.now ?? new Date();

  switch (spec.type) {
    case "yes_no": {
      if (!fact || fact.value.kind !== "boolean") {
        const question =
          req.attribute === "work_rights"
            ? `Do you currently have the right to work in ${opts.jobCountry ?? "this country"} for this role?`
            : req.attribute === "drivers_licence"
              ? "Do you hold a current driver's licence?"
              : genericQuestion(req);
        return unknown(req, `${req.label}: not provided.`, [
          {
            requirementId: req.id,
            attribute: req.attribute,
            question,
            reason: req.rationale ?? `Needed to confirm “${req.label}”.`,
            answerType: "yes_no",
          },
        ]);
      }
      const ok = fact.value.value === spec.expected;
      return {
        status: ok ? "met" : "not_met",
        score: ok ? 1 : 0,
        explanation: ok ? `${req.label}: confirmed.` : `${req.label}: not met.`,
        evidence: evidenceOf(fact, "Candidate answer"),
        missing: [],
      };
    }

    case "single_choice": {
      if (!fact || fact.value.kind !== "text") {
        return unknown(req, `${req.label}: not provided.`, [
          {
            requirementId: req.id,
            attribute: req.attribute,
            question: genericQuestion(req),
            reason: req.rationale ?? `Needed to evaluate “${req.label}”.`,
            answerType: "choice",
            options: spec.options,
          },
        ]);
      }
      const ok = spec.accepted.map(norm).includes(norm(fact.value.value));
      return {
        status: ok ? "met" : "not_met",
        score: ok ? 1 : 0,
        explanation: ok ? `${req.label}: “${fact.value.value}” is accepted.` : `${req.label}: “${fact.value.value}” is not an accepted answer.`,
        evidence: evidenceOf(fact, "Candidate answer"),
        missing: [],
      };
    }

    case "multi_choice": {
      if (!fact || fact.value.kind !== "choices") {
        return unknown(req, `${req.label}: not provided.`, [
          {
            requirementId: req.id,
            attribute: req.attribute,
            question: req.attribute === "languages" ? "Which languages do you speak, and how well (basic, conversational, fluent or native)?" : `Which of the following do you have experience with: ${spec.accepted.join(", ")}?`,
            reason: req.rationale ?? `Needed to evaluate “${req.label}”.`,
            answerType: "text",
          },
        ]);
      }
      const choices = fact.value.value;
      const relate = req.attribute === "skills";
      const verifiedNames = fact.verifiedValues ?? [];
      const hit = (accepted: string) => {
        if (relate) return matchedSkill(accepted, choices);
        return choices.some((skill) => norm(skill) === norm(accepted)) ? { skill: accepted, related: false } : null;
      };
      const verifiedHits: string[] = [];
      const matched = spec.accepted.flatMap((accepted) => {
        const found = hit(accepted);
        if (!found) return [];
        if (relate && verifiedNames.some((name) => matchedSkill(name, [found.skill, accepted]))) verifiedHits.push(found.related ? found.skill : accepted);
        return [found.related ? `${found.skill} (matches ${accepted})` : accepted];
      });
      const needed = Math.max(1, spec.minMatches);
      const score = Math.min(1, matched.length / needed);
      const status: CriterionStatus = matched.length >= needed ? "met" : matched.length > 0 ? "partial" : "not_met";
      const missingList = spec.accepted.filter((accepted) => !hit(accepted));
      const verified = req.kind === "preferred" && status === "met" && verifiedHits.length > 0;
      return {
        status: req.kind === "essential" && status === "partial" ? "not_met" : status,
        score,
        ...(verified ? { verified: true } : {}),
        explanation:
          matched.length > 0
            ? `${req.label}: has ${matched.join(", ")}${missingList.length ? `; not listed: ${missingList.slice(0, 3).join(", ")}` : ""}${verified ? `. Verified: ${verifiedHits.join(", ")}` : ""}.`
            : `${req.label}: none of ${spec.accepted.slice(0, 4).join(", ")} listed.`,
        evidence: evidenceOf(fact, "Listed skills"),
        compromise: status !== "met" && req.kind === "preferred" ? `${matched.length} of ${needed} preferred ${req.label.toLowerCase()}` : undefined,
        missing: [],
      };
    }

    case "numeric": {
      if (!fact || fact.value.kind !== "number") {
        const unit = spec.unit ? ` (${spec.unit})` : "";
        return unknown(req, `${req.label}: not provided.`, [
          {
            requirementId: req.id,
            attribute: req.attribute,
            question: req.attribute === "years_experience" ? "How many years of relevant experience do you have for this role?" : `What is your ${req.label.toLowerCase()}${unit}?`,
            reason: req.rationale ?? `Needed to evaluate “${req.label}”.`,
            answerType: "number",
          },
        ]);
      }
      const v = fact.value.value;
      const unit = spec.unit ? ` ${spec.unit}` : "";
      const belowMin = spec.min !== undefined && v < spec.min;
      const aboveMax = spec.max !== undefined && v > spec.max;
      if (!belowMin && !aboveMax) {
        return {
          status: "met",
          score: 1,
          explanation: `${req.label}: ${v}${unit}${spec.min !== undefined ? ` (minimum ${spec.min})` : ""}.`,
          evidence: evidenceOf(fact, "Candidate information"),
          missing: [],
        };
      }
      const score = belowMin && spec.min ? Math.max(0, v / spec.min) : 0;
      return {
        status: req.kind === "preferred" && score >= 0.5 ? "partial" : "not_met",
        score: Math.round(score * 100) / 100,
        explanation: belowMin
          ? `${req.label}: ${v}${unit}, below the ${spec.min}${unit} ${req.kind === "essential" ? "required" : "preferred"}${req.attribute === "years_experience" && spec.min && v / spec.min >= 0.75 ? ". Close to the experience this role is looking for" : ""}.`
          : `${req.label}: ${v}${unit}, above the ${spec.max}${unit} limit.`,
        evidence: evidenceOf(fact, "Candidate information"),
        compromise: belowMin ? `${v}${unit} vs ${spec.min}${unit} preferred` : undefined,
        missing: [],
      };
    }

    case "date": {
      if (!fact || fact.value.kind !== "date") {
        return unknown(req, `${req.label}: not provided.`, [
          {
            requirementId: req.id,
            attribute: req.attribute,
            question:
              req.attribute === "start_date"
                ? spec.latest
                  ? `Would you be able to start on or before ${formatDate(spec.latest)}?`
                  : "What is the earliest date you could start?"
                : genericQuestion(req),
            reason: req.rationale ?? `Needed to evaluate “${req.label}”.`,
            answerType: spec.latest ? "yes_no" : "date",
          },
        ]);
      }
      const d = fact.value.value.slice(0, 10);
      const tooLate = spec.latest !== undefined && d > spec.latest;
      const tooEarly = spec.earliest !== undefined && d < spec.earliest;
      if (!tooLate && !tooEarly) {
        return {
          status: "met",
          score: 1,
          explanation: `${req.label}: ${formatDate(d)} fits the timeline.`,
          evidence: evidenceOf(fact, "Candidate information"),
          missing: [],
        };
      }
      const daysLate = tooLate ? daysBetween(spec.latest!, d) : 0;
      const score = tooLate ? Math.max(0, 1 - daysLate / 28) : 0;
      return {
        status: req.kind === "preferred" && score > 0 ? "partial" : "not_met",
        score: Math.round(score * 100) / 100,
        explanation: tooLate
          ? `${req.label}: available from ${formatDate(d)}, ${daysLate} days after ${formatDate(spec.latest!)}.`
          : `${req.label}: ${formatDate(d)} is before ${formatDate(spec.earliest!)}.`,
        evidence: evidenceOf(fact, "Candidate information"),
        compromise: tooLate ? `Start date ${daysLate} days later than preferred` : undefined,
        missing: [],
      };
    }

    case "time_range":
    case "weekly_availability": {
      const slots = spec.type === "time_range" ? [spec.slot] : spec.slots;
      const minSlots = spec.type === "time_range" ? 1 : Math.min(spec.minSlots, slots.length);
      const av = fact?.value.kind === "availability" ? fact.value.value : undefined;
      const results = slots.map((slot) => ({ slot, cov: coversSlot(av, slot) }));
      const available = results.filter((r) => r.cov.status === "available");
      const unknownSlots = results.filter((r) => r.cov.status === "unknown");
      const unavailable = results.filter((r) => r.cov.status === "unavailable");
      const missing = unknownSlots.map(({ slot, cov }) => availabilityQuestion(req, slot, cov.status === "unknown" ? cov.openEndedFrom : undefined));
      const total = slots.length;
      const evidence = fact ? evidenceOf(fact, "Stated availability") : undefined;

      if (req.kind === "essential") {
        if (available.length >= minSlots) {
          return {
            status: "met",
            score: 1,
            explanation: total === 1 ? `Available ${formatSlot(slots[0])}.` : `Available for ${available.length} of ${total} required shifts.`,
            evidence,
            missing: [],
          };
        }
        if (available.length + unknownSlots.length >= minSlots) {
          return {
            status: "unknown",
            score: 0,
            explanation: `${unknownSlots.map((u) => (u.cov.status === "unknown" ? u.cov.reason : "")).join("; ")}.`,
            evidence,
            missing,
          };
        }
        return {
          status: "not_met",
          score: 0,
          explanation:
            unavailable.length === 1 && total === 1
              ? `${unavailable[0].cov.status === "unavailable" ? unavailable[0].cov.reason : ""}.`
              : `Available for ${available.length} of ${total} required shifts (needs ${minSlots}).`,
          evidence,
          missing: [],
        };
      }

      const score = total === 0 ? 1 : available.length / Math.max(1, minSlots || total);
      const capped = Math.min(1, score);
      const unknownNote = unknownSlots.length
        ? ` ${unknownSlots.length === 1 ? describeSlotDay(unknownSlots[0].slot) : `${unknownSlots.length} shifts`} require${unknownSlots.length === 1 ? "s" : ""} confirmation.`
        : "";
      return {
        status: available.length >= (minSlots || total) ? "met" : available.length === 0 && unknownSlots.length === total ? "unknown" : available.length > 0 ? "partial" : "not_met",
        score: Math.round(capped * 100) / 100,
        explanation: `Available for ${available.length} of ${total} preferred shift${total === 1 ? "" : "s"}.${unknownNote}`,
        evidence,
        compromise: available.length < total ? `Covers ${available.length} of ${total} preferred shifts` : undefined,
        missing,
      };
    }

    case "location_radius": {
      if (!fact || fact.value.kind !== "location") {
        return unknown(req, `${req.label}: location not provided.`, [
          {
            requirementId: req.id,
            attribute: req.attribute,
            question: `Are you able to travel to ${spec.center.label} for this role?`,
            reason: req.rationale ?? "The role is based at a specific location.",
            answerType: "yes_no",
          },
        ]);
      }
      const km = Math.round(distanceKm(fact.value.value, spec.center));
      if (km <= spec.radiusKm) {
        return {
          status: "met",
          score: 1,
          explanation: `Based ${km} km from ${spec.center.label} (within ${spec.radiusKm} km).`,
          evidence: evidenceOf(fact, `Location: ${fact.value.value.label}`),
          missing: [],
        };
      }
      const score = Math.max(0, 1 - (km - spec.radiusKm) / spec.radiusKm);
      return {
        status: req.kind === "preferred" && score > 0 ? "partial" : "not_met",
        score: Math.round(score * 100) / 100,
        explanation: `Based ${km} km from ${spec.center.label} (preferred within ${spec.radiusKm} km).`,
        evidence: evidenceOf(fact, `Location: ${fact.value.value.label}`),
        compromise: `Commute ${km} km vs ${spec.radiusKm} km preferred`,
        missing: [],
      };
    }

    case "text": {
      if (!fact || fact.value.kind !== "text" || fact.value.value.trim() === "") {
        return unknown(req, `${req.label}: no answer provided.`, [
          {
            requirementId: req.id,
            attribute: req.attribute,
            question: genericQuestion(req),
            reason: req.rationale ?? `Needed to evaluate “${req.label}”.`,
            answerType: "text",
          },
        ]);
      }
      const text = norm(fact.value.value);
      const hits = spec.keywords.filter((k) => text.includes(norm(k)));
      const score = spec.keywords.length ? hits.length / spec.keywords.length : 0.5;
      return {
        status: req.kind === "essential" ? "needs_review" : score >= 1 ? "met" : score > 0 ? "partial" : "not_met",
        score: Math.round(score * 100) / 100,
        explanation: req.kind === "essential" ? `${req.label}: free-text answer requires human review.` : `${req.label}: mentions ${hits.length ? hits.join(", ") : "none of the listed topics"}.`,
        evidence: evidenceOf(fact, "Written answer"),
        missing: [],
      };
    }

    case "qualification": {
      const quals = fact?.value.kind === "qualifications" ? fact.value.value : [];
      const match = quals.find((q) => spec.names.some((n) => norm(q.name).includes(norm(n))));
      if (!match) {
        const name = spec.names[0] ?? req.label;
        return unknown(req, `${req.label}: not listed.`, [
          {
            requirementId: req.id,
            attribute: req.attribute,
            question: `Do you currently hold a valid ${name}?`,
            reason: req.rationale ?? `${name} is ${req.kind === "essential" ? "required" : "preferred"} for this role.`,
            answerType: "yes_no",
          },
        ]);
      }
      const expired = match.expiresAt !== undefined && new Date(match.expiresAt) < now;
      const sourceLabel = SOURCE_LABELS[match.source];
      if (spec.mustBeCurrent && expired) {
        return {
          status: "not_met",
          score: 0,
          explanation: `${match.name} expired on ${formatDate(match.expiresAt!)}.`,
          evidence: { source: match.source, detail: `${match.name} (${sourceLabel})` },
          compromise: req.kind === "preferred" ? `${match.name} needs renewal` : undefined,
          missing: [],
        };
      }
      const weakEvidence = match.source === "self_reported" || match.source === "clarification" || match.source === "resume_extracted";
      if (spec.requireEvidence && weakEvidence) {
        return {
          status: req.kind === "essential" ? "needs_review" : "partial",
          score: 0.75,
          explanation: `${match.name}: ${sourceLabel.toLowerCase()}; supporting evidence not yet provided.`,
          evidence: { source: match.source, detail: `${match.name} (${sourceLabel})` },
          missing: [],
        };
      }
      const verified = req.kind === "preferred" && (match.source === "employer_confirmed" || match.source === "verified");
      return {
        status: "met",
        score: 1,
        ...(verified ? { verified: true } : {}),
        explanation: `Holds ${match.name}${match.expiresAt ? ` (valid to ${formatDate(match.expiresAt)})` : ""} — ${sourceLabel.toLowerCase()}.${verified ? " Verified." : ""}`,
        evidence: { source: match.source, detail: `${match.name} (${sourceLabel})` },
        missing: [],
      };
    }

    case "document": {
      const docs = fact?.value.kind === "documents" ? fact.value.value : [];
      if (docs.map(norm).includes(norm(spec.documentType))) {
        return {
          status: req.kind === "essential" ? "needs_review" : "met",
          score: 1,
          explanation: `${spec.documentType} uploaded${req.kind === "essential" ? " — awaiting human check" : ""}.`,
          evidence: { source: "evidence_uploaded", detail: spec.documentType },
          missing: [],
        };
      }
      return unknown(req, `${spec.documentType} not provided.`, [
        {
          requirementId: req.id,
          attribute: req.attribute,
          question: `Are you able to provide a copy of your ${spec.documentType}?`,
          reason: req.rationale ?? `${spec.documentType} is needed for this role.`,
          answerType: "yes_no",
        },
      ]);
    }

    case "salary_range": {
      if (!fact || fact.value.kind !== "money") {
        return unknown(req, "Salary expectation not provided.", [
          {
            requirementId: req.id,
            attribute: req.attribute,
            question: `This role pays ${formatMoney({ amount: spec.min, currency: spec.currency, period: spec.period })}–${formatMoney({ amount: spec.max, currency: spec.currency, period: spec.period })}. What pay are you expecting (${spec.currency} per ${spec.period})?`,
            reason: "Helps confirm the advertised pay range works for you.",
            answerType: "money",
          },
        ]);
      }
      const exp = fact.value.value;
      if (exp.currency !== spec.currency) {
        return {
          status: "needs_review",
          score: 0.5,
          explanation: `Expectation given in ${exp.currency}; role pays in ${spec.currency}. No currency conversion applied.`,
          evidence: evidenceOf(fact, "Stated expectation"),
          missing: [],
        };
      }
      const hours = opts.hoursPerWeek;
      const expAnnual = toAnnual(exp.amount, exp.period, hours);
      const maxAnnual = toAnnual(spec.max, spec.period, hours);
      const expInJobPeriod = convertPeriod(exp.amount, exp.period, spec.period, hours);
      const shown = formatMoney({ amount: round2(expInJobPeriod), currency: spec.currency, period: spec.period });
      if (expAnnual <= maxAnnual) {
        return {
          status: "met",
          score: 1,
          explanation: `Salary expectation (${shown}) is within the advertised range.`,
          evidence: evidenceOf(fact, "Stated expectation"),
          missing: [],
        };
      }
      const overPct = Math.round(((expAnnual - maxAnnual) / maxAnnual) * 100);
      const score = Math.max(0, 1 - overPct / 20);
      return {
        status: req.kind === "preferred" && score > 0 ? "partial" : "not_met",
        score: Math.round(score * 100) / 100,
        explanation: `Salary expectation (${shown}) is ${overPct}% above the advertised maximum.`,
        evidence: evidenceOf(fact, "Stated expectation"),
        compromise: `Expects ${overPct}% above range`,
        missing: [],
      };
    }
  }
}

function availabilityQuestion(req: Requirement, slot: AvailabilitySlot, openEndedFrom?: number): MissingInfo {
  const day = DAY_LABELS[slot.day].plural;
  const question =
    openEndedFrom !== undefined && openEndedFrom <= slot.start
      ? `Are you available to work on ${day} until ${formatMinutes(slot.end)}?`
      : `Are you available to work on ${day} from ${formatMinutes(slot.start)} to ${formatMinutes(slot.end)}?`;
  return {
    requirementId: req.id,
    attribute: req.attribute,
    question,
    reason:
      openEndedFrom !== undefined
        ? `You said you're available on ${day} from ${formatMinutes(openEndedFrom)} but didn't give a finish time. This role ${req.kind === "essential" ? "requires" : "prefers"} availability ${formatSlot(slot)}.`
        : `This role ${req.kind === "essential" ? "requires" : "prefers"} availability ${formatSlot(slot)}.`,
    answerType: "yes_no",
    slot,
  };
}

function describeSlotDay(slot: AvailabilitySlot): string {
  const isWeekend = slot.day === "sat" || slot.day === "sun";
  return isWeekend ? `${DAY_LABELS[slot.day].long} availability` : `${formatSlot(slot)}`;
}

export const SOURCE_LABELS: Record<Fact["source"], string> = {
  self_reported: "Self-reported",
  resume_extracted: "Extracted from resume",
  clarification: "Confirmed by candidate",
  evidence_uploaded: "Evidence uploaded",
  employer_confirmed: "Employer confirmed",
  verified: "Independently verified",
};

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

export function aggregateEssential(criteria: CriterionResult[]): EssentialOutcome {
  const essential = criteria.filter((c) => c.kind === "essential");
  if (essential.some((c) => c.status === "not_met")) return "does_not_meet";
  if (essential.some((c) => c.status === "unknown")) return "insufficient_info";
  if (essential.some((c) => c.status === "needs_review" || c.status === "partial")) return "needs_review";
  return "meets";
}

export function preferenceScore(criteria: CriterionResult[]): { score: number | null; coverage: number } {
  const preferred = criteria.filter((c) => c.kind === "preferred" && c.weight > 0);
  const totalWeight = preferred.reduce((s, c) => s + c.weight, 0);
  if (totalWeight === 0) return { score: null, coverage: 1 };
  const weighted = preferred.reduce((s, c) => s + c.weight * (c.status === "unknown" ? 0 : c.score), 0);
  const knownWeight = preferred.filter((c) => c.status !== "unknown" && c.status !== "needs_review").reduce((s, c) => s + c.weight, 0);
  const verifiedMet = preferred.filter((c) => c.verified && c.status === "met").length;
  const boost = Math.min(6, verifiedMet * 2);
  return {
    score: Math.min(100, Math.round((weighted / totalWeight) * 100) + boost),
    coverage: Math.round((knownWeight / totalWeight) * 100) / 100,
  };
}

export function summarise(essential: EssentialOutcome, criteria: CriterionResult[]): string {
  const parts: string[] = [];
  const ess = criteria.filter((c) => c.kind === "essential");
  switch (essential) {
    case "meets":
      parts.push(ess.length ? "Meets all confirmed essential requirements." : "No essential requirements set.");
      break;
    case "does_not_meet": {
      const failed = ess.filter((c) => c.status === "not_met").map((c) => c.label);
      parts.push(`Does not meet essential requirement${failed.length > 1 ? "s" : ""}: ${failed.join(", ")}. Requires human review before any decision.`);
      break;
    }
    case "insufficient_info": {
      const unk = ess.filter((c) => c.status === "unknown").map((c) => c.label);
      parts.push(`Insufficient information for ${unk.join(", ")}.`);
      break;
    }
    case "needs_review": {
      const rev = ess.filter((c) => c.status === "needs_review" || c.status === "partial").map((c) => c.label);
      parts.push(`Needs human review: ${rev.join(", ")}.`);
      break;
    }
  }
  const pref = criteria
    .filter((c) => c.kind === "preferred")
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3);
  for (const c of pref) parts.push(c.explanation);
  return parts.join(" ");
}

export function evaluateApplication(
  args: {
    applicationId: string;
    jobId: string;
    requirementsVersion: number;
    requirements: Requirement[];
    facts: Facts;
  },
  opts: EvaluateOptions = {},
): MatchResult {
  const ordered = [...args.requirements].sort((a, b) => (a.kind === b.kind ? a.order - b.order : a.kind === "essential" ? -1 : 1));
  const criteria = ordered.map((r) => evaluateRequirement(r, args.facts, opts));
  const essential = aggregateEssential(criteria);
  const { score, coverage } = preferenceScore(criteria);
  const missing = dedupeMissing(criteria.flatMap((c) => c.missing));
  const compromises = criteria.filter((c) => c.compromise).map((c) => c.compromise!);
  return {
    applicationId: args.applicationId,
    jobId: args.jobId,
    requirementsVersion: args.requirementsVersion,
    essential,
    preferenceScore: score,
    preferenceCoverage: coverage,
    criteria,
    missing,
    compromises,
    summary: summarise(essential, criteria),
    computedAt: (opts.now ?? new Date()).toISOString(),
  };
}

export function missingKey(m: Pick<MissingInfo, "requirementId" | "slot">): string {
  return m.slot ? `${m.requirementId}:${m.slot.day}:${m.slot.start}-${m.slot.end}` : m.requirementId;
}

function dedupeMissing(items: MissingInfo[]): MissingInfo[] {
  const seen = new Set<string>();
  const out: MissingInfo[] = [];
  for (const m of items) {
    // Availability questions about the same day/time window are asked once.
    const key = m.slot ? `slot:${m.slot.day}:${m.slot.start}-${m.slot.end}` : missingKey(m);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86_400_000);
}
