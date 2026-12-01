import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { ME_VIEWS, SectionSubnav } from "@/components/shell/section-subnav";
import { identityCentreLabel, passportCounts } from "@/lib/profile/verification-centre";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { requireCandidate } from "@/server/auth/session";
import { getIdentityProvider } from "@/server/verification/providers";

export const metadata: Metadata = { title: "Verify my account" };

export default async function VerifyAccountPage() {
  const { candidate } = await requireCandidate();
  const providerReady = getIdentityProvider().capabilities().configured;
  const identity = identityCentreLabel(candidate.identityVerification, providerReady);
  const counts = passportCounts({
    experience: candidate.experience,
    qualifications: candidate.qualifications,
    education: candidate.education,
    skills: candidate.skills,
    skillOffers: candidate.skillOffers,
    identity: candidate.identityVerification,
  });
  const employment = counts.employment;
  const complete = identityIsVerified(candidate.identityVerification) && employment.employerVerified > 0 && counts.qualificationsVerified > 0;

  return (
    <>
      <SectionSubnav label="Me" items={ME_VIEWS} className="lg:hidden" />
      <PageHeader
        eyebrow="Me"
        title="Verify my account"
        description="Build a more trusted professional profile by verifying your identity, employment history and professional credentials."
        actions={
          <Button asChild variant="secondary">
            <Link href="/candidate/profile">Back to profile</Link>
          </Button>
        }
      />
      {complete ? (
        <Link href="/candidate/verify/identity" className="mb-4 inline-flex rounded-md bg-warning-bg px-2 py-1 text-xs font-medium text-warning-fg" title="Identity, at least one employer-confirmed role, and at least one issuer-verified qualification. This is not a rating of performance.">
          Fully verified
        </Link>
      ) : identityIsVerified(candidate.identityVerification) ? (
        <Link href="/candidate/verify/identity" className="mb-4 inline-flex" title="A provider approved this identity check. Documents and biometric images are not shown.">
          <Badge tone="intelligence">Identity verified</Badge>
        </Link>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <CategoryCard
          href="/candidate/verify/identity"
          title="Verify identity"
          body="Confirm that you are the person represented by your Matchbase profile."
          status={identity.label}
          tone={identity.tone}
          action={providerReady ? "Start identity check" : "See what is required"}
        />
        <CategoryCard
          href="/candidate/verify/employment"
          title="Verify employment"
          body="Ask a previous or current employer to confirm one role. Each job is confirmed on its own."
          status={employment.employerVerified ? `${employment.employerVerified} employer verified` : "No roles verified"}
          tone={employment.employerVerified ? "positive" : "outline"}
          action="Choose a role"
        />
        <CategoryCard
          href="/candidate/verify/qualifications"
          title="Verify qualifications"
          body="Education, certificates and licences stay on your profile. An upload is not a verification."
          status={counts.qualificationsVerified ? `${counts.qualificationsVerified} verified` : "None verified"}
          tone={counts.qualificationsVerified ? "positive" : "outline"}
          action="Choose a credential"
        />
        <CategoryCard
          href="/candidate/verify/skills"
          title="Skills and experience"
          body="See which skills you declared and which an employer has actually confirmed."
          status={counts.skillsConfirmed ? `${counts.skillsConfirmed} employer confirmed` : "Candidate declared"}
          tone={counts.skillsConfirmed ? "positive" : "outline"}
          action="Review skills"
        />
      </div>
      <p className="mt-4 text-sm text-muted-foreground">Each category opens its own check. A badge explains a result. It does not rate how someone will perform in a job.</p>
    </>
  );
}

function CategoryCard({
  href,
  title,
  body,
  status,
  tone,
  action,
}: {
  href: string;
  title: string;
  body: string;
  status: string;
  tone: "positive" | "outline" | "intelligence" | "neutral" | "warning";
  action: string;
}) {
  return (
    <Link href={href} className="rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong">
      <span className="flex items-start justify-between gap-3">
        <span className="font-medium">{title}</span>
        <Badge tone={tone}>{status}</Badge>
      </span>
      <span className="mt-2 block text-sm text-muted-foreground">{body}</span>
      <span className="mt-3 block text-sm text-primary">{action}</span>
    </Link>
  );
}
