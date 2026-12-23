"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import type { Workplace } from "@/lib/domain/types";
import { WORKPLACE_INDUSTRIES } from "@/lib/workforce/industry-awards";
import { MANAGE_WORKSPACE_COOKIE, timezoneForLocation } from "@/lib/workforce/manage-workspace";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { userClient } from "@/server/supabase/clients";
import { newId } from "@/server/util/ids";
import { ensurePreviewDemoOverlay, persistPreviewDemoOverlay } from "@/server/demo/preview-overlay";
import { run, UserFacingError, type ActionResult } from "./result";

const INDUSTRY_IDS = WORKPLACE_INDUSTRIES.map((item) => item.id) as ["retail", "hospitality", "restaurants", "other"];

const WorkspaceInput = z.object({
  label: z.string().trim().min(2, "Workspace name is too short.").max(80),
  location: z.string().trim().min(2, "Add a city or suburb.").max(80),
  timezone: z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz) || tz === "UTC", "Unknown time zone."),
  industry: z.enum(INDUSTRY_IDS),
});

function revalidateWorkspacePaths() {
  revalidatePath("/employer", "layout");
  revalidatePath("/employer/teams");
  revalidatePath("/employer/employees");
  revalidatePath("/employer/roster");
  revalidatePath("/employer/details");
  revalidatePath("/employer/workspaces/new");
}

async function rememberWorkspace(id: string) {
  const jar = await cookies();
  jar.set(MANAGE_WORKSPACE_COOKIE, id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
}

export async function selectManageWorkspace(workplaceId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer();
    const workplace = (ctx.org.workplaces ?? []).find((item) => item.id === workplaceId);
    if (!workplace) throw new UserFacingError("That workspace is not on this company.");
    await rememberWorkspace(workplace.id);
    revalidateWorkspacePaths();
    return undefined;
  });
}

export async function createTeamsWorkspace(input: z.infer<typeof WorkspaceInput>): Promise<ActionResult<{ workplace: Workplace }>> {
  return run(async () => {
    await ensurePreviewDemoOverlay();
    const ctx = await requireEmployer();
    if (!ctx.can("settings:manage") && !ctx.can("employees:edit") && ctx.member.role !== "owner" && ctx.member.role !== "admin") {
      throw new UserFacingError("Your role cannot create a workspace.");
    }
    const parsed = WorkspaceInput.safeParse({
      ...input,
      timezone: input.timezone || timezoneForLocation(input.location),
    });
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the workspace details.");
    const workplace: Workplace = { id: newId("wp"), ...parsed.data };

    if (dataMode() === "demo") {
      const org = db().organisations.find((item) => item.id === ctx.org.id);
      if (!org) throw new UserFacingError("Organisation not found.");
      org.workplaces ??= [];
      if (org.workplaces.some((item) => item.label.toLowerCase() === workplace.label.toLowerCase())) {
        throw new UserFacingError("A workspace with that name already exists.");
      }
      org.workplaces.push(workplace);
      if (!org.settings.workplaceIndustryId) org.settings.workplaceIndustryId = workplace.industry;
      audit({ orgId: org.id, actorId: ctx.user.id, action: "org.workplace_created", targetType: "organisation", targetId: org.id, detail: workplace.label });
      commit();
      try {
        await persistPreviewDemoOverlay(db());
      } catch {
        throw new UserFacingError("Could not save the workspace. Try again.");
      }
    } else {
      const sb = await userClient();
      const { data: existing } = await sb.from("org_workplaces").select("id, label").eq("org_id", ctx.org.id);
      if ((existing ?? []).some((item) => String(item.label).toLowerCase() === workplace.label.toLowerCase())) {
        throw new UserFacingError("A workspace with that name already exists.");
      }
      const { error } = await sb.from("org_workplaces").insert({
        id: workplace.id,
        org_id: ctx.org.id,
        label: workplace.label,
        location: workplace.location,
        timezone: workplace.timezone,
        industry: workplace.industry,
      });
      if (error) throw new UserFacingError("Could not save the workspace. Try again.");
    }

    await rememberWorkspace(workplace.id);
    revalidateWorkspacePaths();
    return { workplace };
  });
}

export async function updateTeamsWorkspace(input: { id: string } & z.infer<typeof WorkspaceInput>): Promise<ActionResult<{ workplace: Workplace }>> {
  return run(async () => {
    const ctx = await requireEmployer("settings:manage");
    const parsed = WorkspaceInput.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the workspace details.");
    const workplace: Workplace = { id: input.id, ...parsed.data };

    if (dataMode() === "demo") {
      const org = db().organisations.find((item) => item.id === ctx.org.id);
      const current = org?.workplaces?.find((item) => item.id === input.id);
      if (!org || !current) throw new UserFacingError("Workspace not found.");
      if (org.workplaces!.some((item) => item.id !== input.id && item.label.toLowerCase() === workplace.label.toLowerCase())) {
        throw new UserFacingError("A workspace with that name already exists.");
      }
      Object.assign(current, parsed.data);
      audit({ orgId: org.id, actorId: ctx.user.id, action: "org.workplace_updated", targetType: "organisation", targetId: org.id, detail: workplace.label });
      commit();
    } else {
      const sb = await userClient();
      const { error } = await sb
        .from("org_workplaces")
        .update({
          label: workplace.label,
          location: workplace.location,
          timezone: workplace.timezone,
          industry: workplace.industry,
        })
        .eq("id", workplace.id)
        .eq("org_id", ctx.org.id);
      if (error) throw new UserFacingError("Could not update the workspace. Try again.");
    }

    revalidateWorkspacePaths();
    return { workplace };
  });
}
