"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { validateRequirements, type RequirementIssue } from "@/lib/jobs/schema";
import { simulate, type SimulationDiff } from "@/lib/simulator/simulate";
import type { Application, Candidate, HiringScenario, Job, Requirement } from "@/lib/domain/types";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { getOrgJob, listJobApplications } from "@/server/queries/hiring-data";
import { audit } from "@/server/services/audit";
import { evaluateOptions } from "@/server/services/matching";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import { updateRequirements } from "./jobs";

export type PreviewResult = ActionResult<
  Omit<SimulationDiff, "newlyMeeting" | "noLongerMeeting"> & {
    newlyMeeting: SimulationDiff["newlyMeeting"];
    noLongerMeeting: SimulationDiff["noLongerMeeting"];
    newlyMeetingTotal: number;
    noLongerMeetingTotal: number;
    durationMs: number;
  }
> & { issues?: RequirementIssue[] };

function mapScenario(row: Record<string, unknown>): HiringScenario {
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    jobId: String(row.job_id),
    name: String(row.name ?? ""),
    requirements: Array.isArray(row.requirements) ? (row.requirements as Requirement[]) : [],
    baseRequirementsVersion: Number(row.base_requirements_version ?? 0),
    createdBy: String(row.created_by ?? ""),
    createdAt: String(row.created_at ?? new Date(0).toISOString()),
    appliedAt: row.applied_at ? String(row.applied_at) : undefined,
  };
}

export async function listJobScenarios(orgId: string, jobId: string): Promise<HiringScenario[]> {
  if (dataMode() === "demo") {
    return db().hiringScenarios.filter((scenario) => scenario.orgId === orgId && scenario.jobId === jobId);
  }
  const sb = await userClient();
  const { data, error } = await sb.from("hiring_scenarios").select("*").eq("org_id", orgId).eq("job_id", jobId).order("created_at", { ascending: false });
  if (error) throw new UserFacingError("Saved scenarios could not be loaded.");
  return (data ?? []).map((row) => mapScenario(row as Record<string, unknown>));
}

async function loadScenarioJob(jobId: string): Promise<{ job: Job; applications: Application[]; names: Map<string, string> }> {
  const ctx = await requireEmployer();
  if (dataMode() === "demo") {
    const state = db();
    const job = assertJobAccess(
      ctx,
      state.jobs.find((j) => j.id === jobId),
    );
    return {
      job,
      applications: state.applications.filter((a) => a.jobId === job.id),
      names: new Map(state.candidates.map((c) => [c.id, c.fullName])),
    };
  }
  const job = await getOrgJob(ctx, jobId);
  const applications = await listJobApplications(ctx, job.id);
  const repo = getHiringRepo();
  const candidates = (await Promise.all([...new Set(applications.map((a) => a.candidateId))].map((id) => repo.getCandidate(id)))).filter((c): c is Candidate => !!c);
  return { job, applications, names: new Map(candidates.map((c) => [c.id, c.fullName])) };
}

/** Runs the scenario against current applicants without changing the job. */
export async function previewScenario(jobId: string, requirements: Requirement[], opts: { requireFeature?: boolean } = {}): Promise<PreviewResult> {
  const validated = validateRequirements(requirements);
  if (!validated.ok) return { ok: false, error: "Please fix the highlighted requirements.", issues: validated.issues };
  return run(async () => {
    const ctx = await requireEmployer(opts.requireFeature ? "scenarios:run" : "jobs:edit");
    if (opts.requireFeature && !ctx.hasFeature("what_if_simulator")) throw new UserFacingError("The What-if Simulator is included from the Business plan.");
    const { job, applications, names } = await loadScenarioJob(jobId);
    assertJobAccess(ctx, job);
    const applicants = applications
      .filter((a) => a.stage !== "closed")
      .map((a) => ({ applicationId: a.id, name: names.get(a.candidateId) ?? "Applicant", facts: a.facts }));
    const started = performance.now();
    const diff = simulate({ jobId: job.id, version: job.requirementsVersion, baseRequirements: job.requirements, scenarioRequirements: validated.value, applicants, opts: evaluateOptions(job) });
    return {
      ...diff,
      newlyMeeting: diff.newlyMeeting.slice(0, 25),
      noLongerMeeting: diff.noLongerMeeting.slice(0, 25),
      newlyMeetingTotal: diff.newlyMeeting.length,
      noLongerMeetingTotal: diff.noLongerMeeting.length,
      durationMs: Math.round(performance.now() - started),
    };
  });
}

