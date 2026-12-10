import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { AutoApplyPanel } from "@/components/candidate/auto-apply-panel";
import { requireCandidate } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { userClient } from "@/server/supabase/clients";
import { hasActivePlus } from "@/server/services/entitlements";

export const metadata: Metadata = { title: "Application assistant" };

export default async function AutoApplyPage() {
  const { candidate, user } = await requireCandidate();
  if (dataMode() === "supabase") {
    const sb = await userClient();
    const { data } = await sb.from("auto_apply_policies").select("*").eq("candidate_id", candidate.id).maybeSingle();
    const policy = data
      ? {
          enabled: Boolean(data.enabled),
          autoSubmitAuthorised: Boolean(data.auto_submit_authorised),
          threshold: Number(data.threshold),
          roleKeywords: Array.isArray(data.role_keywords) ? data.role_keywords.map(String) : [],
          suburbs: Array.isArray(data.suburbs) ? data.suburbs.map(String) : [],
          minHourlyDollars: data.min_hourly_cents ? Number(data.min_hourly_cents) / 100 : undefined,
          dailyCap: Number(data.daily_cap),
          weeklyCap: Number(data.weekly_cap),
          version: Number(data.version),
        }
      : null;
    return (
      <>
        <SectionSubnav label="Find work" items={[{ href: "/candidate/jobs", label: "Jobs" }, { href: "/candidate/applications", label: "Applications" }, { href: "/candidate/invitations", label: "Invitations" }, { href: "/candidate/auto-apply", label: "Application assistant" }]} />
        <PageHeader
          eyebrow="Job search"
          title="Apply with a policy"
          description="Prepares applications from your saved profile. Mandatories must pass first; unknowns come back to you. Never auto-accepts offers, signs contracts, or fabricates answers."
        />
        <AutoApplyPanel hasPlus={false} policy={policy} queue={[]} />
      </>
    );
  }
  const state = db();
  const policy = (state.autoApplyPolicies ?? []).find((p) => p.candidateId === candidate.id);
  const queue = (state.autoApplyQueue ?? [])
    .filter((q) => q.candidateId === candidate.id)
    .map((q) => {
      const job = state.jobs.find((j) => j.id === q.jobId);
      const org = job ? state.organisations.find((o) => o.id === job.orgId) : undefined;
      return { id: q.id, jobTitle: job?.title ?? "Job no longer listed", orgName: org?.name ?? "", fitScore: q.fitScore, decision: q.decision, reasons: q.reasons };
    });
  return (
    <>
      <SectionSubnav label="Find work" items={[{ href: "/candidate/jobs", label: "Jobs" }, { href: "/candidate/applications", label: "Applications" }, { href: "/candidate/invitations", label: "Invitations" }, { href: "/candidate/auto-apply", label: "Application assistant" }]} />
      <PageHeader
        eyebrow="Job search"
        title="Apply with a policy"
        description="Prepares applications from your saved profile. Mandatories must pass first; unknowns come back to you. Never auto-accepts offers, signs contracts, or fabricates answers."
      />
      <AutoApplyPanel
        hasPlus={hasActivePlus(state, user.id)}
        policy={policy ? { enabled: policy.enabled, autoSubmitAuthorised: policy.autoSubmitAuthorised, threshold: policy.threshold, roleKeywords: policy.roleKeywords, suburbs: policy.suburbs, minHourlyDollars: policy.minHourlyCents ? policy.minHourlyCents / 100 : undefined, dailyCap: policy.dailyCap, weeklyCap: policy.weeklyCap, version: policy.version } : null}
        queue={queue}
      />
    </>
  );
}
