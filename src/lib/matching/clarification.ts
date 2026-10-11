import type { AvailabilitySlot, ClarificationAnswerType, Facts, MissingInfo, Requirement, WeeklyAvailability } from "@/lib/domain/types";
import { emptyAvailability } from "@/lib/domain/time";
import { confirmationKey, missingKey } from "./evaluate";

export type AnswerInput = string | number | boolean;

export type ValidatedAnswer = { ok: true; value: string | number | boolean } | { ok: false; error: string };

/** Server-side validation of a candidate's clarification answer. */
export function validateAnswer(type: ClarificationAnswerType, raw: AnswerInput, options?: string[]): ValidatedAnswer {
  switch (type) {
    case "yes_no": {
      if (typeof raw === "boolean") return { ok: true, value: raw };
      if (raw === "yes" || raw === "true") return { ok: true, value: true };
      if (raw === "no" || raw === "false") return { ok: true, value: false };
      return { ok: false, error: "Please answer yes or no." };
    }
    case "number":
    case "money": {
      const cleaned = typeof raw === "number" ? String(raw) : String(raw).replace(/[,$\s]/g, "");
      const n = /^\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : NaN;
      if (!Number.isFinite(n) || n < 0) return { ok: false, error: "Please enter a valid number." };
      if (type === "number" && n > 80) return { ok: false, error: "That number looks too large." };
      if (type === "money" && n > 10_000_000) return { ok: false, error: "That amount looks too large." };
      return { ok: true, value: Math.round(n * 100) / 100 };
    }
    case "date": {
      const s = String(raw);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) {
        return { ok: false, error: "Please choose a valid date." };
      }
      return { ok: true, value: s };
    }
    case "choice": {
      const s = String(raw);
      if (options && !options.includes(s)) return { ok: false, error: "Please choose one of the options." };
      return { ok: true, value: s };
    }
    case "text": {
      const s = String(raw).trim();
      if (s.length === 0) return { ok: false, error: "Please enter an answer." };
      if (s.length > 1000) return { ok: false, error: "Please keep your answer under 1,000 characters." };
      return { ok: true, value: s };
    }
  }
}

interface ClarificationLike {
  requirementId: string;
  attribute: MissingInfo["attribute"];
  answerType: ClarificationAnswerType;
  slot?: AvailabilitySlot;
}

/**
 * Returns new facts with the answer applied. Answers are recorded as
 * candidate-provided ("clarification") information — never as verified.
 */
export function applyClarificationAnswer(facts: Facts, clar: ClarificationLike, requirement: Requirement | undefined, value: string | number | boolean, now: Date = new Date()): Facts {
  const at = now.toISOString();
  const next: Facts = { ...facts };
  const meta = { source: "clarification" as const, updatedAt: at, evidence: "Clarification answer" };

  if (clar.slot && typeof value === "boolean") {
    const existing = facts.availability?.value.kind === "availability" ? facts.availability.value.value : undefined;
    const av: WeeklyAvailability = existing ? structuredClone(existing) : emptyAvailability();
    av.confirmations = av.confirmations.filter((c) => !(c.day === clar.slot!.day && c.start === clar.slot!.start && c.end === clar.slot!.end));
    av.confirmations.push({ ...clar.slot, available: value, confirmedAt: at });
    next.availability = { value: { kind: "availability", value: av }, ...meta };
    return next;
  }

  const spec = requirement?.spec;

  switch (clar.answerType) {
    case "number":
      next[clar.attribute] = { value: { kind: "number", value: Number(value) }, ...meta };
      return next;
    case "date":
      next[clar.attribute] = { value: { kind: "date", value: String(value) }, ...meta };
      return next;
    case "money": {
      const currency = spec?.type === "salary_range" ? spec.currency : "USD";
      const period = spec?.type === "salary_range" ? spec.period : "year";
      next[clar.attribute] = {
        value: { kind: "money", value: { amount: Number(value), currency, period } },
        ...meta,
      };
      return next;
    }
    case "choice":
      next[clar.attribute] = { value: { kind: "text", value: String(value) }, ...meta };
      return next;
    case "text": {
      if (spec?.type === "multi_choice") {
        const prior = facts[clar.attribute]?.value;
        const list = prior?.kind === "choices" ? prior.value : [];
        const added = String(value)
          .split(/[,;\n]/)
          .map((s) => s.trim())
          .filter(Boolean);
        next[clar.attribute] = {
          value: { kind: "choices", value: Array.from(new Set([...list, ...added])) },
          ...meta,
        };
      } else {
        next[clar.attribute] = { value: { kind: "text", value: String(value) }, ...meta };
      }
      return next;
    }
    case "yes_no": {
      const yes = Boolean(value);
      if (clar.attribute === "work_rights" || clar.attribute === "drivers_licence") {
        next[clar.attribute] = { value: { kind: "boolean", value: yes }, ...meta };
        return next;
      }
      if (spec?.type === "yes_no") {
        next[clar.attribute] = { value: { kind: "boolean", value: yes }, ...meta };
        return next;
      }
      if (spec?.type === "qualification" && yes) {
        const prior = facts.qualifications?.value;
        const list = prior?.kind === "qualifications" ? prior.value : [];
        next.qualifications = {
          value: {
            kind: "qualifications",
            value: [...list, { name: spec.names[0] ?? requirement!.label, source: "clarification" }],
          },
          ...meta,
        };
        return next;
      }
      next[confirmationKey(clar.requirementId)] = { value: { kind: "boolean", value: yes }, ...meta };
      return next;
    }
  }
}

/**
 * Selects which missing items to ask about, avoiding repeats of questions
 * already pending or answered, and respecting a per-candidate cap.
 */
export function selectQuestionsToAsk(missing: MissingInfo[], alreadyAsked: { requirementId: string; slot?: AvailabilitySlot }[], cap: number): MissingInfo[] {
  const asked = new Set(alreadyAsked.map((a) => missingKey(a)));
  return missing.filter((m) => !asked.has(missingKey(m))).slice(0, Math.max(0, cap));
}
