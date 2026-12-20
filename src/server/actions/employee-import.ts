"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Employee, EmployeeImportBatch, EmployeeImportRowResult as StoredRowResult } from "@/lib/domain/workforce";
import type { EmploymentType } from "@/lib/domain/types";
import {
  employeeImportReadyForCommit,
  MAX_EMPLOYEE_IMPORT_ROWS,
  validateEmployeeRows,
  type EmployeeColumnMapping,
  type ExistingEmployeeIndex,
} from "@/lib/workforce/employee-csv";
import type { Permission } from "@/lib/access/permissions";
import { requireEmployer } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { findOpenEmployment, seedOnboarding, wf, workforceAudit } from "@/server/services/workforce";
import { newId } from "@/server/util/ids";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}

const now = () => new Date().toISOString();

function assertImportPermission(ctx: { can: (p: Permission) => boolean }) {
  if (!ctx.can("employees:edit") && !ctx.can("import:run")) {
    throw new UserFacingError("Employee CSV import requires employees:edit or import:run.");
  }
}

function buildIndex(orgId: string): ExistingEmployeeIndex {
  const state = wf(db());
  const byEmail = new Map<string, string>();
  const byUserId = new Map<string, string>();
  for (const e of state.employees ?? []) {
    if (e.orgId !== orgId || e.status === "ended") continue;
    const email = e.email.trim().toLowerCase();
    if (email) byEmail.set(email, e.id);
    if (e.userId) byUserId.set(e.userId, e.id);
  }
  const emailToUserId = new Map<string, string>();
  for (const u of state.users) {
    emailToUserId.set(u.email.trim().toLowerCase(), u.id);
  }
  return { byEmail, byUserId, emailToUserId };
}

function sanitiseRows(rows: Record<string, string>[]): Record<string, string>[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [String(k).slice(0, 80), String(v ?? "").slice(0, 2000)])));
}

const mappingSchema = z.record(z.string(), z.string().optional());

const previewSchema = z.object({
  rows: z.array(z.record(z.string(), z.string())).min(1).max(MAX_EMPLOYEE_IMPORT_ROWS),
  mapping: mappingSchema,
  updateExisting: z.boolean().default(false),
  fileName: z.string().trim().max(120).default("employees.csv"),
});

export async function previewEmployeeCsvImport(
  input: z.infer<typeof previewSchema>,
): Promise<
  ActionResult<{
    results: ReturnType<typeof validateEmployeeRows>;
    createCount: number;
    updateCount: number;
    errorCount: number;
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer();
    assertImportPermission(ctx);
    const parsed = previewSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the import file.");
    const rows = sanitiseRows(parsed.data.rows);
    const mapping = parsed.data.mapping as EmployeeColumnMapping;
    const results = validateEmployeeRows(rows, mapping, buildIndex(ctx.org.id), {
      updateExisting: parsed.data.updateExisting,
    });
    return {
      results,
      createCount: results.filter((r) => r.ok && r.policy === "create").length,
      updateCount: results.filter((r) => r.ok && r.policy === "update").length,
      errorCount: results.filter((r) => !r.ok).length,
    };
  });
}

const commitSchema = previewSchema.extend({
  mode: z.enum(["all_or_nothing", "per_row"]).default("all_or_nothing"),
});

function resolveWorkplaceIds(org: { workplaces?: { id: string; label: string }[] }, label?: string): string[] {
  const workplaces = org.workplaces ?? [];
  if (!workplaces.length) return [];
  if (!label) return [workplaces[0]!.id];
  const hit = workplaces.find((w) => w.label.toLowerCase() === label.toLowerCase() || w.id === label);
  return hit ? [hit.id] : [workplaces[0]!.id];
}

