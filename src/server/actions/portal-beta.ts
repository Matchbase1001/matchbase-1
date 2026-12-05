"use server";

import { revalidatePath } from "next/cache";
import { requirePortalAdmin } from "@/server/auth/session";
import { setBetaMode } from "@/server/beta/mode";
import { dataMode } from "@/server/db/mode";
import { commit } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { run, UserFacingError, type ActionResult } from "./result";

export async function setPortalBetaMode(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await requirePortalAdmin();
    if (dataMode() !== "demo") throw new UserFacingError("Beta mode is stored with the local Matchbase records. A Supabase setting for it has not been added.");
    const on = form.get("enabled") === "yes";
    setBetaMode(on);
    audit({
      actorId: admin.id,
      action: on ? "platform.beta_enabled" : "platform.beta_disabled",
      targetType: "platform",
      targetId: "beta",
      detail: on ? "Private beta on" : "Private beta off",
    });
    commit();
    revalidatePath("/", "layout");
    return undefined;
  });
}
