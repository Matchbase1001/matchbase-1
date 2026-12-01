import type { Metadata } from "next";
import { Check, ClipboardCheck, Info, Layers, UserRound } from "lucide-react";
import { ME_VIEWS, SectionSubnav } from "@/components/shell/section-subnav";
import { StartVerificationDialog, type VerificationCheck } from "@/components/verification/start-verification-dialog";
import { identityCentreLabel, passportCounts } from "@/lib/profile/verification-centre";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { cn } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";
import { getIdentityProvider } from "@/server/verification/providers";

export const metadata: Metadata = { title: "Verify my account" };

const POINTS = [
  {
    icon: UserRound,
    title: "What gets verified?",
    body: "Your identity, employment roles and qualifications can be confirmed and stored on your profile.",
  },
  {
    icon: Layers,
    title: "How it helps you",
    body: "Confirmed roles can support the skills you list, so employers can see real, proven experience.",
  },
  {
    icon: ClipboardCheck,
    title: "Important to know",
    body: "It is not a score and does not rate your performance. Your profile is fully verified when your identity, one role and one qualification are confirmed.",
  },
];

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
  const identityVerified = identityIsVerified(candidate.identityVerification);
  const complete = identityVerified && employment.employerVerified > 0 && counts.qualificationsVerified > 0;
  const identityState: PreviewState = identityVerified ? "done" : identity.label === "In progress" || identity.label === "Processing" ? "progress" : "open";
  const checks: VerificationCheck[] = [
    {
      href: "/candidate/verify/identity",
      title: "Identity",
      detail: "A provider confirms you are the person on this profile. Employers see the result, not the document.",
      status: identity.label,
      tone: identity.tone,
    },
    {
      href: "/candidate/verify/employment",
      title: "Employment",
      detail: "Ask a previous or current employer to confirm one role.",
      status: employment.employerVerified ? `${employment.employerVerified} employer verified` : "No roles verified",
      tone: employment.employerVerified ? "positive" : "outline",
    },
    {
      href: "/candidate/verify/qualifications",
      title: "Qualifications",
      detail: "An issuer confirms a certificate or licence. Uploading a file does not verify it.",
      status: counts.qualificationsVerified ? `${counts.qualificationsVerified} verified` : "None verified",
      tone: counts.qualificationsVerified ? "positive" : "outline",
    },
    {
      href: "/candidate/verify/skills",
      title: "Skills",
      detail: "See which skills you declared and which an employer has confirmed.",
      status: counts.skillsConfirmed ? `${counts.skillsConfirmed} employer confirmed` : "Candidate declared",
      tone: counts.skillsConfirmed ? "positive" : "outline",
    },
  ];
  const status = statusLine({
    complete,
    identityVerified,
    identityLabel: identity.label,
    roles: employment.employerVerified,
    qualifications: counts.qualificationsVerified,
    skills: counts.skillsConfirmed,
  });

  return (
    <>
      <SectionSubnav label="Me" items={ME_VIEWS} className="lg:hidden" />
      <div className="@container">
      <div className="grid items-center gap-8 @2xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div>
          <p className="text-sm font-medium text-primary">Me</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight text-navy">Verify my account</h1>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
            Confirmed information adds trust to your profile and helps employers see the full picture when you apply. You can still apply for jobs without completing verification.
          </p>
          <ul className="mt-8 space-y-6">
            {POINTS.map((point) => (
              <li key={point.title} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary">
                  <point.icon className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-navy">{point.title}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{point.body}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-8 border-t border-border pt-5">
            <p className="flex gap-2 text-sm leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <span className="font-semibold text-foreground">Current status:</span> {status}
              </span>
            </p>
          </div>
          <div className="mt-6">
            <StartVerificationDialog checks={checks} />
          </div>
        </div>
        <VerifyPreview
          identity={identityState}
          identityLabel={identityState === "done" ? "Verified" : identityState === "progress" ? (identity.label === "Processing" ? "Processing" : "In progress") : identity.label === "Unsuccessful" ? "Unsuccessful" : "Not verified"}
          employment={employment.employerVerified > 0 ? "done" : "open"}
          qualifications={counts.qualificationsVerified > 0 ? "done" : "open"}
        />
      </div>
      </div>
    </>
  );
}

type PreviewState = "done" | "progress" | "open";

function VerifyPreview({
  identity,
  identityLabel,
  employment,
  qualifications,
}: {
  identity: PreviewState;
  identityLabel: string;
  employment: PreviewState;
  qualifications: PreviewState;
}) {
  return (
    <div className="relative mx-auto w-full max-w-sm px-3 pt-6 @2xl:max-w-none" aria-hidden>
      <div className="pointer-events-none absolute -top-6 -right-2 size-28 rounded-full bg-primary-soft blur-2xl" />
      <div className="pointer-events-none absolute -bottom-8 -left-4 size-36 rounded-full bg-primary-soft blur-2xl" />
      <div className="absolute inset-x-6 top-2 bottom-3 rotate-6 rounded-[28px] bg-primary/10" />
      <div className="absolute inset-x-2 top-5 bottom-1 -rotate-3 rounded-[28px] bg-primary-soft" />
      <div className="relative rounded-[28px] border border-border/80 bg-surface p-5 shadow-xl">
        <span className="absolute -top-3 right-6 flex items-end gap-1">
          <span className="block h-4 w-1 rotate-12 rounded-full bg-primary" />
          <span className="mb-1 block h-3 w-1 -rotate-6 rounded-full bg-primary/70" />
        </span>
        <div className="flex items-center gap-3">
          <span className="grid size-12 place-items-center rounded-full bg-primary-soft text-primary">
            <UserRound className="size-5" />
          </span>
          <span className="space-y-2">
            <span className="block h-2.5 w-28 rounded-full bg-neutral-bg" />
            <span className="block h-2.5 w-16 rounded-full bg-neutral-bg" />
          </span>
        </div>
        <ul className="mt-6 space-y-3.5">
          <PreviewRow label="Identity" state={identity} status={identityLabel} />
          <PreviewRow label="Employment" state={employment} status={employment === "done" ? "Verified" : "Not verified"} />
          <PreviewRow label="Qualifications" state={qualifications} status={qualifications === "done" ? "Verified" : "Not verified"} />
        </ul>
      </div>
    </div>
  );
}

function PreviewRow({ label, state, status }: { label: string; state: PreviewState; status: string }) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2.5 text-sm font-semibold text-navy">
        {state === "open" ? (
          <span className="size-4 rounded-full border-2 border-border" />
        ) : (
          <span className="grid size-4 place-items-center rounded-full bg-positive-fg text-white">
            <Check className="size-2.5" strokeWidth={3} />
          </span>
        )}
        {label}
      </span>
      <span
        className={cn(
          "rounded-full px-2.5 py-0.5 text-[11px] font-medium",
          state === "done" ? "bg-positive-bg text-positive-fg" : state === "progress" ? "bg-primary-soft text-primary" : "bg-neutral-bg text-muted-foreground",
        )}
      >
        {status}
      </span>
    </li>
  );
}

function statusLine({
  complete,
  identityVerified,
  identityLabel,
  roles,
  qualifications,
  skills,
}: {
  complete: boolean;
  identityVerified: boolean;
  identityLabel: string;
  roles: number;
  qualifications: number;
  skills: number;
}) {
  if (complete) return "Identity, at least one role, and at least one qualification are confirmed.";
  const identity =
    identityVerified ? "Identity is confirmed" : identityLabel === "In progress" || identityLabel === "Processing" ? "Identity is in progress" : identityLabel === "Unsuccessful" ? "The identity check was unsuccessful" : "Identity is not confirmed";
  const role = roles ? `${roles} ${roles === 1 ? "role is" : "roles are"} confirmed` : "no roles are confirmed";
  const qualification = qualifications ? `${qualifications} ${qualifications === 1 ? "qualification is" : "qualifications are"} confirmed` : "no qualifications are confirmed";
  const skill = skills ? `${skills} ${skills === 1 ? "skill is" : "skills are"} confirmed by an employer` : "skills are still as you declared them";
  return `${identity}. ${role[0].toUpperCase()}${role.slice(1)}, ${qualification}, and ${skill}.`;
}
