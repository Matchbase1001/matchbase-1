"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Timesheet } from "@/lib/domain/workforce";
import { requireEmployer } from "@/server/auth/session";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { createSupabaseWorkforceRepo } from "@/server/db/supabase-workforce-repo";
import { commit } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { run, UserFacingError, type ActionResult } from "./result";

const Ids = z.object({ ids: z.array(z.string().min(1)).min(1, "Choose at least one timesheet.").max(1000) });
const Return = z.object({ id: z.string().min(1), reason: z.string().trim().min(3, "Say what needs fixing.").max(300) });

function repoFor() {
  // The permission is checked first; writes then use the service role so a
  // bulk approval of hundreds of rows doesn't hit per-row policy checks.
  return dataMode() === "demo" ? getWorkforceRepo() : createSupabaseWorkforceRepo({ useServiceRole: true });
}

function revalidate() {
  revalidatePath("/employer/time/review");
  revalidatePath("/employer/time/export");
  revalidatePath("/employer/payroll/timesheets");
  revalidatePath("/candidate/employee");
}

/**
 * Approve submitted timesheets in bulk. Each one is checked again on the
 * server (still submitted, same organisation, not your own) and saved only if
 * nobody changed it since it was loaded.
 */
export async function approveTimesheets(input: z.input<typeof Ids>): Promise<ActionResult<{ approved: number; skipped: { id: string; reason: string }[] }>> {
  return run(async () => {
    const ctx = await requireEmployer("timesheets:approve");
    const { ids } = Ids.parse(input);
    const repo = repoFor();
    const at = new Date().toISOString();
    const skipped: { id: string; reason: string }[] = [];
    let approved = 0;
    for (let i = 0; i < ids.length; i += 10) {
      await Promise.all(
        ids.slice(i, i + 10).map(async (id) => {
          const ts = await repo.getTimesheet(ctx.org.id, id);
          if (!ts) return skipped.push({ id, reason: "Not found" });
          if (ts.status !== "submitted") return skipped.push({ id, reason: `Already ${ts.status}` });
          if (ts.submittedBy === ctx.user.id) return skipped.push({ id, reason: "You can't approve your own timesheet" });
          const next: Timesheet = {
            ...ts,
            status: "approved",
            approvedBy: ctx.user.id,
            returnReason: undefined,
            revision: (ts.revision ?? 1) + 1,
            version: ts.version + 1,
            updatedAt: at,
          };
          try {
            await repo.upsertTimesheet(next, { expectedVersion: ts.version });
            approved++;
          } catch {
            skipped.push({ id, reason: "Changed while you were reviewing. Reload and try again." });
          }
        }),
      );
    }
    if (dataMode() === "demo") commit();
    if (approved) {
      audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "timesheet.bulk_approved", targetType: "workforce", targetId: ctx.org.id, detail: `${approved} approved` });
    }
    revalidate();
    return { approved, skipped };
  });
}

/** Send one timesheet back to the person with what needs fixing. */
export async function returnTimesheetForFix(input: z.input<typeof Return>): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("timesheets:approve");
    const v = Return.parse(input);
    const repo = repoFor();
    const ts = await repo.getTimesheet(ctx.org.id, v.id);
    if (!ts) throw new UserFacingError("Timesheet not found.");
    if (ts.status !== "submitted" && ts.status !== "approved") throw new UserFacingError("Only a submitted or approved timesheet can be sent back.");
    if (ts.consumedByPayRunId) throw new UserFacingError("This timesheet is already in a pay run. Correct it in payroll instead.");
    await repo.upsertTimesheet(
      {
        ...ts,
        status: "returned",
        returnReason: v.reason,
        revision: (ts.revision ?? 1) + 1,
        version: ts.version + 1,
        updatedAt: new Date().toISOString(),
      },
      { expectedVersion: ts.version },
    );
    if (dataMode() === "demo") commit();
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "timesheet.returned", targetType: "workforce", targetId: ts.id, detail: v.reason });
    revalidate();
  });
}
