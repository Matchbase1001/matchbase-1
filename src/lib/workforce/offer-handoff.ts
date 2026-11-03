import type { Employee, Offer } from "@/lib/domain/workforce";

type OrgWorkplaces = { workplaces?: { id: string; label: string }[] };

export type PayArrangement = "hourly" | "salaried" | "salary_and_overtime";

export type WorkplaceResolution =
  | { status: "resolved"; workplaceIds: string[]; source: "explicit_ids" | "exact_label" | "employer_choice" }
  | { status: "blocked"; reason: string; candidates: { id: string; label: string }[] };

export type OfferHandoffPreview = {
  offerId: string;
  offerRevision: number;
  roleTitle: string;
  workplaceResolution: WorkplaceResolution;
  workplaceIds: string[];
  workplaceLabel: string;
  startDate: string;
  employmentTypes: Employee["employmentTypes"];
  /** Agreed ordinary hours from the offer (not max hours or availability). */
  hoursPerWeek: number;
  payRateCents?: number;
  salaryCentsWeekly?: number;
  payArrangement: PayArrangement;
  blockers: string[];
  conflicts: string[];
};

/** Validate workplace IDs belong to the organisation. */
export function validateOrgWorkplaceIds(
  org: OrgWorkplaces,
  workplaceIds: string[],
): { ok: true; workplaceIds: string[] } | { ok: false; reason: string } {
  const known = new Set((org.workplaces ?? []).map((w) => w.id));
  if (!workplaceIds.length) return { ok: false, reason: "Select at least one workplace." };
  const unknown = workplaceIds.filter((id) => !known.has(id));
  if (unknown.length) {
    return { ok: false, reason: `Workplace id(s) not in this organisation: ${unknown.join(", ")}.` };
  }
  return { ok: true, workplaceIds: [...new Set(workplaceIds)] };
}

/**
 * Resolve workplaces for offer handover.
 * Prefer explicit IDs (offer/job). Label matching is legacy-only and never
 * falls back to the organisation’s first workplace.
 */
export function resolveWorkplacesForOffer(args: {
  offer: Pick<Offer, "workplaceLabel" | "workplaceIds">;
  org: OrgWorkplaces;
  jobWorkplaceIds?: string[];
  /** Employer-chosen resolution when blocked. */
  chosenWorkplaceIds?: string[];
}): WorkplaceResolution {
  const workplaces = args.org.workplaces ?? [];

  if (args.chosenWorkplaceIds?.length) {
    const v = validateOrgWorkplaceIds(args.org, args.chosenWorkplaceIds);
    if (!v.ok) return { status: "blocked", reason: v.reason, candidates: workplaces.map((w) => ({ id: w.id, label: w.label })) };
    return { status: "resolved", workplaceIds: v.workplaceIds, source: "employer_choice" };
  }

  const explicit = [
    ...(args.offer.workplaceIds ?? []),
    ...(args.jobWorkplaceIds ?? []),
  ];
  if (explicit.length) {
    const v = validateOrgWorkplaceIds(args.org, explicit);
    if (!v.ok) {
      return {
        status: "blocked",
        reason: v.reason,
        candidates: workplaces.map((w) => ({ id: w.id, label: w.label })),
      };
    }
    return { status: "resolved", workplaceIds: v.workplaceIds, source: "explicit_ids" };
  }

  const label = (args.offer.workplaceLabel ?? "").trim().toLowerCase();
  if (!label) {
    return {
      status: "blocked",
      reason: "Offer has no workplace IDs or location label. Choose workplace(s) explicitly before creating employment.",
      candidates: workplaces.map((w) => ({ id: w.id, label: w.label })),
    };
  }

  const exact = workplaces.filter((w) => w.label.trim().toLowerCase() === label);
  if (exact.length === 1) {
    return { status: "resolved", workplaceIds: [exact[0]!.id], source: "exact_label" };
  }
  if (exact.length > 1) {
    return {
      status: "blocked",
      reason: `Multiple workplaces match label “${args.offer.workplaceLabel}”. Choose which apply.`,
      candidates: exact.map((w) => ({ id: w.id, label: w.label })),
    };
  }

  const partial = workplaces.filter(
    (w) => w.label.toLowerCase().includes(label) || label.includes(w.label.toLowerCase()),
  );
  if (partial.length === 1) {
    // Single partial match still requires confirmation — treat as blocked with one candidate.
    return {
      status: "blocked",
      reason: `Location “${args.offer.workplaceLabel}” partially matches “${partial[0]!.label}”. Confirm this workplace to continue.`,
      candidates: partial.map((w) => ({ id: w.id, label: w.label })),
    };
  }
  if (partial.length > 1) {
    return {
      status: "blocked",
      reason: `Location “${args.offer.workplaceLabel}” is ambiguous. Choose the correct workplace(s).`,
      candidates: partial.map((w) => ({ id: w.id, label: w.label })),
    };
  }

  return {
    status: "blocked",
    reason: `No workplace matches “${args.offer.workplaceLabel}”. Choose workplace(s) explicitly — Matchbase will not guess.`,
    candidates: workplaces.map((w) => ({ id: w.id, label: w.label })),
  };
}