function applyCreate(
  orgId: string,
  actorName: string,
  data: {
    fullName: string;
    email: string;
    roleTitle?: string;
    mobile?: string;
    employmentType?: EmploymentType;
    startDate?: string;
    workplace?: string;
  },
  workplaceIds: string[],
): Employee {
  const state = wf();
  const emailNorm = data.email.trim().toLowerCase();
  const linkedUser = state.users.find((u) => u.email.trim().toLowerCase() === emailNorm);
  const linkedCandidate = state.candidates.find((c) => (c.email ?? "").trim().toLowerCase() === emailNorm);
  const at = now();
  const employee: Employee = {
    id: newId("emp"),
    orgId,
    userId: linkedUser?.id ?? linkedCandidate?.userId,
    candidateId: linkedCandidate?.id,
    fullName: data.fullName,
    email: data.email.trim(),
    mobile: data.mobile,
    workplaceIds,
    roleTitle: data.roleTitle || "Team member",
    skills: [],
    qualifications: [],
    employmentTypes: data.employmentType ? [data.employmentType] : ["casual"],
    startDate: data.startDate ?? at.slice(0, 10),
    status: "onboarding",
    leave: [],
    addedByName: actorName,
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  // Never set teamAccess / oversight from CSV — elevated access stays manual.
  state.employees!.unshift(employee);
  seedOnboarding(state, employee, "created via employee CSV import");
  return employee;
}

function applyUpdate(
  employee: Employee,
  data: {
    fullName: string;
    roleTitle?: string;
    mobile?: string;
    employmentType?: EmploymentType;
    startDate?: string;
    workplace?: string;
  },
  workplaceIds: string[],
) {
  employee.fullName = data.fullName;
  if (data.roleTitle) employee.roleTitle = data.roleTitle;
  if (data.mobile !== undefined) employee.mobile = data.mobile;
  if (data.employmentType) employee.employmentTypes = [data.employmentType];
  if (data.startDate) employee.startDate = data.startDate;
  if (data.workplace) employee.workplaceIds = workplaceIds;
  employee.updatedAt = now();
  employee.version++;
}

export async function commitEmployeeCsvImport(
  input: z.infer<typeof commitSchema>,
): Promise<
  ActionResult<{
    batchId: string;
    created: number;
    updated: number;
    skipped: number;
    errors: number;
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer();
    assertImportPermission(ctx);
    const parsed = commitSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the import file.");
    const rows = sanitiseRows(parsed.data.rows);
    if (rows.length > MAX_EMPLOYEE_IMPORT_ROWS) {
      throw new UserFacingError(`Import at most ${MAX_EMPLOYEE_IMPORT_ROWS.toLocaleString("en")} rows at a time.`);
    }
    const mapping = parsed.data.mapping as EmployeeColumnMapping;
    const updateExisting = parsed.data.updateExisting;
    const mode = parsed.data.mode;
    const results = validateEmployeeRows(rows, mapping, buildIndex(ctx.org.id), { updateExisting });
    const gate = employeeImportReadyForCommit(results, mode);
    if (!gate.ready) throw new UserFacingError(gate.reason ?? "Import is not ready.");

    const state = wf();
    state.employees ??= [];
    state.employeeImportBatches ??= [];
    const at = now();
    const stored: StoredRowResult[] = [];
    let created = 0;
    let updated = 0;
    let skipped = 0;
    let errors = 0;

    const actionable = results.filter((r) => r.ok && r.data);
    // Snapshot for all-or-nothing rollback of newly created ids only.
    const createdIds: string[] = [];

    try {
      for (const r of results) {
        if (!r.ok || !r.data) {
          if (mode === "per_row") {
            errors++;
            stored.push({ row: r.row, email: r.data?.email, action: "error", message: r.errors.join("; ") });
            continue;
          }
          // all_or_nothing already gated
          continue;
        }
        const workplaceIds = resolveWorkplaceIds(ctx.org, r.data.workplace);
        if (r.policy === "update" && r.existingEmployeeId) {
          const emp = state.employees.find((e) => e.id === r.existingEmployeeId && e.orgId === ctx.org.id);
          if (!emp) {
            if (mode === "all_or_nothing") throw new UserFacingError(`Row ${r.row}: employee disappeared during import.`);
            errors++;
            stored.push({ row: r.row, email: r.data.email, action: "error", message: "Employee not found" });
            continue;
          }
          applyUpdate(emp, r.data, workplaceIds);
          updated++;
          stored.push({ row: r.row, email: r.data.email, action: "updated", employeeId: emp.id });
          continue;
        }
        // Guard race: another create may have landed.
        const race = findOpenEmployment(state, ctx.org.id, { email: r.data.email });
        if (race) {
          if (updateExisting) {
            applyUpdate(race, r.data, workplaceIds);
            updated++;
            stored.push({ row: r.row, email: r.data.email, action: "updated", employeeId: race.id });
          } else if (mode === "all_or_nothing") {
            throw new UserFacingError(`Row ${r.row}: ${r.data.email} is already on your team.`);
          } else {
            skipped++;
            stored.push({ row: r.row, email: r.data.email, action: "skipped", message: "Already on team", employeeId: race.id });
          }
          continue;
        }
        const employee = applyCreate(ctx.org.id, ctx.user.name, r.data, workplaceIds);
        createdIds.push(employee.id);
        created++;
        stored.push({ row: r.row, email: r.data.email, action: "created", employeeId: employee.id });
      }
    } catch (err) {
      // Roll back creates for all-or-nothing failures mid-batch.
      if (mode === "all_or_nothing" && createdIds.length) {
        state.employees = state.employees.filter((e) => !createdIds.includes(e.id));
        state.onboardingTasks = (state.onboardingTasks ?? []).filter((t) => !createdIds.includes(t.employeeId));
      }
      throw err instanceof UserFacingError ? err : new UserFacingError("Import failed and was rolled back.");
    }

    if (mode === "all_or_nothing" && actionable.length !== created + updated) {
      // Should not happen after gate; safety net.
      state.employees = state.employees.filter((e) => !createdIds.includes(e.id));
      throw new UserFacingError("Import did not complete cleanly and was rolled back.");
    }

    const batch: EmployeeImportBatch = {
      id: newId("eimp"),
      orgId: ctx.org.id,
      fileName: parsed.data.fileName.slice(0, 120),
      status: errors ? "committed" : "committed",
      mode,
      updateExisting,
      totalRows: rows.length,
      createdRows: created,
      updatedRows: updated,
      skippedRows: skipped,
      errorRows: errors,
      results: stored,
      createdBy: ctx.user.id,
      createdAt: at,
      committedAt: at,
    };
    state.employeeImportBatches.unshift(batch);
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      "employee.csv_import",
      batch.id,
      `${created} created, ${updated} updated, ${skipped} skipped, ${errors} errors from ${batch.fileName}`,
    );
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/employer/payroll/employees");
    return { batchId: batch.id, created, updated, skipped, errors };
  });
}
