"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { validateRequirements, type RequirementIssue } from "@/lib/jobs/schema";
import { simulate, type SimulationDiff } from "@/lib/simulator/simulate";
import type { Requirement } from "@/lib/domain/types";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { evaluateOptions } from "@/server/services/matching";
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

/** Runs the scenario against current applicants without changing the job. */
export async function previewScenario(jobId: string, requirements: Requirement[], opts: { requireFeature?: boolean } = {}): Promise<PreviewResult> {
  const validated = validateRequirements(requirements);
  if (!validated.ok) return { ok: false, error: "Please fix the highlighted requirements.", issues: validated.issues };
  return run(async () => {
    const ctx = await requireEmployer(opts.requireFeature ? "scenarios:run" : "jobs:edit");
    if (opts.requireFeature && !ctx.hasFeature("what_if_simulator")) throw new UserFacingError("The What-if Simulator is included from the Business plan.");
    const state = db();
    const job = assertJobAccess(
      ctx,
      state.jobs.find((j) => j.id === jobId),
    );
    const names = new Map(state.candidates.map((c) => [c.id, c.fullName]));
    const applicants = state.applications
      .filter((a) => a.jobId === job.id && a.stage !== "closed")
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
    const job = assertJobAccess(
      ctx,
      db().jobs.find((j) => j.id === jobId),
    );
    const validated = validateRequirements(requirements);
    if (!validated.ok) throw new UserFacingError(validated.issues[0]?.message ?? "Invalid requirements.");
    const id = newId("hs");
    db().hiringScenarios.unshift({
      id,
      orgId: ctx.org.id,
      jobId: job.id,
      name: z.string().trim().min(2, "Name the scenario.").max(80).parse(name),
      requirements: validated.value,
      baseRequirementsVersion: job.requirementsVersion,
      createdBy: ctx.user.id,
      createdAt: new Date().toISOString(),
    });
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "scenario.saved", targetType: "job", targetId: job.id, detail: name });
    commit();
    revalidatePath("/employer/simulator");
    return { id };
  });
}

/** Explicitly applies a saved scenario to the job (requires a separate permission). */
export async function applyScenario(scenarioId: string): Promise<ActionResult> {
  const ctx = await requireEmployer();
  if (!ctx.can("scenarios:apply")) return { ok: false, error: "Applying scenarios to a live job requires an administrator or owner." };
  const scenario = db().hiringScenarios.find((s) => s.id === scenarioId && s.orgId === ctx.org.id);
  if (!scenario) return { ok: false, error: "Scenario not found." };
  const res = await updateRequirements(scenario.jobId, scenario.requirements);
  if (!res.ok) return { ok: false, error: res.error };
  scenario.appliedAt = new Date().toISOString();
  audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "scenario.applied", targetType: "job", targetId: scenario.jobId, detail: scenario.name });
  commit();
  revalidatePath("/employer/simulator");
  return { ok: true };
}

export async function deleteScenario(scenarioId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("scenarios:run");
    const state = db();
    const idx = state.hiringScenarios.findIndex((s) => s.id === scenarioId && s.orgId === ctx.org.id);
    if (idx < 0) throw new UserFacingError("Scenario not found.");
    state.hiringScenarios.splice(idx, 1);
    commit();
    revalidatePath("/employer/simulator");
    return undefined;
  });
}