/**
 * Derive pay arrangement from the accepted offer within supported scope.
 * Does not invent hourly from missing salary or convert salary → hourly.
 */
export function resolveOfferPayArrangement(offer: Offer): {
  ok: true;
  payArrangement: PayArrangement;
  payRateCents?: number;
  salaryCentsWeekly?: number;
} | { ok: false; reason: string } {
  const arrangement = offer.payArrangement;
  if (arrangement === "salary_and_overtime") {
    return {
      ok: false,
      reason: "salary_and_overtime is not supported for employment handover yet. Use hourly or salaried, or keep as an explicit rejection.",
    };
  }
  if (arrangement === "salaried") {
    const salary = offer.salaryCentsWeekly;
    if (salary == null || salary <= 0) {
      return { ok: false, reason: "Salaried offer is missing a positive weekly salary amount." };
    }
    return { ok: true, payArrangement: "salaried", salaryCentsWeekly: salary };
  }
  if (arrangement === "hourly") {
    if (offer.payRateCents == null || offer.payRateCents <= 0) {
      return { ok: false, reason: "Hourly offer is missing a positive hourly rate." };
    }
    return { ok: true, payArrangement: "hourly", payRateCents: offer.payRateCents };
  }
  // Legacy offers without payArrangement: only payRateCents → hourly; only salary → salaried; both/neither → block.
  const hasHourly = offer.payRateCents != null && offer.payRateCents > 0;
  const hasSalary = offer.salaryCentsWeekly != null && offer.salaryCentsWeekly > 0;
  if (hasHourly && hasSalary) {
    return {
      ok: false,
      reason: "Offer has both hourly rate and weekly salary without an explicit pay arrangement. Resolve on the offer before handover.",
    };
  }
  if (hasSalary) return { ok: true, payArrangement: "salaried", salaryCentsWeekly: offer.salaryCentsWeekly };
  if (hasHourly) return { ok: true, payArrangement: "hourly", payRateCents: offer.payRateCents };
  return {
    ok: false,
    reason: "Offer has no pay arrangement or rate/salary. Record agreed pay terms before creating employment.",
  };
}

/**
 * Build the employment seed from an accepted offer. Does not mutate history.
 * Missing/ambiguous workplaces and pay terms are blockers — never silent guesses.
 */
