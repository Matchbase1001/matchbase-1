"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/server/auth/session";
import { saveBetaMode } from "@/server/beta/mode";
import { dataMode } from "@/server/db/mode";
import { commit } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { recordAuditEvent } from "@/server/services/notifications";
import { run, UserFacingError, type ActionResult } from "./result";

export async function setPortalBetaMode(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await requireAdmin();
    const on = form.get("enabled") === "yes";
    try {
      await saveBetaMode(on);
    } catch (err) {
      console.error("beta mode save failed", err instanceof Error ? err.message.slice(0, 200) : "unknown");
      throw new UserFacingError("Beta mode couldn't be saved. Try again.");
    }
    const entry = {
      actorId: admin.id,
      action: on ? "platform.beta_enabled" : "platform.beta_disabled",
      targetType: "platform",
      targetId: "beta",
      detail: on ? "Private beta on" : "Private beta off",
    };
    if (dataMode() === "supabase") {
      try {
        await recordAuditEvent(entry);
      } catch (err) {
        console.error("beta mode audit failed", err instanceof Error ? err.message.slice(0, 200) : "unknown");
      }
    } else {
      audit(entry);
      commit();
    }
    revalidatePath("/", "layout");
    return undefined;
  });
}
