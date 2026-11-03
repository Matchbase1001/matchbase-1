"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  applyPayrollOrgSettings,
  type PayrollOrgSettingsPatch,
} from "@/lib/payroll/settings-defaults";
import { AuthorizationError, requireEmployer } from "@/server/auth/session";
import { audit } from "@/server/services/audit";
import { commit, db } from "@/server/demo/store";
import { run, UserFacingError, type ActionResult } from "./result";

const PatchSchema = z
  .object({
    bankAccount: z.string().optional(),
    payg: z.string().optional(),
    wagesExpense: z.string().optional(),
    wagesPayable: z.string().optional(),
    superLiability: z.string().optional(),
    superExpense: z.string().optional(),
    employeeGroups: z.string().optional(),
    timesheetCategories: z.string().optional(),
    showAnnualSalary: z.boolean().optional(),
    showEmploymentBasis: z.boolean().optional(),
    helpBannerHidden: z.boolean().optional(),
    setupBannerHidden: z.boolean().optional(),
  })
  .strict();

async function requirePayrollSettingsAccess() {
  const ctx = await requireEmployer();
  if (!ctx.can("payroll:manage_data") && !ctx.can("settings:manage")) {
    throw new AuthorizationError(
      "Your access doesn't include permission to manage payroll settings (payroll:manage_data or settings:manage).",
    );
  }
  return ctx;
}

/** Persists organisation payroll settings into the demo store. */
export async function updatePayrollOrgSettings(
  input: PayrollOrgSettingsPatch,
): Promise<ActionResult<{ changedKeys: string[] }>> {
  return run(async () => {
    const ctx = await requirePayrollSettingsAccess();
    const parsed = PatchSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Invalid payroll settings.");

    const org = db().organisations.find((o) => o.id === ctx.org.id);
    if (!org) throw new UserFacingError("Organisation not found.");

    let result: { settings: ReturnType<typeof applyPayrollOrgSettings>["settings"]; changedKeys: string[] };
    try {
      result = applyPayrollOrgSettings({
        current: org.settings.payroll,
        patch: parsed.data,
        at: new Date().toISOString(),
        byUserId: ctx.user.id,
        byName: ctx.user.name,
      });
    } catch (err) {
      throw new UserFacingError(err instanceof Error ? err.message : "Invalid payroll settings.");
    }

    if (!result.changedKeys.length) {
      return { changedKeys: [] };
    }

    org.settings.payroll = result.settings;
    audit({
      orgId: org.id,
      actorId: ctx.user.id,
      action: "payroll.org_settings_updated",
      targetType: "organisation",
      targetId: org.id,
      detail: result.changedKeys.join(", "),
    });
    commit();
    revalidatePath("/employer/payroll/settings");
    revalidatePath("/employer/payroll");
    return { changedKeys: result.changedKeys };
  });
}