export async function saveScenario(jobId: string, name: string, requirements: Requirement[]): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("scenarios:run");
    if (!ctx.hasFeature("what_if_simulator")) throw new UserFacingError("The What-if Simulator is included from the Business plan.");
    const { job } = await loadScenarioJob(jobId);
    assertJobAccess(ctx, job);
    const validated = validateRequirements(requirements);
    if (!validated.ok) throw new UserFacingError(validated.issues[0]?.message ?? "Invalid requirements.");
    const id = newId("hs");
    const scenarioName = z.string().trim().min(2, "Name the scenario.").max(80).parse(name);
    const createdAt = new Date().toISOString();
    if (dataMode() === "demo") {
      db().hiringScenarios.unshift({
        id,
        orgId: ctx.org.id,
        jobId: job.id,
        name: scenarioName,
        requirements: validated.value,
        baseRequirementsVersion: job.requirementsVersion,
        createdBy: ctx.user.id,
        createdAt,
      });
      commit();
    } else {
      const sb = await userClient();
      const { error } = await sb.from("hiring_scenarios").insert({
        id,
        org_id: ctx.org.id,
        job_id: job.id,
        name: scenarioName,
        requirements: validated.value,
        base_requirements_version: job.requirementsVersion,
        created_by: ctx.user.id,
        created_at: createdAt,
      });
      if (error) throw new UserFacingError("The scenario could not be saved.");
    }
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "scenario.saved", targetType: "job", targetId: job.id, detail: scenarioName });
    revalidatePath("/employer/simulator");
    return { id };
  });
}

/** Explicitly applies a saved scenario to the job (requires a separate permission). */
export async function applyScenario(scenarioId: string): Promise<ActionResult> {
  const ctx = await requireEmployer();
  if (!ctx.can("scenarios:apply")) return { ok: false, error: "Applying scenarios to a live job requires an administrator or owner." };
  const scenario =
    dataMode() === "demo"
      ? db().hiringScenarios.find((s) => s.id === scenarioId && s.orgId === ctx.org.id)
      : await (async () => {
          const sb = await userClient();
          const { data } = await sb.from("hiring_scenarios").select("*").eq("id", scenarioId).eq("org_id", ctx.org.id).maybeSingle();
          return data ? mapScenario(data as Record<string, unknown>) : undefined;
        })();
  if (!scenario) return { ok: false, error: "Scenario not found." };
  const res = await updateRequirements(scenario.jobId, scenario.requirements);
  if (!res.ok) return { ok: false, error: res.error };
  const appliedAt = new Date().toISOString();
  if (dataMode() === "demo") {
    scenario.appliedAt = appliedAt;
    commit();
  } else {
    const { error } = await serviceClient().from("hiring_scenarios").update({ applied_at: appliedAt }).eq("id", scenario.id).eq("org_id", ctx.org.id);
    if (error) return { ok: false, error: "The scenario was applied, but its saved status could not be updated." };
  }
  audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "scenario.applied", targetType: "job", targetId: scenario.jobId, detail: scenario.name });
  revalidatePath("/employer/simulator");
  return { ok: true };
}

export async function deleteScenario(scenarioId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("scenarios:run");
    if (dataMode() === "demo") {
      const state = db();
      const idx = state.hiringScenarios.findIndex((s) => s.id === scenarioId && s.orgId === ctx.org.id);
      if (idx < 0) throw new UserFacingError("Scenario not found.");
      state.hiringScenarios.splice(idx, 1);
      commit();
    } else {
      const sb = await userClient();
      const { data, error } = await sb.from("hiring_scenarios").delete().eq("id", scenarioId).eq("org_id", ctx.org.id).select("id");
      if (error) throw new UserFacingError("The scenario could not be deleted.");
      if (!data?.length) throw new UserFacingError("Scenario not found.");
    }
    revalidatePath("/employer/simulator");
    return undefined;
  });
}
