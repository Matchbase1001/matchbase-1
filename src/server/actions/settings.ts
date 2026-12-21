"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DEFAULT_GEOFENCE_RADIUS_M, MAX_GEOFENCE_RADIUS_M, MIN_GEOFENCE_RADIUS_M, isValidCoordinate } from "@/lib/workforce/geofence";
import { env } from "@/config/env";
import type { PipelineStage, Workplace } from "@/lib/domain/types";
import { requireEmployer } from "@/server/auth/session";
import { commit, db, resetDemoState } from "@/server/demo/store";
import { dataMode } from "@/server/db/mode";
import { StorageError } from "@/server/db/errors";
import { userClient } from "@/server/supabase/clients";
import type { EmployerContext } from "@/server/auth/session";

const isLive = () => dataMode() !== "demo";

/** The organisation to edit: the stored demo record, or a copy of the signed-in member's live organisation. */
function editableOrg(ctx: EmployerContext) {
  return isLive() ? structuredClone(ctx.org) : db().organisations.find((o) => o.id === ctx.org.id)!;
}

async function liveWrite(what: string, op: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await op;
  if (error) throw new StorageError(`Could not ${what}: ${error.message}`, "unavailable");
}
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
    const ctx = await requireEmployer("settings:manage");
    const data = SettingsInput.parse(input);
    const org = editableOrg(ctx);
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

    if (isLive()) await liveWrite("save settings", (await userClient()).from("organisations").update({ name: org.name, settings: org.settings }).eq("id", org.id));
    else commit();
    audit({ orgId: org.id, actorId: ctx.user.id, action: "org.settings_updated", targetType: "organisation", targetId: org.id, detail: changes.join(", ") || "pipeline permissions" });
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

/** Restores the seeded demo data. Demo data mode only, owners only. */
export async function resetDemoData(): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("settings:manage");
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
    const ctx = await requireEmployer("settings:manage");
    const label = WorkplaceLabel.parse(input.label);
    const org = editableOrg(ctx);
    org.workplaces ??= [];
    if (org.workplaces.some((w) => w.label.toLowerCase() === label.toLowerCase())) {
      throw new UserFacingError("A location with that name already exists.");
    }
    let workplace: Workplace = { id: newId("wp"), label };
    if (isLive()) {
      const { data, error } = await (await userClient()).from("org_workplaces").insert({ org_id: org.id, label }).select("id, label").single();
      if (error) throw new StorageError(`Could not add the location: ${error.message}`, "unavailable");
      workplace = { id: String(data.id), label: String(data.label) };
    } else {
      org.workplaces.push(workplace);
      commit();
    }
    audit({ orgId: org.id, actorId: ctx.user.id, action: "org.workplace_created", targetType: "organisation", targetId: org.id, detail: label });
    revalidatePath("/employer", "layout");
    revalidatePath("/employer/details");
    revalidatePath("/employer/employees");
    revalidatePath("/employer/roster");
    return { workplace };
  });
}

const GeofenceInput = z.object({
  id: z.string().min(1),
  /** Clear the clock-in area when all three are null. */
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  radiusM: z.number().int().min(MIN_GEOFENCE_RADIUS_M).max(MAX_GEOFENCE_RADIUS_M).nullable(),
});

/**
 * Set (or clear) where staff may clock in for a location: a centre point and
 * a radius in metres. Clock in and clock out outside the circle are refused.
 */
export async function setOrgWorkplaceGeofence(input: z.input<typeof GeofenceInput>): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("settings:manage");
    const v = GeofenceInput.parse(input);
    const clearing = v.latitude === null && v.longitude === null;
    if (!clearing && !isValidCoordinate({ latitude: v.latitude ?? undefined, longitude: v.longitude ?? undefined })) {
      throw new UserFacingError("Enter a valid latitude and longitude for the venue.");
    }
    const org = editableOrg(ctx);
    const wp = (org.workplaces ?? []).find((w) => w.id === v.id);
    if (!wp) throw new UserFacingError("Location not found.");
    const next = clearing
      ? { latitude: undefined, longitude: undefined, geofenceRadiusM: undefined }
      : { latitude: v.latitude!, longitude: v.longitude!, geofenceRadiusM: v.radiusM ?? DEFAULT_GEOFENCE_RADIUS_M };
    Object.assign(wp, next);
    if (isLive()) {
      await liveWrite(
        "save the clock-in area",
        (await userClient())
          .from("org_workplaces")
          .update({ latitude: next.latitude ?? null, longitude: next.longitude ?? null, geofence_radius_m: next.geofenceRadiusM ?? null })
          .eq("id", wp.id)
          .eq("org_id", org.id),
      );
    } else commit();
    audit({
      orgId: org.id,
      actorId: ctx.user.id,
      action: clearing ? "org.workplace_geofence_cleared" : "org.workplace_geofence_set",
      targetType: "organisation",
      targetId: org.id,
      detail: clearing ? wp.label : `${wp.label}: ${next.latitude!.toFixed(5)}, ${next.longitude!.toFixed(5)} · ${next.geofenceRadiusM} m`,
    });
    revalidatePath("/employer", "layout");
    revalidatePath("/employer/details");
    revalidatePath("/candidate/employee");
  });
}

/** Rename an existing store / branch location. */
export async function updateOrgWorkplace(input: { id: string; label: string }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("settings:manage");
    const label = WorkplaceLabel.parse(input.label);
    const org = editableOrg(ctx);
    const wp = (org.workplaces ?? []).find((w) => w.id === input.id);
    if (!wp) throw new UserFacingError("Location not found.");
    if ((org.workplaces ?? []).some((w) => w.id !== input.id && w.label.toLowerCase() === label.toLowerCase())) {
      throw new UserFacingError("A location with that name already exists.");
    }
    wp.label = label;
    if (isLive()) await liveWrite("rename the location", (await userClient()).from("org_workplaces").update({ label }).eq("id", wp.id).eq("org_id", org.id));
    else commit();
    audit({ orgId: org.id, actorId: ctx.user.id, action: "org.workplace_updated", targetType: "organisation", targetId: org.id, detail: `${input.id} → ${label}` });
    revalidatePath("/employer", "layout");
    revalidatePath("/employer/details");
    revalidatePath("/employer/employees");
    revalidatePath("/employer/roster");
  });
}
