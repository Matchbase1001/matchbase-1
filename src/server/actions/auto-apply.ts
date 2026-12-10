"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCandidate } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { commit, db } from "@/server/demo/store";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import type { AutoApplyPolicy } from "@/lib/domain/workforce";
import { autoApplyCapCheck, evaluateAutoApply } from "@/server/services/auto-apply";
import { browsableJobs } from "@/server/queries/candidate";
import { answersToFacts, mergeProfileFacts, profileToFacts, validateAnswers } from "@/lib/forms/questions";
import { ApplicationError, submitApplication } from "@/server/services/applications";
import { notify } from "@/server/services/audit";

const now = () => new Date().toISOString();

function policyFor(candidateId: string): AutoApplyPolicy | undefined {
  const state = db();
  state.autoApplyPolicies ??= [];
  return state.autoApplyPolicies.find((p) => p.candidateId === candidateId);
}

const policySchema = z.object({
  threshold: z.number().int().min(50).max(100),
  roleKeywords: z.string().max(300),
  minHourlyDollars: z.number().min(0).max(1000).optional(),
  suburbs: z.string().max(300),
  dailyCap: z.number().int().min(1).max(20),
  weeklyCap: z.number().int().min(1).max(50),
  autoSubmitAuthorised: z.boolean(),
});

export async function saveAutoApplyPolicy(input: z.infer<typeof policySchema>): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const { candidate } = await requireCandidate();
    const parsed = policySchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the policy fields.");
    if (dataMode() === "supabase") {
      const keywords = parsed.data.roleKeywords.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10);
      const suburbs = parsed.data.suburbs.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10);
      const reader = await userClient();
      const { data: existing, error: readError } = await reader.from("auto_apply_policies").select("id, version").eq("candidate_id", candidate.id).maybeSingle();
      if (readError) throw new UserFacingError("The application assistant couldn't be saved. Try again.");
      const { error } = await serviceClient().from("auto_apply_policies").upsert(
        {
          id: existing?.id ?? newId("aap"),
          candidate_id: candidate.id,
          version: Number(existing?.version ?? 0) + 1,
          enabled: true,
          auto_submit_authorised: parsed.data.autoSubmitAuthorised,
          threshold: parsed.data.threshold,
          role_keywords: keywords,
          suburbs,
          employment_types: [],
          blocked_org_ids: [...candidate.marketplace.hiddenOrgIds],
          min_hourly_cents: parsed.data.minHourlyDollars ? Math.round(parsed.data.minHourlyDollars * 100) : null,
          daily_cap: parsed.data.dailyCap,
          weekly_cap: parsed.data.weeklyCap,
          updated_at: now(),
        },
        { onConflict: "id" },
      );
      if (error) throw new UserFacingError("The application assistant couldn't be saved. Try again.");
      revalidatePath("/candidate/auto-apply");
      return undefined;
    }
    const state = db();
    state.autoApplyPolicies ??= [];
    const existing = state.autoApplyPolicies.find((p) => p.candidateId === candidate.id);
    const keywords = parsed.data.roleKeywords.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10);
    const suburbs = parsed.data.suburbs.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10);
    if (existing) {
      existing.version += 1;
      Object.assign(existing, {
        enabled: true,
        autoSubmitAuthorised: parsed.data.autoSubmitAuthorised,
        threshold: parsed.data.threshold,
        roleKeywords: keywords,
        suburbs,
        minHourlyCents: parsed.data.minHourlyDollars ? Math.round(parsed.data.minHourlyDollars * 100) : undefined,
        dailyCap: parsed.data.dailyCap,
        weeklyCap: parsed.data.weeklyCap,
        updatedAt: now(),
      });
    } else {
      state.autoApplyPolicies.unshift({
        id: newId("aap"), candidateId: candidate.id, version: 1, enabled: true,
        autoSubmitAuthorised: parsed.data.autoSubmitAuthorised, threshold: parsed.data.threshold,
        roleKeywords: keywords, suburbs, employmentTypes: [], blockedOrgIds: [...candidate.marketplace.hiddenOrgIds],
        minHourlyCents: parsed.data.minHourlyDollars ? Math.round(parsed.data.minHourlyDollars * 100) : undefined,
        dailyCap: parsed.data.dailyCap, weeklyCap: parsed.data.weeklyCap, createdAt: now(), updatedAt: now(),
      });
    }
    commit();
    revalidatePath("/candidate/auto-apply");
  });
}

export async function setAutoApplyEnabled(enabled: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const { candidate } = await requireCandidate();
    if (dataMode() === "supabase") {
      const reader = await userClient();
      const { data: existing, error: readError } = await reader.from("auto_apply_policies").select("id, version").eq("candidate_id", candidate.id).maybeSingle();
      if (readError || !existing) throw new UserFacingError("Save a policy first.");
      const { error } = await serviceClient()
        .from("auto_apply_policies")
        .update({ enabled, version: Number(existing.version) + 1, updated_at: now() })
        .eq("id", existing.id)
        .eq("candidate_id", candidate.id);
      if (error) throw new UserFacingError("The application assistant couldn't be saved. Try again.");
      revalidatePath("/candidate/auto-apply");
      return undefined;
    }
    const policy = policyFor(candidate.id);
    if (!policy) throw new UserFacingError("Save a policy first.");
    policy.enabled = enabled;
    policy.version += 1;
    policy.updatedAt = now();
    commit();
    revalidatePath("/candidate/auto-apply");
  });
}