export function buildOfferHandoffPreview(args: {
  offer: Offer;
  org: OrgWorkplaces;
  jobWorkplaceIds?: string[];
  chosenWorkplaceIds?: string[];
  prior?: Employee | null;
}): OfferHandoffPreview {
  const workplaceResolution = resolveWorkplacesForOffer({
    offer: args.offer,
    org: args.org,
    jobWorkplaceIds: args.jobWorkplaceIds,
    chosenWorkplaceIds: args.chosenWorkplaceIds,
  });
  const blockers: string[] = [];
  if (workplaceResolution.status === "blocked") blockers.push(workplaceResolution.reason);

  const pay = resolveOfferPayArrangement(args.offer);
  let payArrangement: PayArrangement = "hourly";
  let payRateCents: number | undefined;
  let salaryCentsWeekly: number | undefined;
  if (!pay.ok) blockers.push(pay.reason);
  else {
    payArrangement = pay.payArrangement;
    payRateCents = pay.payRateCents;
    salaryCentsWeekly = pay.salaryCentsWeekly;
  }

  const conflicts: string[] = [];
  const prior = args.prior;
  if (prior) {
    if (prior.roleTitle && prior.roleTitle !== args.offer.roleTitle) {
      conflicts.push(`Existing role “${prior.roleTitle}” differs from offer “${args.offer.roleTitle}”.`);
    }
    if (prior.startDate && prior.startDate !== args.offer.startDate) {
      conflicts.push(`Existing start ${prior.startDate} differs from offer ${args.offer.startDate}.`);
    }
    const priorTypes = [...(prior.employmentTypes ?? [])].sort().join(",");
    const offerTypes = [...args.offer.employmentTypes].sort().join(",");
    if (priorTypes && priorTypes !== offerTypes) {
      conflicts.push(`Existing employment type (${priorTypes}) differs from offer (${offerTypes}).`);
    }
    if (prior.maxWeeklyHours != null && prior.maxWeeklyHours !== args.offer.hoursPerWeek) {
      conflicts.push(
        `Existing weekly hours (${prior.maxWeeklyHours}) differ from offer (${args.offer.hoursPerWeek}).`,
      );
    }
    if (prior.payArrangement && pay.ok && prior.payArrangement !== pay.payArrangement) {
      conflicts.push(
        `Existing pay arrangement (${prior.payArrangement}) differs from offer (${pay.payArrangement}).`,
      );
    }
    if (
      pay.ok &&
      pay.payArrangement === "hourly" &&
      prior.hourlyRateCents != null &&
      pay.payRateCents != null &&
      prior.hourlyRateCents !== pay.payRateCents
    ) {
      conflicts.push("Existing hourly rate differs from accepted offer rate.");
    }
    if (
      pay.ok &&
      pay.payArrangement === "salaried" &&
      prior.salaryCentsWeekly != null &&
      pay.salaryCentsWeekly != null &&
      prior.salaryCentsWeekly !== pay.salaryCentsWeekly
    ) {
      conflicts.push("Existing weekly salary differs from accepted offer salary.");
    }
    if (
      workplaceResolution.status === "resolved" &&
      prior.workplaceIds.length &&
      [...prior.workplaceIds].sort().join(",") !== [...workplaceResolution.workplaceIds].sort().join(",")
    ) {
      conflicts.push("Existing workplace assignments differ from the offer workplaces.");
    }
  }

  return {
    offerId: args.offer.id,
    offerRevision: args.offer.revision,
    roleTitle: args.offer.roleTitle,
    workplaceResolution,
    workplaceIds: workplaceResolution.status === "resolved" ? workplaceResolution.workplaceIds : [],
    workplaceLabel: args.offer.workplaceLabel,
    startDate: args.offer.startDate,
    employmentTypes: args.offer.employmentTypes,
    hoursPerWeek: args.offer.hoursPerWeek,
    payRateCents,
    salaryCentsWeekly,
    payArrangement,
    blockers,
    conflicts,
  };
}

/** Apply accepted-offer fields onto a new or linked employee without rewriting offer history. */
export function applyOfferHandoffToEmployee(
  employee: Employee,
  preview: OfferHandoffPreview,
  opts: { mode: "create" | "link"; overwriteConflictingTerms: boolean },
): Employee {
  if (preview.blockers.length) {
    throw new Error(`Cannot apply handoff with blockers: ${preview.blockers.join(" ")}`);
  }
  if (preview.workplaceResolution.status !== "resolved" || !preview.workplaceIds.length) {
    throw new Error("Cannot apply handoff without resolved workplaces.");
  }
  const next = { ...employee };
  if (opts.mode === "create" || opts.overwriteConflictingTerms || !next.roleTitle) {
    next.roleTitle = preview.roleTitle;
  }
  if (opts.mode === "create" || opts.overwriteConflictingTerms || !next.workplaceIds.length) {
    next.workplaceIds = [...preview.workplaceIds];
  }
  if (opts.mode === "create" || opts.overwriteConflictingTerms || !next.startDate) {
    next.startDate = preview.startDate;
  }
  if (opts.mode === "create" || opts.overwriteConflictingTerms || !next.employmentTypes?.length) {
    next.employmentTypes = preview.employmentTypes;
  }
  if (opts.mode === "create" || opts.overwriteConflictingTerms || next.maxWeeklyHours == null) {
    next.maxWeeklyHours = preview.hoursPerWeek;
  }
  if (opts.mode === "create" || opts.overwriteConflictingTerms || !next.payArrangement) {
    next.payArrangement = preview.payArrangement;
  }
  if (preview.payArrangement === "hourly") {
    if (
      preview.payRateCents != null &&
      (opts.mode === "create" || opts.overwriteConflictingTerms || next.hourlyRateCents == null)
    ) {
      next.hourlyRateCents = preview.payRateCents;
    }
  } else if (preview.payArrangement === "salaried") {
    if (
      preview.salaryCentsWeekly != null &&
      (opts.mode === "create" || opts.overwriteConflictingTerms || next.salaryCentsWeekly == null)
    ) {
      next.salaryCentsWeekly = preview.salaryCentsWeekly;
      // Do not invent an hourly rate from salary.
      if (opts.overwriteConflictingTerms) next.hourlyRateCents = undefined;
    }
  }
  next.sourceOfferRevision = preview.offerRevision;
  return next;
}
