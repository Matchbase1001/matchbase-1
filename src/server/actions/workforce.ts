"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { WEEKDAYS, type StaffingPlan } from "@/lib/domain/types";
import { hm } from "@/lib/domain/time";
import { validatePlan } from "@/lib/workforce/optimise";
import { assertJobAccess, requireEmployer, type EmployerContext } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

async function planContext(planId: string): Promise<{ ctx: EmployerContext; plan: StaffingPlan }> {
  const ctx = await requireEmployer("workforce:run");
  if (!ctx.hasFeature("workforce_puzzle")) throw new UserFacingError("The Workforce Puzzle is included from the Business plan.");
  const plan = db().staffingPlans.find((p) => p.id === planId && p.orgId === ctx.org.id);
  if (!plan) throw new UserFacingError("Staffing plan not found.");
  assertJobAccess(
    ctx,
    db().jobs.find((j) => j.id === plan.jobId),
  );
  return { ctx, plan };
}

const shiftSchema = z
  .object({
    id: z.string().min(1).max(40),
    label: z.string().trim().max(60),
    day: z.enum(WEEKDAYS),
    start: z.number().int().min(0).max(1439),
    end: z.number().int().min(1).max(1440),
    required: z.number().int().min(1).max(50),
    skills: z.array(z.string().trim().min(1).max(60)).max(10),
  })
  .refine((s) => s.end > s.start, { message: "Finish time must be after start time." });

const planSchema = z.object({
  name: z.string().trim().min(2, "Name the plan.").max(80),
  shifts: z.array(shiftSchema).min(1, "Add at least one shift.").max(60),
  hiresTarget: z.number().int().min(1).max(100),
  weeklyBudget: z.number().min(0).max(10_000_000),
  defaultHourlyRate: z.number().min(0).max(10_000),
  maxHoursPerWeek: z.number().min(1).max(80),
  minRestHours: z.number().min(0).max(24),
});

export type StaffingPlanInput = z.input<typeof planSchema>;

export async function saveStaffingPlan(planId: string, input: StaffingPlanInput): Promise<ActionResult> {
  return run(async () => {
    const { ctx, plan } = await planContext(planId);
    const parsed = planSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the plan.");
    const errors = validatePlan({ ...parsed.data, currency: plan.currency });
    if (errors.length) throw new UserFacingError(errors[0]);
    Object.assign(plan, parsed.data, { updatedAt: new Date().toISOString() });
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "workforce.plan_updated", targetType: "staffing_plan", targetId: plan.id });
    commit();
    revalidatePath("/employer/workforce");
    return undefined;
  });
}

export async function createStaffingPlan(jobId: string): Promise<ActionResult<{ planId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("workforce:run");
    if (!ctx.hasFeature("workforce_puzzle")) throw new UserFacingError("The Workforce Puzzle is included from the Business plan.");
    const state = db();
    const job = assertJobAccess(
      ctx,
      state.jobs.find((j) => j.id === jobId),
    );
    const existing = state.staffingPlans.find((p) => p.jobId === job.id);
    if (existing) return { planId: existing.id };

    // Start from the shifts named in the job's availability requirements, falling back to weekday business hours.
    const slots = job.requirements.flatMap((r) => (r.spec.type === "time_range" ? [r.spec.slot] : r.spec.type === "weekly_availability" ? r.spec.slots : []));
    const base = slots.length ? slots : (["mon", "tue", "wed", "thu", "fri"] as const).map((day) => ({ day, start: hm(9), end: hm(17) }));
    const rate = job.salary.period === "hour" ? job.salary.min : 30;
    const now = new Date().toISOString();
    const plan: StaffingPlan = {
      id: newId("plan"),
      orgId: ctx.org.id,
      jobId: job.id,
      name: `${job.title} roster`,
      shifts: base.map((s, i) => ({ id: `sh_${i}_${s.day}_${s.start}`, label: "", day: s.day, start: s.start, end: s.end, required: 1, skills: [] })),
      hiresTarget: Math.max(1, job.positions),
      weeklyBudget: Math.round(rate * 25 * Math.max(1, job.positions)),
      currency: job.salary.currency,
      defaultHourlyRate: rate,
      maxHoursPerWeek: 38,
      minRestHours: 10,
      createdAt: now,
      updatedAt: now,
    };
    state.staffingPlans.push(plan);
    job.staffingPlanId = plan.id;
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "workforce.plan_created", targetType: "staffing_plan", targetId: plan.id });
    commit();
    revalidatePath("/employer/workforce");
    return { planId: plan.id };
  });
}

export async function saveWorkforceScenario(planId: string, name: string, candidateIds: string[], objective: "max_coverage" | "min_cost" | "balanced"): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const { ctx, plan } = await planContext(planId);
    const appIds = new Set(
      db()
        .applications.filter((a) => a.jobId === plan.jobId)
        .map((a) => a.id),
    );
    const ids = z
      .array(z.string())
      .max(100)
      .parse(candidateIds)
      .filter((id) => appIds.has(id));
    if (ids.length === 0) throw new UserFacingError("This option has no candidates to save.");
    const id = newId("ws");
    db().workforceScenarios.unshift({
      id,
      orgId: ctx.org.id,
      planId: plan.id,
      name: z.string().trim().min(2, "Name the option.").max(80).parse(name),
      candidateIds: ids,
      objective: z.enum(["max_coverage", "min_cost", "balanced"]).parse(objective),
      createdBy: ctx.user.id,
      createdAt: new Date().toISOString(),
    });
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "workforce.option_saved", targetType: "staffing_plan", targetId: plan.id, detail: name });
    commit();
    revalidatePath("/employer/workforce");
    return { id };
  });
}

export async function deleteWorkforceScenario(id: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("workforce:run");
    const state = db();
    const idx = state.workforceScenarios.findIndex((s) => s.id === id && s.orgId === ctx.org.id);
    if (idx < 0) throw new UserFacingError("Saved option not found.");
    state.workforceScenarios.splice(idx, 1);
    commit();
    revalidatePath("/employer/workforce");
    return undefined;
  });
}
