import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { SKILL_LEVEL_LABEL, skillCentreLevels } from "@/lib/profile/verification-centre";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Skills and experience" };

const TONE = {
  employer_confirmed: "positive",
  supported_by_employment: "intelligence",
  supported_by_qualification: "intelligence",
  declared: "outline",
} as const;

export default async function SkillsEvidencePage() {
  const { candidate } = await requireCandidate();
  const skills = skillCentreLevels({
    skills: candidate.skills,
    experience: candidate.experience,
    qualifications: candidate.qualifications,
    skillOffers: candidate.skillOffers,
  });
  return (
    <section className="mx-auto max-w-xl">
      <Link href="/candidate/verify" className="text-sm text-primary hover:underline">
        Verification overview
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">Skills and experience</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        This page explains where a skill came from. Typing a skill, or accepting one informally, does not verify it. Matchbase does not run an independent skill assessment, and there is no verified-skill badge.
      </p>
      {skills.length ? (
        <ul className="mt-6 space-y-3">
          {skills.map((skill) => (
            <li key={skill.name} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3">
              <span className="text-sm">{skill.name}</span>
              <Badge tone={TONE[skill.level]}>
                {SKILL_LEVEL_LABEL[skill.level]}
                {skill.detail && skill.level !== "declared" ? ` · ${skill.detail}` : ""}
              </Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          No skills on your profile yet. Add them on your <Link href="/candidate/profile" className="text-primary hover:underline">profile</Link>.
        </p>
      )}
      <dl className="mt-6 space-y-2 text-sm text-muted-foreground">
        <div>
          <dt className="font-medium text-foreground">Candidate declared</dt>
          <dd>You typed this skill. Nobody else has confirmed it.</dd>
        </div>
        <div>
          <dt className="font-medium text-foreground">Employer confirmed</dt>
          <dd>An employer who already employs you on Matchbase confirmed it, and you accepted that confirmation.</dd>
        </div>
        <div>
          <dt className="font-medium text-foreground">Supported by verified employment</dt>
          <dd>The skill is listed on a role an employer has confirmed. The skill itself was not separately assessed.</dd>
        </div>
        <div>
          <dt className="font-medium text-foreground">Supported by verified qualification</dt>
          <dd>Shown only when an issuer-verified credential has the same name as the skill.</dd>
        </div>
      </dl>
    </section>
  );
}
