"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/form-controls";
import { refreshAutoApplyQueue, saveAutoApplyPolicy, setAutoApplyEnabled, submitQueuedApplication } from "@/server/actions/auto-apply";

type Res = { ok: boolean; error?: string };

export interface PolicyProp {
  enabled: boolean;
  autoSubmitAuthorised: boolean;
  threshold: number;
  roleKeywords: string[];
  suburbs: string[];
  minHourlyDollars?: number;
  dailyCap: number;
  weeklyCap: number;
  version: number;
}

export interface QueueProp {
  id: string;
  jobTitle: string;
  orgName: string;
  fitScore: number | null;
  decision: "queued" | "needs_review" | "submitted" | "skipped";
  reasons: string[];
}

export function AutoApplyPanel({ policy, queue, hasPlus }: { policy: PolicyProp | null; queue: QueueProp[]; hasPlus: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [threshold, setThreshold] = useState(policy?.threshold ?? 90);
  const [keywords, setKeywords] = useState((policy?.roleKeywords ?? []).join(", "));
  const [suburbs, setSuburbs] = useState((policy?.suburbs ?? []).join(", "));
  const [minPay, setMinPay] = useState(policy?.minHourlyDollars ? String(policy.minHourlyDollars) : "");
  const [dailyCap, setDailyCap] = useState(policy?.dailyCap ?? 3);
  const [weeklyCap, setWeeklyCap] = useState(policy?.weeklyCap ?? 10);
  const [autoSubmit, setAutoSubmit] = useState(policy?.autoSubmitAuthorised ?? false);

  const act = (fn: () => Promise<Res>, ok: string) => start(async () => {
    const res = await fn();
    if (res.ok) { toast.success(ok); router.refresh(); } else toast.error(res.error ?? "Something went wrong.");
  });

  return (
    <div className="space-y-6">
      {!hasPlus ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The application assistant is a planned Matchbase Plus feature and is not on sale yet. You can set up and test your policy here in the demo — no charge is made, and ordinary one-click apply stays free.
        </p>
      ) : null}
      <form
        className="grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          act(() => saveAutoApplyPolicy({
            threshold, roleKeywords: keywords, suburbs,
            minHourlyDollars: minPay ? Number(minPay) : undefined,
            dailyCap, weeklyCap, autoSubmitAuthorised: autoSubmit,
          }), "Policy saved. Queued items from older policy versions must be refreshed before submitting.");
        }}
      >
        <Field label="Minimum fit index (0–100)" htmlFor="aa-threshold">
          <Input id="aa-threshold" type="number" min={50} max={100} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
        </Field>
        <p className="text-[13px] text-muted-foreground sm:col-span-2">The fit index compares your saved profile with a job&rsquo;s stated requirements. It is <strong>not</strong> a probability of being hired, and payment never changes it.</p>
        <Field label="Role keywords (comma separated)" htmlFor="aa-roles"><Input id="aa-roles" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="Retail assistant, Barista" /></Field>
        <Field label="Suburbs (comma separated)" htmlFor="aa-suburbs"><Input id="aa-suburbs" value={suburbs} onChange={(e) => setSuburbs(e.target.value)} placeholder="Parramatta, Sydney" /></Field>
        <Field label="Minimum advertised pay ($/hour, optional)" htmlFor="aa-pay"><Input id="aa-pay" type="number" min={0} step="0.5" value={minPay} onChange={(e) => setMinPay(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Daily cap" htmlFor="aa-daily"><Input id="aa-daily" type="number" min={1} max={20} value={dailyCap} onChange={(e) => setDailyCap(Number(e.target.value))} /></Field>
          <Field label="Weekly cap" htmlFor="aa-weekly"><Input id="aa-weekly" type="number" min={1} max={50} value={weeklyCap} onChange={(e) => setWeeklyCap(Number(e.target.value))} /></Field>
        </div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-0.5" checked={autoSubmit} onChange={(e) => setAutoSubmit(e.target.checked)} />
          <span>I authorise Matchbase to submit applications automatically when every mandatory check passes under this policy. I understand unknown pay, missing qualifications, new questions or declarations always come back to me for review, and I can pause at any time.</span>
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : policy ? `Save policy (v${policy.version + 1})` : "Save policy"}</Button>
          {policy ? (
            <>
              <Button type="button" variant="secondary" disabled={pending} onClick={() => act(() => setAutoApplyEnabled(!policy.enabled), policy.enabled ? "Assistant paused. Nothing will be submitted." : "Assistant on")}>{policy.enabled ? "Pause assistant" : "Resume assistant"}</Button>
              <Button type="button" variant="secondary" disabled={pending || !policy.enabled} onClick={() => act(async () => refreshAutoApplyQueue(), "Queue refreshed against current jobs, profile and policy")}>Build / refresh queue</Button>
            </>
          ) : null}
        </div>
        {policy ? <p className="text-[13px] text-muted-foreground sm:col-span-2">Status: {policy.enabled ? "On" : "Paused"} · Policy version {policy.version} · Auto-submit {policy.autoSubmitAuthorised ? "authorised" : "not authorised — everything waits for your review"}</p> : null}
      </form>

      <section aria-labelledby="aa-queue-h" className="space-y-3">
        <h2 id="aa-queue-h" className="text-base font-semibold">Review queue</h2>
        {queue.length === 0 ? (
          <p className="text-sm text-muted-foreground">No queued jobs yet. Save a policy and build the queue — only Matchbase-hosted jobs are considered, and jobs you already applied to or withdrew from are never resubmitted.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {queue.map((q) => (
              <li key={q.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{q.jobTitle} <span className="font-normal text-muted-foreground">· {q.orgName}</span></p>
                  <p className="text-[13px] text-muted-foreground">Fit index: {q.fitScore ?? "unknown"} · Status: {q.decision.replace("_", " ")}</p>
                  {q.reasons.map((r) => <p key={r} className="text-[13px] text-muted-foreground">{r}</p>)}
                </div>
                {q.decision === "queued" ? <Button size="sm" disabled={pending} onClick={() => act(() => submitQueuedApplication(q.id), "Application submitted from your saved profile")}>Review &amp; apply</Button> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
