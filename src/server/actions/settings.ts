"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { env } from "@/config/env";
import type { PipelineStage, Workplace } from "@/lib/domain/types";
import { requireSensitive } from "@/server/auth/passcode";
import { commit, db, resetDemoState } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { SUPPORTED_CURRENCIES } from "@/lib/domain/currencies";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

const SettingsInput = z.object({
  name: z.string().trim().min(2, "Organisation name is too short.").max(80),
  timezone: z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz) || tz === "UTC", "Unknown time zone."),
  defaultCurrency: z.enum(SUPPORTED_CURRENCIES),
  clarificationAutopilot: z.boolean(),
  clarificationResponseDays: z.number().int().min(1).max(14),
  sensitiveStages: z.array(z.string()),
});

export type OrgSettingsInput = z.infer<typeof SettingsInput>;

export async function updateOrgSettings(input: OrgSettingsInput): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireSensitive("settings:manage");
    const data = SettingsInput.parse(input);
    const org = db().organisations.find((o) => o.id === ctx.org.id)!;
    const known = new Set(org.settings.pipelineStages.map((s) => s.id));
    const sensitive = new Set(data.sensitiveStages.filter((s) => known.has(s as PipelineStage)));
    // Offer and hired always need recruiter-level permission.
    sensitive.add("offer");
    sensitive.add("hired");

    const changes: string[] = [];
    if (org.name !== data.name) changes.push("name");
    if (org.settings.timezone !== data.timezone) changes.push("timezone");
    if (org.settings.defaultCurrency !== data.defaultCurrency) changes.push("currency");
    if (org.settings.clarificationAutopilot !== data.clarificationAutopilot) changes.push(`autopilot ${data.clarificationAutopilot ? "on" : "off"}`);
    if (org.settings.clarificationResponseDays !== data.clarificationResponseDays) changes.push("response window");

    org.name = data.name;
    org.settings.timezone = data.timezone;
    org.settings.defaultCurrency = data.defaultCurrency;
    org.settings.clarificationAutopilot = data.clarificationAutopilot;
    org.settings.clarificationResponseDays = data.clarificationResponseDays;
    org.settings.pipelineStages = org.settings.pipelineStages.map((s) => ({ ...s, sensitive: sensitive.has(s.id) }));

    audit({ orgId: org.id, actorId: ctx.user.id, action: "org.settings_updated", targetType: "organisation", targetId: org.id, detail: changes.join(", ") || "pipeline permissions" });
    commit();
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

/** Restores the seeded demo data. Demo data mode only, owners only. */
export async function resetDemoData(): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireSensitive("settings:manage");
    if (env.APP_DATA_MODE !== "demo") throw new UserFacingError("Resetting is only available in demo data mode.");
    if (ctx.member.role !== "owner" || !ctx.org.isDemo) throw new UserFacingError("Only the owner of a demo organisation can reset demo data.");
    resetDemoState();
    revalidatePath("/", "layout");
    return undefined;
  });
}

const WorkplaceLabel = z.string().trim().min(2, "Location name is too short.").max(80);

/** Create a store / branch location for the organisation. */
export async function createOrgWorkplace(input: { label: string }): Promise<ActionResult<{ workplace: Workplace }>> {
  return run(async () => {
    const ctx = await requireSensitive("settings:manage");
    const label = WorkplaceLabel.parse(input.label);
    const org = db().organisations.find((o) => o.id === ctx.org.id)!;
    org.workplaces ??= [];
    if (org.workplaces.some((w) => w.label.toLowerCase() === label.toLowerCase())) {
      throw new UserFacingError("A location with that name already exists.");
    }
    const workplace: Workplace = { id: newId("wp"), label };
    org.workplaces.push(workplace);
    audit({ orgId: org.id, actorId: ctx.user.id, action: "org.workplace_created", targetType: "organisation", targetId: org.id, detail: label });
    commit();
    revalidatePath("/employer", "layout");
    revalidatePath("/employer/settings");
    revalidatePath("/employer/employees");
    revalidatePath("/employer/roster");
    return { workplace };
  });
}

/** Rename an existing store / branch location. */
export async function updateOrgWorkplace(input: { id: string; label: string }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireSensitive("settings:manage");
    const label = WorkplaceLabel.parse(input.label);
    const org = db().organisations.find((o) => o.id === ctx.org.id)!;
    const wp = (org.workplaces ?? []).find((w) => w.id === input.id);
    if (!wp) throw new UserFacingError("Location not found.");
    if ((org.workplaces ?? []).some((w) => w.id !== input.id && w.label.toLowerCase() === label.toLowerCase())) {
      throw new UserFacingError("A location with that name already exists.");
    }
    wp.label = label;
    audit({ orgId: org.id, actorId: ctx.user.id, action: "org.workplace_updated", targetType: "organisation", targetId: org.id, detail: `${input.id} → ${label}` });
    commit();
    revalidatePath("/employer", "layout");
    revalidatePath("/employer/settings");
    revalidatePath("/employer/employees");
    revalidatePath("/employer/roster");
  });
}
