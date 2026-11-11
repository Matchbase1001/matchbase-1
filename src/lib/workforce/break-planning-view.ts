import type {
  ClassificationChange,
  InstrumentConfirmation,
  InstrumentEmploymentCategory,
  InstrumentKind,
} from "@/lib/domain/workforce";

/** Fields the break planner needs. Pay amounts, notes, and internal keys are not included. */
export type BreakPlanningConfirmation = Pick<
  InstrumentConfirmation,
  "kind" | "awardCode" | "classificationId" | "employmentCategory" | "shiftwork" | "effectiveFrom" | "reviewStatus" | "confirmedAt"
>;

export type BreakPlanningChange = {
  effectiveFrom: string;
  createdAt: string;
  status: "approved";
  classificationId: string;
  employmentCategory: InstrumentEmploymentCategory;
  shiftwork: boolean;
  instrumentKind?: InstrumentKind;
  awardCode?: "MA000004";
};

function confirmationOf(change: BreakPlanningChange, base: BreakPlanningConfirmation | null | undefined): InstrumentConfirmation {
  const kind = change.instrumentKind ?? base?.kind ?? "unresolved";
  return {
    kind,
    awardCode: change.awardCode ?? base?.awardCode,
    classificationId: change.classificationId,
    employmentCategory: change.employmentCategory,
    shiftwork: change.shiftwork,
    effectiveFrom: change.effectiveFrom,
    reviewStatus: kind === "unresolved" ? "unconfirmed" : "confirmed",
  };
}

/** Latest approved arrangement on or before the work date, without contractual pay. */
export function breakConfirmationOnDate(
  base: BreakPlanningConfirmation | null | undefined,
  changes: readonly BreakPlanningChange[] | undefined,
  onDate: string,
): InstrumentConfirmation | null {
  const candidates: { effectiveFrom: string; createdAt: string; confirmation: InstrumentConfirmation }[] = [];
  if (base && base.reviewStatus === "confirmed" && base.effectiveFrom <= onDate) {
    candidates.push({ effectiveFrom: base.effectiveFrom, createdAt: base.confirmedAt ?? "", confirmation: base });
  }
  for (const change of changes ?? []) {
    if (change.status !== "approved" || change.effectiveFrom > onDate) continue;
    candidates.push({ effectiveFrom: change.effectiveFrom, createdAt: change.createdAt, confirmation: confirmationOf(change, base) });
  }
  candidates.sort((a, b) => {
    if (a.effectiveFrom !== b.effectiveFrom) return a.effectiveFrom < b.effectiveFrom ? 1 : -1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
  return candidates[0]?.confirmation ?? null;
}

export function projectBreakPlanning(input: {
  instrumentConfirmation?: InstrumentConfirmation | null;
  classificationChanges?: readonly ClassificationChange[] | null;
}): { instrumentConfirmation: BreakPlanningConfirmation | null; arrangementChanges: BreakPlanningChange[] } {
  const base = input.instrumentConfirmation;
  return {
    instrumentConfirmation: base
      ? {
          kind: base.kind,
          awardCode: base.awardCode,
          classificationId: base.classificationId,
          employmentCategory: base.employmentCategory,
          shiftwork: base.shiftwork,
          effectiveFrom: base.effectiveFrom,
          reviewStatus: base.reviewStatus,
          confirmedAt: base.confirmedAt,
        }
      : null,
    arrangementChanges: (input.classificationChanges ?? []).map((change) => ({
      effectiveFrom: change.effectiveFrom,
      createdAt: change.createdAt,
      status: change.status,
      classificationId: change.classificationId,
      employmentCategory: change.employmentCategory,
      shiftwork: change.shiftwork,
      instrumentKind: change.instrumentKind,
      awardCode: change.awardCode,
    })),
  };
}
