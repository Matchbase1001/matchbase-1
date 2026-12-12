import type { Metadata } from "next";
import Link from "next/link";
import { InvitationActions } from "@/components/candidate/candidate-actions";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { formatSalaryRange } from "@/lib/matching/units";
import { formatDate } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";
import { EmploymentInvitationCard } from "@/components/candidate/employment-invitation-card";
import { candidateInvitationProps } from "@/server/services/employment-invitations";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadOrganisationBrief } from "@/server/queries/workplace";

export const metadata: Metadata = { title: "Invitations" };

const STATUS = {
  pending: { label: "New", tone: "primary" },
  accepted: { label: "Applied", tone: "positive" },
  declined: { label: "Declined", tone: "neutral" },
  info_requested: { label: "Question sent", tone: "warning" },
  expired: { label: "Expired", tone: "neutral" },
} as const;

export default async function InvitationsPage() {
  const { candidate } = await requireCandidate();
  const live = dataMode() === "supabase";
  const state = live ? null : db();
  const invitations = live
    ? (await getHiringRepo().listInvitations({ candidateId: candidate.id })).sort((a, b) => b.sentAt.localeCompare(a.sentAt))
    : state!.candidateInvitations.filter((i) => i.candidateId === candidate.id).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  const companyInvitations = state ? candidateInvitationProps(state, candidate.id) : [];
  const invitationCards = (
    await Promise.all(
      invitations.map(async (inv) => {
        if (state) {
          const job = state.jobs.find((j) => j.id === inv.jobId);
          const org = state.organisations.find((o) => o.id === inv.orgId);
          return job && org ? { inv, job, orgName: org.name } : null;
        }
        const job = await getHiringRepo().getJobById(inv.jobId);
        const org = job ? await loadOrganisationBrief(job.orgId) : null;
        return job && org ? { inv, job, orgName: org.name } : null;
      }),
    )
  ).filter((row) => row !== null);

  return (
    <>
      <SectionSubnav label="Find work" items={[{ href: "/candidate/jobs", label: "Jobs" }, { href: "/candidate/applications", label: "Applications" }, { href: "/candidate/invitations", label: "Invitations" }, { href: "/candidate/auto-apply", label: "Application assistant" }]} />
      <PageHeader
        eyebrow="Job search"
        title="You're invited"
        description="Apply to a role — or join a company. Joining starts only if you accept."
      />
      {companyInvitations.length ? (
        <section className="mb-6 space-y-2" aria-labelledby="co-inv-h">
          <h2 id="co-inv-h" className="text-base font-semibold">Invitations to join a company</h2>
          {companyInvitations.map((inv) => <EmploymentInvitationCard key={inv.id} inv={inv} />)}
        </section>
      ) : null}
      <h2 className="mb-2 text-base font-semibold">Invitations to apply</h2>
      {!candidate.marketplace.discoverable ? (
        <p className="mb-4 rounded-lg bg-neutral-bg p-3 text-sm">
          Your profile isn&apos;t visible on the marketplace, so employers can&apos;t invite you.{" "}
          <Link href="/candidate/privacy" className="font-medium text-primary hover:underline">
            Change visibility
          </Link>
        </p>
      ) : null}
      {invitationCards.length === 0 ? (
        <EmptyState title="No invitations yet" description="When an employer invites you to apply, it appears here." />
      ) : (
        <ul className="space-y-3">
          {invitationCards.map(({ inv, job, orgName }) => {
            const s = STATUS[inv.status];
            return (
              <li key={inv.id} className="rounded-xl border border-border bg-surface p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[15px] font-semibold">{job.title}</p>
                    <p className="text-[13px] text-muted-foreground">
                      {orgName} · {job.location.label}
                      {job.salary ? ` · ${formatSalaryRange(job.salary)}` : null}
                    </p>
                  </div>
                  <Badge tone={s.tone}>{s.label}</Badge>
                </div>
                <blockquote className="mt-3 border-l-2 border-primary/40 pl-3 text-sm">{inv.message}</blockquote>
                <p className="mt-1 text-xs text-muted-foreground">Sent {formatDate(inv.sentAt)}</p>
                {inv.candidateMessage ? <p className="mt-2 text-[13px] text-muted-foreground">You asked: “{inv.candidateMessage}”</p> : null}
                {inv.status === "pending" || inv.status === "info_requested" ? (
                  <div className="mt-4">
                    <InvitationActions invitationId={inv.id} jobId={job.id} orgName={orgName} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
