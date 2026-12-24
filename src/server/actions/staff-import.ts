"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Employee } from "@/lib/domain/workforce";
import { parseStaffImport, type PayrollProviderId, type StaffImportProblem } from "@/lib/workforce/staff-import";
import { requireEmployer } from "@/server/auth/session";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { createSupabaseWorkforceRepo } from "@/server/db/supabase-workforce-repo";
import { commit } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

export interface StaffImportPreviewRow {
  line: number;
  fullName: string;
  email: string;
  roleTitle: string;
  employmentType: string;
  location?: string;
  payrollIds: Partial<Record<PayrollProviderId, string>>;
  action: "create" | "update";
}

export interface StaffImportResult {
  rows: StaffImportPreviewRow[];
  problems: StaffImportProblem[];
  ignoredColumns: string[];
  created: number;
  updated: number;
  applied: boolean;
}

const Input = z.object({
  csv: z.string().min(1, "Choose a file first.").max(5_000_000, "That file is too big. Split it into smaller files."),
  apply: z.boolean(),
});

/**
 * Preview (apply: false) or import (apply: true) a staff list.
 * People are matched on email: a known email updates that person (payroll IDs
 * and location are added, nothing is removed); a new email adds them. New
 * records are linked to the person's account the first time they sign in with
 * that email, after which they can clock in.
 */
export async function importStaffList(input: z.input<typeof Input>): Promise<ActionResult<StaffImportResult>> {
  return run(async () => {
    const ctx = await requireEmployer("employees:edit");
    const v = Input.parse(input);
    const parsed = parseStaffImport(v.csv);
    const problems = [...parsed.problems];

    const workplaces = ctx.org.workplaces ?? [];
    const byLabel = new Map(workplaces.map((w) => [w.label.trim().toLowerCase(), w.id]));
    // A single location is used for everyone when the file doesn't say.
    const onlyWorkplace = workplaces.length === 1 ? workplaces[0]!.id : undefined;

    const live = dataMode() !== "demo";
    // Writes run with the service role after the permission check above, so a
    // 300-person import is not slowed by row-level policy checks on every row.
    const repo = live ? createSupabaseWorkforceRepo({ useServiceRole: true }) : getWorkforceRepo();
    const existing = await repo.listEmployees(ctx.org.id);
    const byEmail = new Map(existing.map((e) => [e.email.trim().toLowerCase(), e]));

    const preview: StaffImportPreviewRow[] = [];
    const writes: Employee[] = [];
    const at = new Date().toISOString();
    for (const row of parsed.rows) {
      let workplaceId: string | undefined;
      if (row.locationLabel) {
        workplaceId = byLabel.get(row.locationLabel.toLowerCase());
        if (!workplaceId) {
          problems.push({ line: row.line, message: `Location "${row.locationLabel}" doesn't exist. Add it under Details → Store locations, or fix the spelling.` });
          continue;
        }
      } else workplaceId = onlyWorkplace;

      const found = byEmail.get(row.email);
      if (found && (found.status === "ended" || found.status === "inactive")) {
        problems.push({ line: row.line, message: `${row.email} belongs to someone whose employment has ended. Rehire them from their profile.` });
        continue;
      }
      preview.push({
        line: row.line,
        fullName: row.fullName,
        email: row.email,
        roleTitle: row.roleTitle || found?.roleTitle || "Team member",
        employmentType: row.employmentType,
        location: workplaces.find((w) => w.id === workplaceId)?.label,
        payrollIds: row.payrollIds,
        action: found ? "update" : "create",
      });
      if (!v.apply) continue;

      if (found) {
        writes.push({
          ...found,
          roleTitle: row.roleTitle || found.roleTitle,
          workplaceIds: workplaceId && !found.workplaceIds.includes(workplaceId) ? [...found.workplaceIds, workplaceId] : found.workplaceIds,
          payrollIds: { ...(found.payrollIds ?? {}), ...row.payrollIds },
          ...withWeeklyHours(found, row, at),
          version: (found.version ?? 1) + 1,
          updatedAt: at,
        });
      } else {
        writes.push({
          id: newId("emp"),
          orgId: ctx.org.id,
          fullName: row.fullName,
          email: row.email,
          workplaceIds: workplaceId ? [workplaceId] : [],
          roleTitle: row.roleTitle || "Team member",
          skills: [],
          qualifications: [],
          employmentTypes: [row.employmentType],
          startDate: row.startDate ?? at.slice(0, 10),
          status: "active",
          leave: [],
          payrollIds: row.payrollIds,
          ...withWeeklyHours(undefined, row, at),
          claimByEmail: true,
          version: 1,
          createdAt: at,
          updatedAt: at,
          addedByName: ctx.user.name,
        } as Employee);
      }
    }

    if (v.apply && problems.length) {
      throw new UserFacingError(`Fix the ${problems.length} problem${problems.length === 1 ? "" : "s"} in the file first. Nothing was imported.`);
    }

    let created = 0;
    let updated = 0;
    if (v.apply && writes.length) {
      // Small parallel batches: quick for hundreds of rows, gentle on the database.
      for (let i = 0; i < writes.length; i += 10) {
        const batch = writes.slice(i, i + 10);
        await Promise.all(
          batch.map((e) => {
            const prior = byEmail.get(e.email.toLowerCase());
            return repo.upsertEmployee(e, prior ? { expectedVersion: prior.version } : undefined);
          }),
        );
      }
      created = preview.filter((r) => r.action === "create").length;
      updated = preview.length - created;
      if (!live) commit();
      audit({
        orgId: ctx.org.id,
        actorId: ctx.user.id,
        action: "employees.imported",
        targetType: "organisation",
        targetId: ctx.org.id,
        detail: `${created} added, ${updated} updated`,
      });
      revalidatePath("/employer/employees");
      revalidatePath("/employer/time");
    }

    return {
      rows: preview,
      problems: problems.sort((a, b) => a.line - b.line),
      ignoredColumns: parsed.ignored,
      created,
      updated,
      applied: v.apply,
    };
  });
}

/** Weekly minimum and maximum from the file. Blank cells keep what is already saved. */
function withWeeklyHours(found: Employee | undefined, row: { minWeeklyHours?: number; maxWeeklyHours?: number }, at: string): Partial<Employee> {
  const out: Partial<Employee> = {};
  if (row.minWeeklyHours != null) {
    out.conditions = { ...(found?.conditions ?? { effectiveFrom: at.slice(0, 10) }), contractedMinHoursPerWeek: row.minWeeklyHours };
  }
  if (row.maxWeeklyHours != null) out.maxWeeklyHours = row.maxWeeklyHours;
  return out;
}
