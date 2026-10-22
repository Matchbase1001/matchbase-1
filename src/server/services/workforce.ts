import "server-only";
import { createHash } from "node:crypto";
import type { DemoState } from "@/server/demo/state";
import { db } from "@/server/demo/store";
import { ensureWorkforce } from "@/server/demo/workforce-backfill";
import { computeCoverage, internalOption, type InternalOption } from "@/lib/workforce/coverage";
import { computeReadiness } from "@/lib/workforce/readiness";
import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";
import type { Employee, PayrollReadinessSnapshot, ShiftDemand } from "@/lib/domain/workforce";
import { audit, notify } from "./audit";
import { newId } from "@/server/util/ids";

export function wf(state: DemoState = db()) {
  return ensureWorkforce(state);
}

export function contentHash(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function shiftGaps(state: DemoState, orgId: string) {
  wf(state);
  return (state.shiftDemands ?? [])
    .filter((s) => s.orgId === orgId && s.status !== "cancelled")
    .map((shift) => {
      // Only CONFIRMED assignments remove operational gaps. Proposals and
      // employee acceptances are contingent until a manager confirms them.
      const assignments = (state.shiftAssignments ?? []).filter((a) => a.shiftId === shift.id && a.status === "confirmed");
      const coverage = computeCoverage(shift, assignments);
      return { shift, ...coverage };
    });
}

/**
 * Deduplicated gap queue. Keys bind demand revision + exact interval +
 * headcount, so the same gap never alerts twice, while any demand change
 * produces a fresh key. Derived from live records — no stored counters.
 */
export function gapQueue(state: DemoState, orgId: string) {
  return shiftGaps(state, orgId).flatMap(({ shift, gaps }) =>
    gaps.map((g) => ({
      key: `${shift.id}@r${shift.revision}:${g.startsAt}..${g.endsAt}:x${g.missing}`,
      shiftId: shift.id, roleTitle: shift.roleTitle, workplaceLabel: shift.workplaceLabel, timezone: shift.timezone,
      startsAt: g.startsAt, endsAt: g.endsAt, missing: g.missing,
    })),
  );
}

/** Queue one in-app manager alert per NEW gap key (delivery stays honestly in_app_only — no provider is configured). */
export function queueGapAlerts(state: DemoState, orgId: string) {
  wf(state);
  const seen = new Set((state.outboxEvents ?? []).map((e) => e.summary));
  for (const g of gapQueue(state, orgId)) {
    const tag = `[gap:${g.key}]`;
    if ([...seen].some((s) => s.includes(tag))) continue;
    outbox(orgId, "roster.gap_open", `${tag} ${g.missing} more ${g.roleTitle} needed at ${g.workplaceLabel} (${g.startsAt}). Review cover in Roster.`);
  }
}

export function internalOptions(state: DemoState, shift: ShiftDemand): InternalOption[] {
  wf(state);
  const assignments = (state.shiftAssignments ?? []).filter((a) => a.orgId === shift.orgId);
  return (state.employees ?? []).filter((e) => e.orgId === shift.orgId).map((e) => internalOption(e, shift, assignments));
}

export function readinessFor(state: DemoState, employee: Employee): PayrollReadinessSnapshot {
  wf(state);
  const contract = (state.contracts ?? []).filter((c) => c.employeeId === employee.id || (c.offerId && state.offers?.some((o) => o.id === c.offerId && o.id === employee.sourceOfferId))).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const profile = (state.payrollProfiles ?? []).find((p) => p.employeeId === employee.id);
  const tasks = (state.onboardingTasks ?? []).filter((t) => t.employeeId === employee.id);
  const onboardingReviewed = tasks.length > 0 && tasks.every((t) => t.status === "reviewed");
  const handoff = (state.payrollHandoffs ?? []).filter((h) => h.employeeId === employee.id).sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt))[0];
  return computeReadiness({
    employee,
    contract,
    profile,
    rule: SYNTHETIC_RULE_PACK,
    onboardingReviewed,
    handoffFingerprint: handoff?.fingerprint,
    payDate: new Date().toISOString().slice(0, 10),
  });
}

export function outbox(orgId: string, type: string, summary: string) {
  const state = db();
  wf(state);
  state.outboxEvents!.unshift({ id: newId("out"), orgId, type, summary, delivery: "blocked_no_provider", attempts: 0, createdAt: new Date().toISOString() });
}

/** Shared onboarding checklist used by both accepted offers and accepted employment invitations. */
export const ONBOARDING_TASK_DEFS = [
  ["identity_contact", "Legal identity and contact details"], ["emergency_contact", "Emergency contact"], ["work_rights", "Work-rights evidence"],
  ["credentials", "Role-required credentials"], ["employment_terms", "Employment terms confirmed"], ["payroll_setup", "Payroll setup (status only in demo)"],
] as const;

/** Seeds the onboarding checklist + status-only payroll profile for a newly created employee. */
export function seedOnboarding(state: DemoState, employee: { id: string; orgId: string }, provenance: string) {
  const s = wf(state);
  const at = new Date().toISOString();
  for (const [kind, label] of ONBOARDING_TASK_DEFS) s.onboardingTasks!.push({ id: newId("tsk"), orgId: employee.orgId, employeeId: employee.id, kind, label, status: "not_started", provenance, updatedAt: at });
  s.payrollProfiles!.push({ id: newId("ppr"), orgId: employee.orgId, employeeId: employee.id, taxDeclarationStatus: "missing", bankStatus: "missing", superStatus: "missing", updatedAt: at, version: 1 });
}

export function workforceAudit(orgId: string, actorId: string, action: string, targetId: string, detail: string) {
  audit({ orgId, actorId, action, targetType: "workforce", targetId, detail });
}

export { notify };
