import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { AutoApplyPanel } from "@/components/candidate/auto-apply-panel";
import { requireCandidate } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { hasActivePlus } from "@/server/services/entitlements";

export const metadata: Metadata = { title: "Application assistant" };

export default async function AutoApplyPage() {
  const { candidate, user } = await requireCandidate();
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
        title="Application assistant"
        description="A policy-bound helper that prepares applications from your saved profile. Mandatory conditions must pass first; anything unknown comes back to you. It never auto-accepts offers, signs contracts or fabricates answers."
      />
      <AutoApplyPanel
        hasPlus={hasActivePlus(state, user.id)}
        policy={policy ? { enabled: policy.enabled, autoSubmitAuthorised: policy.autoSubmitAuthorised, threshold: policy.threshold, roleKeywords: policy.roleKeywords, suburbs: policy.suburbs, minHourlyDollars: policy.minHourlyCents ? policy.minHourlyCents / 100 : undefined, dailyCap: policy.dailyCap, weeklyCap: policy.weeklyCap, version: policy.version } : null}
        queue={queue}
      />
    </>
  );
}
