"use server";

import { revalidatePath } from "next/cache";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";
import { run, UserFacingError, type ActionResult } from "./result";
import type { PayrollScope } from "@/lib/workforce/manage-workspace";

export async function updatePayrollScope(scope: PayrollScope): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (!ctx.can("payroll:manage_data") && !ctx.can("settings:manage")) {
      throw new UserFacingError("Your role cannot change payroll settings.");
    }
    if (scope !== "company" && scope !== "workspace") throw new UserFacingError("Choose company-wide or per workspace.");

    if (dataMode() === "demo") {
      const org = db().organisations.find((item) => item.id === ctx.org.id);
      if (!org) throw new UserFacingError("Organisation not found.");
      org.settings.payrollScope = scope;
      commit();
    } else {
      const sb = serviceClient();
      const next = { ...(ctx.org.settings ?? {}), payrollScope: scope };
      const { error } = await sb.from("organisations").update({ settings: next }).eq("id", ctx.org.id);
      if (error) throw new UserFacingError("Could not save payroll scope.");
    }
    revalidatePath("/employer/payroll", "layout");
    return undefined;
  });
}
