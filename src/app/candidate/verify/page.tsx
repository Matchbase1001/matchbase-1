import type { Metadata } from "next";
import Link from "next/link";
import { ExperienceVerification } from "@/components/candidate/experience-verification";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { ME_VIEWS, SectionSubnav } from "@/components/shell/section-subnav";
import { VERIFICATION_LABEL, VERIFICATION_TONE, credentialTiming, verificationStatus } from "@/lib/profile/passport";
import {
  IDENTITY_VERIFICATION,
  QUALIFICATION_STATUS_LABEL,
  SKILL_LEVEL_LABEL,
  passportCounts,
  qualificationCentreStatus,
  skillCentreLevels,
} from "@/lib/profile/verification-centre";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Verify my account" };

export default async function VerifyAccountPage() {
  const { candidate } = await requireCandidate();
  const counts = passportCounts({
    experience: candidate.experience,
    qualifications: candidate.qualifications,
    education: candidate.education,
    skills: candidate.skills,
    skillOffers: candidate.skillOffers,
  });
  const skills = skillCentreLevels({ skills: candidate.skills, experience: candidate.experience, skillOffers: candidate.skillOffers });
  const employment = counts.employment;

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
      <div className="grid gap-3 sm:grid-cols-2">
        <CategoryCard
          href="#identity"
          title="Verify identity"
          body={IDENTITY_VERIFICATION.summary}
          status={IDENTITY_VERIFICATION.label}
          tone="outline"
          action="See why this is unavailable"
        />
        <CategoryCard
          href="#employment"
          title="Verify employment"
          body="Ask a previous or current employer to confirm one role. Each job is confirmed on its own."
          status={employment.employerVerified ? `${employment.employerVerified} employer verified` : "No roles verified"}
          tone={employment.employerVerified ? "positive" : "outline"}
          action="Choose a role"
        />
        <CategoryCard
          href="#qualifications"
          title="Verify qualifications"
          body="Education, certificates and licences stay on your profile. An upload is not a verification."
          status={counts.qualificationsVerified ? `${counts.qualificationsVerified} verified` : "None verified"}
          tone="outline"
          action="Review records"
        />
        <CategoryCard
          href="#skills"
          title="Skills and experience"
          body="See which skills you declared and which an employer has actually confirmed."
          status={counts.skillsConfirmed ? `${counts.skillsConfirmed} employer confirmed` : "Candidate declared"}
          tone={counts.skillsConfirmed ? "positive" : "outline"}
          action="Review skills"
        />
      </div>

      <section id="identity" className="mt-8 scroll-mt-24 rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Verify identity</h2>
        <p className="mt-1 text-sm text-muted-foreground">{IDENTITY_VERIFICATION.summary}</p>
        <Badge tone="outline" className="mt-3">
          {IDENTITY_VERIFICATION.label}
        </Badge>
        <p className="mt-3 text-sm">{IDENTITY_VERIFICATION.reason}</p>
        <p className="mt-3 text-sm font-medium">What has to be in place before this can start</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {IDENTITY_VERIFICATION.setup.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section id="employment" className="mt-4 scroll-mt-24 rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Verify employment</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {`${employment.employerVerified} employer verified · ${employment.partial} partly confirmed · ${employment.documentsReviewed} documents reviewed · ${employment.candidateProvided} candidate provided${employment.awaiting ? ` · ${employment.awaiting} in progress` : ""}. One confirmed job does not verify the others.`}
        </p>
        {candidate.experience.length ? (
          <ul className="mt-4 space-y-4">
            {candidate.experience.map((role) => {
              const status = verificationStatus(role);
              return (
                <li key={role.id} className="rounded-lg border border-border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{role.title}</p>
                    <Badge tone={VERIFICATION_TONE[status]}>{VERIFICATION_LABEL[status]}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {role.employer}
                    {role.startDate ? ` · ${role.startDate.slice(0, 7)}` : ""}
                    {role.endDate ? ` – ${role.endDate.slice(0, 7)}` : role.startDate ? " – present" : ""}
                  </p>
                  <ExperienceVerification entry={role} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            Add a role on your <Link href="/candidate/profile" className="text-primary hover:underline">profile</Link> before you can request confirmation.
          </p>
        )}
      </section>

      <section id="qualifications" className="mt-4 scroll-mt-24 rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Verify qualifications</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          No qualification issuer or licence register is connected. A certificate upload stays “evidence uploaded” until a real issuer check or an authorised review exists. Nothing on this page marks a qualification verified.
        </p>
        <ul className="mt-4 space-y-3">
          {candidate.qualifications.map((item) => {
            const status = qualificationCentreStatus(item);
            const timing = credentialTiming(item.expiresAt);
            return (
              <li key={`${item.name}-${item.number ?? item.achievedAt ?? ""}`} className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">{item.name}</p>
                  <p className="text-xs text-muted-foreground">{item.issuer || "Issuer not added"}{timing === "soon" ? " · expires within 60 days" : ""}</p>
                </div>
                <Badge tone={status === "expired" ? "warning" : "outline"}>{QUALIFICATION_STATUS_LABEL[status]}</Badge>
              </li>
            );
          })}
          {(candidate.education ?? []).map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">{item.credential || "Education"}</p>
                <p className="text-xs text-muted-foreground">{item.school}</p>
              </div>
              <Badge tone="outline">Candidate provided</Badge>
            </li>
          ))}
        </ul>
        {candidate.qualifications.length + (candidate.education?.length ?? 0) === 0 ? <p className="mt-3 text-sm text-muted-foreground">No qualifications, licences or education yet.</p> : null}
        <Button asChild variant="secondary" size="sm" className="mt-4">
          <Link href="/candidate/profile">Add or edit on your profile</Link>
        </Button>
      </section>

      <section id="skills" className="mt-4 scroll-mt-24 rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Skills and experience</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Typing a skill does not verify it. An employer who already employs you on Matchbase can confirm a skill from their workplace. There is no independent assessment, and this page cannot mark a skill confirmed.
        </p>
        {skills.length ? (
          <ul className="mt-4 space-y-2">
            {skills.map((skill) => (
              <li key={skill.name} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">{skill.name}</span>
                <Badge tone={skill.level === "employer_confirmed" ? "positive" : skill.level === "supported_by_employment" ? "intelligence" : "outline"}>
                  {SKILL_LEVEL_LABEL[skill.level]}
                  {skill.detail && skill.level !== "declared" ? ` · ${skill.detail}` : ""}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No skills on your profile yet.</p>
        )}
      </section>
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
  tone: "positive" | "outline";
  action: string;
}) {
  return (
    <a href={href} className="rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-medium">{title}</h2>
        <Badge tone={tone}>{status}</Badge>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{body}</p>
      <p className="mt-3 text-sm text-primary">{action}</p>
    </a>
  );
}