/** Rebuilds the review queue from current jobs/profile/policy. Auto-submits only when explicitly authorised. */
export async function refreshAutoApplyQueue(): Promise<ActionResult<{ queued: number; review: number; submitted: number }>> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    if (dataMode() === "supabase") return { queued: 0, review: 0, submitted: 0 };
    const state = db();
    const policy = policyFor(candidate.id);
    if (!policy || !policy.enabled) throw new UserFacingError("Your application assistant is off. Turn it on to build a queue.");
    state.autoApplyQueue ??= [];
    let queued = 0, review = 0, submitted = 0;
    for (const job of browsableJobs(candidate)) {
      const ev = evaluateAutoApply(state, candidate, policy, job);
      const existing = state.autoApplyQueue.find((q) => q.candidateId === candidate.id && q.jobId === job.id);
      if (existing?.decision === "submitted") continue;
      const row = existing ?? { id: newId("aaq"), policyId: policy.id, policyVersion: policy.version, candidateId: candidate.id, jobId: job.id, fitScore: ev.fitScore, decision: ev.decision, reasons: ev.reasons, createdAt: now() };
      row.policyVersion = policy.version;
      row.fitScore = ev.fitScore;
      row.decision = ev.decision;
      row.reasons = ev.reasons;
      if (!existing) state.autoApplyQueue.unshift(row);
      if (ev.decision === "queued") queued++;
      if (ev.decision === "needs_review") review++;
    }
    // Caps are enforced durably inside submitQueueItemInternal (counted from
    // applications actually sent), so refreshes/retries cannot reset them.
    const ready = state.autoApplyQueue.filter((q) => q.candidateId === candidate.id && q.decision === "queued").sort((a, b) => (b.fitScore ?? 0) - (a.fitScore ?? 0));
    if (policy.autoSubmitAuthorised) {
      for (const item of ready) {
        const res = await submitQueueItemInternal(candidate.id, item.id);
        if (res.ok) submitted++; else { item.decision = "needs_review"; item.reasons = [res.error]; }
      }
    }
    notify({ userId: user.id, kind: "system", title: "Application assistant queue updated", body: `${queued} ready, ${review} need your review${submitted ? `, ${submitted} submitted under your authorisation` : ""}.`, href: "/candidate/auto-apply" });
    commit();
    revalidatePath("/candidate/auto-apply");
    return { queued, review, submitted };
  });
}

async function submitQueueItemInternal(candidateId: string, itemId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const state = db();
  const candidate = state.candidates.find((c) => c.id === candidateId);
  const item = (state.autoApplyQueue ?? []).find((q) => q.id === itemId && q.candidateId === candidateId);
  const policy = policyFor(candidateId);
  if (!candidate || !item || !policy) return { ok: false, error: "Queue item not found." };
  if (!policy.enabled) return { ok: false, error: "Your application assistant is paused." };
  if (item.policyVersion !== policy.version) { item.decision = "needs_review"; item.reasons = ["Your policy changed since this was queued — refresh the queue."]; return { ok: false, error: item.reasons[0]! }; }
  const job = state.jobs.find((j) => j.id === item.jobId);
  if (!job) return { ok: false, error: "This job is no longer available." };
  // Revalidate everything against current job/profile/policy revisions right before submitting.
  const ev = evaluateAutoApply(state, candidate, policy, job);
  item.fitScore = ev.fitScore;
  if (ev.decision !== "queued") { item.decision = ev.decision; item.reasons = ev.reasons; return { ok: false, error: ev.reasons[0] ?? "This job needs your review first." }; }
  const checked = validateAnswers(job.questions, {});
  if (!checked.ok) { item.decision = "needs_review"; item.reasons = ["This job asks questions your saved profile cannot answer."]; return { ok: false, error: item.reasons[0]! }; }
  // Durable cap enforcement at the single submission choke point: counted
  // from sent applications, so no refresh/retry/concurrent path can exceed it.
  const cap = autoApplyCapCheck(state, policy, candidateId, now());
  if (!cap.ok) { item.decision = "needs_review"; item.reasons = [cap.reason]; return { ok: false, error: cap.reason }; }
  try {
    const result = await submitApplication({
      job, candidate,
      facts: mergeProfileFacts(profileToFacts(candidate), answersToFacts(job, job.questions, checked.value, new Date(), candidate.availability)),
      answers: checked.value, source: "auto_apply_policy", documents: [],
    });
    item.decision = "submitted";
    item.applicationId = result.application.id;
    item.reasons = [`Submitted under policy v${policy.version} with fit index ${ev.fitScore}. This records exactly what was sent: your saved profile, no new answers.`];
    return { ok: true };
  } catch (err) {
    if (err instanceof ApplicationError) { item.decision = "skipped"; item.reasons = [err.message]; return { ok: false, error: err.message }; }
    throw err;
  }
}

/** Candidate-reviewed submission of one queued item (works whether or not auto-submit is authorised). */
export async function submitQueuedApplication(itemId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const { candidate, user } = await requireCandidate();
    const res = await submitQueueItemInternal(candidate.id, itemId);
    if (!res.ok) throw new UserFacingError(res.error);
    const item = (db().autoApplyQueue ?? []).find((q) => q.id === itemId);
    const job = item ? db().jobs.find((j) => j.id === item.jobId) : undefined;
    notify({ userId: user.id, kind: "system", title: "Application submitted", body: job ? `Your saved-profile application was sent for ${job.title}.` : "Application submitted.", href: "/candidate/applications" });
    commit();
    revalidatePath("/candidate/auto-apply");
    revalidatePath("/candidate/applications");
  });
}
