import type { Employee, Offer } from "@/lib/domain/workforce";

type OrgWorkplaces = { workplaces?: { id: string; label: string }[] };

export type OfferHandoffPreview = {
  offerId: string;
  offerRevision: number;
  roleTitle: string;
  workplaceIds: string[];
  workplaceLabel: string;
  startDate: string;
  employmentTypes: Employee["employmentTypes"];
  hoursPerWeek: number;
  payRateCents?: number;
  payArrangement: "hourly";
  conflicts: string[];
};

/** Resolve workplace IDs from offer label / job location against org workplaces. */
export function workplaceIdsForOffer(
  offer: Pick<Offer, "workplaceLabel">,
  org: OrgWorkplaces,
  jobWorkplaceIds?: string[],
): string[] {
  if (jobWorkplaceIds?.length) return [...new Set(jobWorkplaceIds)];
  const label = offer.workplaceLabel.trim().toLowerCase();
  const workplaces = org.workplaces ?? [];
  if (!label) return workplaces[0] ? [workplaces[0].id] : [];
  const exact = workplaces.filter((w) => w.label.trim().toLowerCase() === label);
  if (exact.length) return exact.map((w) => w.id);
  const partial = workplaces.filter(
    (w) => w.label.toLowerCase().includes(label) || label.includes(w.label.toLowerCase()),
  );
  if (partial.length === 1) return [partial[0]!.id];
  return workplaces[0] ? [workplaces[0].id] : [];
}

/**
 * Build the employment seed from an accepted offer. Does not mutate history.
 * When linking an existing open employment, surfaces conflicts instead of silent overwrite.
 */
export function buildOfferHandoffPreview(args: {
  offer: Offer;
  org: OrgWorkplaces;
  jobWorkplaceIds?: string[];
  prior?: Employee | null;
}): OfferHandoffPreview {
  const workplaceIds = workplaceIdsForOffer(args.offer, args.org, args.jobWorkplaceIds);
  const conflicts: string[] = [];
  const prior = args.prior;
  if (prior) {
    if (prior.roleTitle && prior.roleTitle !== args.offer.roleTitle) {
      conflicts.push(`Existing role “${prior.roleTitle}” differs from offer “${args.offer.roleTitle}”.`);
    }
    if (prior.startDate && prior.startDate !== args.offer.startDate) {
      conflicts.push(`Existing start ${prior.startDate} differs from offer ${args.offer.startDate}.`);
    }
    if (
      prior.hourlyRateCents != null &&
      args.offer.payRateCents != null &&
      prior.hourlyRateCents !== args.offer.payRateCents
    ) {
      conflicts.push("Existing pay rate differs from accepted offer rate — review before overwriting.");
    }
    if (prior.maxWeeklyHours != null && prior.maxWeeklyHours !== args.offer.hoursPerWeek) {
      conflicts.push(
        `Existing weekly hours (${prior.maxWeeklyHours}) differ from offer (${args.offer.hoursPerWeek}).`,
      );
    }
  }
  return {
    offerId: args.offer.id,
    offerRevision: args.offer.revision,
    roleTitle: args.offer.roleTitle,
    workplaceIds,
    workplaceLabel: args.offer.workplaceLabel,
    startDate: args.offer.startDate,
    employmentTypes: args.offer.employmentTypes,
    hoursPerWeek: args.offer.hoursPerWeek,
    payRateCents: args.offer.payRateCents,
    payArrangement: "hourly",
    conflicts,
  };
}

/** Apply accepted-offer fields onto a new or linked employee without rewriting offer history. */
export function applyOfferHandoffToEmployee(
  employee: Employee,
  preview: OfferHandoffPreview,
  opts: { mode: "create" | "link"; overwriteConflictingTerms: boolean },
): Employee {
  const next = { ...employee };
  if (opts.mode === "create" || opts.overwriteConflictingTerms || !next.roleTitle) {
    next.roleTitle = preview.roleTitle;
  }
  if (opts.mode === "create" || !next.workplaceIds.length) {
    next.workplaceIds = preview.workplaceIds;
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
  if (
    preview.payRateCents != null &&
    (opts.mode === "create" || opts.overwriteConflictingTerms || next.hourlyRateCents == null)
  ) {
    next.hourlyRateCents = preview.payRateCents;
    next.payArrangement = preview.payArrangement;
  }
  next.sourceOfferRevision = preview.offerRevision;
  return next;
}
