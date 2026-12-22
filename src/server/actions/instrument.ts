"use server";

import { revalidatePath } from "next/cache";
import type { ContractPolicy, InstrumentConfirmation, InstrumentEmploymentCategory, InstrumentKind } from "@/lib/domain/workforce";
import { appendClassificationChange, assertSameOrg, isCalendarDate, localDateInZone, wageChangeAppliesOn } from "@/lib/workforce/pay-rate";
import { AuthorizationError, requireEmployer } from "@/server/auth/session";
import { commit } from "@/server/demo/store";
import { wf, workforceAudit } from "@/server/services/workforce";
import { newId } from "@/server/util/ids";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}

const CATEGORIES: InstrumentEmploymentCategory[] = ["full_time", "part_time", "casual", "apprentice", "trainee", "junior"];

function requireInstrumentAccess() {
  return requireEmployer().then((ctx) => {
    const canEditPay = ctx.can("payroll:manage_data");
    const canEditCoverage = canEditPay || ctx.can("roster:edit");
    if (!canEditCoverage) {
      throw new AuthorizationError("Your access doesn't include confirming an award.");
    }
    return { ctx, canEditPay };
  });
}

export async function confirmEmployeeInstrument(
  employeeId: string,
  input: {
    kind: InstrumentKind;
    awardCode?: "MA000004";
    classificationId?: string;
    employmentCategory?: InstrumentEmploymentCategory;
    shiftwork?: boolean;
    effectiveFrom: string;
    supportingNotes?: string;
    policyKind: ContractPolicy["kind"];
    agreedHourlyCents?: number;
    extraCents?: number;
    extraPercentBps?: number;
  },
): Promise<ActionResult> {
  return run<undefined>(async () => {
    const { ctx, canEditPay } = await requireInstrumentAccess();
    if (!isCalendarDate(input.effectiveFrom)) throw new UserFacingError("Enter the date this confirmation takes effect.");
    if (input.kind === "modern_award" && input.awardCode !== "MA000004") {
      throw new UserFacingError("Only MA000004 can be confirmed as a modern award in this version. Leave coverage unresolved if another award applies.");
    }
    if (input.employmentCategory && !CATEGORIES.includes(input.employmentCategory)) {
      throw new UserFacingError("That employment category is not recognised.");
    }
    const policy = canEditPay ? readPolicy(input) : null;
    const state = wf();
    const employee = (state.employees ?? []).find((e) => e.id === employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    const same = assertSameOrg(ctx.org.id, employee.orgId);
    if (!same.ok) throw new UserFacingError(same.error);

    const confirmation: InstrumentConfirmation = {
      kind: input.kind,
      awardCode: input.kind === "modern_award" ? "MA000004" : undefined,
      classificationId: input.classificationId?.trim() || undefined,
      employmentCategory: input.employmentCategory,
      shiftwork: Boolean(input.shiftwork),
      effectiveFrom: input.effectiveFrom,
      reviewStatus: input.kind === "unresolved" ? "unconfirmed" : "confirmed",
      supportingNotes: input.supportingNotes?.trim() || undefined,
      confirmedAt: new Date().toISOString(),
      confirmedBy: ctx.user.id,
    };
    const today = localDateInZone(ctx.org.settings.timezone || "Australia/Sydney");
    if (!wageChangeAppliesOn(input.effectiveFrom, today)) {
      if (!canEditPay || !policy) {
        throw new UserFacingError("A future arrangement needs payroll access. Today's coverage and wage were left as they are.");
      }
      if (!confirmation.employmentCategory) throw new UserFacingError("Choose the employment category for this change.");
      const scheduled = appendClassificationChange(employee.classificationChanges, {
        id: newId("cls"),
        idempotencyKey: [
          "confirm",
          employee.id,
          input.effectiveFrom,
          confirmation.classificationId ?? "",
          policy.kind,
          policy.agreedHourlyCents ?? "",
          policy.extraCents ?? "",
          policy.extraPercentBps ?? "",
        ].join(":"),
        effectiveFrom: input.effectiveFrom,
        classificationId: confirmation.classificationId || employee.instrumentConfirmation?.classificationId || "unspecified",
        employmentCategory: confirmation.employmentCategory,
        shiftwork: Boolean(confirmation.shiftwork),
        instrumentKind: confirmation.kind,
        awardCode: confirmation.awardCode,
        policy,
        reason: confirmation.supportingNotes || "Future award confirmation",
        status: "approved",
        createdAt: new Date().toISOString(),
        createdBy: ctx.user.id,
      });
      if (scheduled.conflict) {
        throw new UserFacingError("This save reused an earlier key with different terms. Nothing was changed.");
      }
      employee.classificationChanges = scheduled.changes;
    } else {
      employee.instrumentConfirmation = confirmation;
      if (policy) {
        employee.contractPolicy = policy;
        if (policy.kind === "fixed_agreed" && policy.agreedHourlyCents != null) {
          employee.hourlyRateCents = policy.agreedHourlyCents;
        }
      }
    }
    employee.version += 1;
    employee.updatedAt = new Date().toISOString();
    workforceAudit(ctx.org.id, ctx.user.id, "employee.instrument_confirmed", employee.id, `${confirmation.kind} from ${confirmation.effectiveFrom}`);
    commit();
    revalidatePath(`/employer/employees/${employee.id}`);
    revalidatePath("/employer/roster");
    return undefined;
  });
}

export async function approveClassificationChange(
  employeeId: string,
  input: {
    effectiveFrom: string;
    classificationId: string;
    employmentCategory: InstrumentEmploymentCategory;
    shiftwork?: boolean;
    temporaryHigherDuties?: boolean;
    reason: string;
    policyKind: ContractPolicy["kind"];
    agreedHourlyCents?: number;
    extraCents?: number;
    extraPercentBps?: number;
  },
): Promise<ActionResult> {
  return run<undefined>(async () => {
    const { ctx, canEditPay } = await requireInstrumentAccess();
    if (!canEditPay) throw new AuthorizationError("Changing classification or pay needs payroll access.");
    if (!isCalendarDate(input.effectiveFrom)) throw new UserFacingError("Enter the date this change takes effect.");
    if (!input.classificationId.trim()) throw new UserFacingError("Enter the classification that matches the duties.");
    if (!input.reason.trim()) throw new UserFacingError("Record why the classification is changing.");
    if (!CATEGORIES.includes(input.employmentCategory)) throw new UserFacingError("That employment category is not recognised.");
    const state = wf();
    const employee = (state.employees ?? []).find((e) => e.id === employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    const same = assertSameOrg(ctx.org.id, employee.orgId);
    if (!same.ok) throw new UserFacingError(same.error);
    if (!employee.instrumentConfirmation || employee.instrumentConfirmation.reviewStatus !== "confirmed") {
      throw new UserFacingError("Confirm the instrument before changing classification or pay.");
    }
    const policy = readPolicy(input);
    const idempotencyKey = [
      employee.id,
      input.effectiveFrom,
      input.classificationId.trim(),
      input.employmentCategory,
      input.shiftwork ? "shift" : "ordinary",
      input.temporaryHigherDuties ? "higher" : "ordinary-duties",
      policy.kind,
      policy.agreedHourlyCents ?? "",
      policy.extraCents ?? "",
      policy.extraPercentBps ?? "",
    ].join(":");
    const next = appendClassificationChange(employee.classificationChanges, {
      id: newId("cls"),
      idempotencyKey,
      effectiveFrom: input.effectiveFrom,
      classificationId: input.classificationId.trim(),
      employmentCategory: input.employmentCategory,
      shiftwork: Boolean(input.shiftwork),
      temporaryHigherDuties: Boolean(input.temporaryHigherDuties),
      policy,
      reason: input.reason.trim(),
      status: "approved",
      createdAt: new Date().toISOString(),
      createdBy: ctx.user.id,
    });
    if (next.conflict) throw new UserFacingError("This save reused an earlier key with different terms. Nothing was changed.");
    employee.classificationChanges = next.changes;
    const today = localDateInZone(ctx.org.settings.timezone || "Australia/Sydney");
    if (!next.duplicate && wageChangeAppliesOn(input.effectiveFrom, today) && policy.kind === "fixed_agreed" && policy.agreedHourlyCents != null) {
      employee.hourlyRateCents = policy.agreedHourlyCents;
      employee.contractPolicy = policy;
    }
    employee.version += 1;
    employee.updatedAt = new Date().toISOString();
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      next.duplicate ? "employee.classification_change_duplicate" : "employee.classification_changed",
      employee.id,
      `${input.classificationId} from ${input.effectiveFrom}`,
    );
    commit();
    revalidatePath(`/employer/employees/${employee.id}`);
    revalidatePath("/employer/roster");
    return undefined;
  });
}

function readPolicy(input: {
  policyKind: ContractPolicy["kind"];
  agreedHourlyCents?: number;
  extraCents?: number;
  extraPercentBps?: number;
}): ContractPolicy {
  if (input.policyKind === "fixed_agreed") {
    if (input.agreedHourlyCents == null || !Number.isInteger(input.agreedHourlyCents) || input.agreedHourlyCents < 0) {
      throw new UserFacingError("Enter the agreed hourly rate in cents.");
    }
    return { kind: "fixed_agreed", agreedHourlyCents: input.agreedHourlyCents };
  }
  if (input.policyKind === "minimum_plus_cents") {
    if (input.extraCents == null || !Number.isInteger(input.extraCents) || input.extraCents < 0) {
      throw new UserFacingError("Enter the extra amount in cents.");
    }
    return { kind: "minimum_plus_cents", extraCents: input.extraCents };
  }
  if (input.policyKind === "minimum_plus_percent") {
    if (input.extraPercentBps == null || !Number.isInteger(input.extraPercentBps) || input.extraPercentBps < 0) {
      throw new UserFacingError("Enter the extra percentage in basis points.");
    }
    return { kind: "minimum_plus_percent", extraPercentBps: input.extraPercentBps };
  }
  if (input.policyKind !== "award_minimum") throw new UserFacingError("That pay policy is not supported.");
  return { kind: "award_minimum" };
}
