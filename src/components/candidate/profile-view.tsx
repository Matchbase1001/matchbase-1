import Link from "next/link";
import { BadgeCheck, CalendarClock, FileText, MessageCircle, SlidersHorizontal } from "lucide-react";
import type { Candidate } from "@/lib/domain/types";
import { ARRANGEMENT_LABELS, EMPLOYMENT_TYPE_LABELS, SEARCH_STATUS_LABELS } from "@/lib/domain/labels";
import { summariseAvailability } from "@/lib/domain/time";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { profileCompletion, shareableExperience, shareableQualification } from "@/lib/profile/passport";
import { passportCounts } from "@/lib/profile/verification-centre";
import { openEmployerChat } from "@/server/actions/chat";
import { ContactInfo, ContactInfoButton, ContactInfoDetails } from "@/components/candidate/contact-info";
import { InlineProfileField } from "@/components/candidate/profile-inline";
import { ProfileCard, ProfileSectionHeader } from "@/components/candidate/profile-chrome";
import { ProfileHero } from "@/components/candidate/profile-hero";
import { ProfileSections } from "@/components/candidate/profile-sections";
import { Button } from "@/components/ui/button";

type Audience = "owner" | "applicant" | "discoverable";

/** Profile shown to the candidate, to an employer with an application, and as a shareable talent passport. */
export function CandidateProfileView({
  candidate,
  email,
  photoUrl,
  preview,
  editable,
  discoverable,
  alias,
  messageHref,
  messageApplicationId,
  extraActions,
  availabilityHref,
  preferencesHref,
  hideVerify,
  hidePreferences,
  mainExtra,
}: {
  candidate: Pick<
    Candidate,
    | "fullName"
    | "headline"
    | "summary"
    | "phone"
    | "experience"
    | "skills"
    | "education"
    | "interests"
    | "qualifications"
    | "location"
    | "createdAt"
    | "searchStatus"
    | "preferences"
    | "availability"
    | "cover"
    | "identityVerification"
    | "languages"
    | "skillOffers"
  >;
  email: string;
  photoUrl?: string;
  coverImageUrl?: string;
  /** Same card an employer sees, without opening a real chat. */
  preview?: boolean;
  /** Candidate can change photo, name, headline, and description on My Dashboard. */
  editable?: boolean;
  /** Talent search. Alias, no contact, no files, no weekly grid. */
  discoverable?: boolean;
  alias?: string;
  messageHref?: string;
  messageApplicationId?: string;
  extraActions?: React.ReactNode;
  availabilityHref?: string;
  preferencesHref?: string;
  /** Private beta removes every way into candidate verification. */
  hideVerify?: boolean;
  /** Private beta keeps Preferences visible and unavailable. */
  hidePreferences?: boolean;
  /** Extra cards at the end of the main column (the owner's résumé upload). */
  mainExtra?: React.ReactNode;
}) {
  const audience: Audience = editable ? "owner" : discoverable ? "discoverable" : "applicant";
  const name = audience === "discoverable" ? alias || "Candidate" : candidate.fullName;
  const maskCurrent = audience === "discoverable";
  const experience = candidate.experience.map((entry) => (audience === "owner" ? entry : shareableExperience(entry, maskCurrent)));
  const qualifications = audience === "owner" ? candidate.qualifications : candidate.qualifications.map(shareableQualification);
  const current = candidate.experience.find((entry) => !entry.endDate);
  const currentRole = current
    ? `${current.title}${audience === "discoverable" ? "" : current.employer ? ` · ${current.employer}` : ""}`
    : undefined;
  const completion = profileCompletion(candidate);
  const location = audience === "discoverable" ? candidate.location.city : candidate.location.label || candidate.location.city;

  const hero = (
    <ProfileHero
      name={name}
      headline={candidate.headline}
      photoUrl={audience === "discoverable" ? undefined : photoUrl}
      editable={editable}
      location={location}
      status={candidate.searchStatus ? SEARCH_STATUS_LABELS[candidate.searchStatus] : undefined}
      currentRole={currentRole}
      highlights={candidate.skills.slice(0, 3)}
      completion={editable ? completion : undefined}
    >
      <div className="mt-4 flex flex-wrap gap-2">
        {editable && !hideVerify ? (
          <Button asChild>
            <Link href="/candidate/verify">
              <BadgeCheck /> Verify my account
            </Link>
          </Button>
        ) : null}
        {extraActions}
        {audience !== "discoverable" ? <ContactInfoButton /> : null}
        {messageHref ? (
          <Button asChild>
            <Link href={messageHref}>
              <MessageCircle /> Message
            </Link>
          </Button>
        ) : messageApplicationId ? (
          <form action={openEmployerChat}>
            <input type="hidden" name="applicationId" value={messageApplicationId} />
            <Button type="submit">
              <MessageCircle /> Message
            </Button>
          </form>
        ) : preview ? (
          <Button type="button">
            <MessageCircle /> Message
          </Button>
        ) : null}
      </div>
    </ProfileHero>
  );

  const counts = editable
    ? passportCounts({
        experience: candidate.experience,
        identity: candidate.identityVerification,
      })
    : null;
  const body = (
    <div className="space-y-4">
      {hero}
      {counts && !hideVerify ? (
        <Link
          href="/candidate/verify"
          className="flex items-center gap-3 rounded-3xl border border-card-border bg-surface p-4 shadow-card transition-colors hover:border-border-strong"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <BadgeCheck className="size-5" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-navy">Verification</span>
            <span className="mt-0.5 block text-sm text-muted-foreground">
              {identityIsVerified(candidate.identityVerification) ? "Identity verified" : "Identity not verified"} · {counts.employment.employerVerified} employer-verified roles
            </span>
          </span>
        </Link>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          {editable ? (
            <InlineProfileField field="summary" value={candidate.summary} />
          ) : (
            <ProfileCard>
              <ProfileSectionHeader icon={FileText} title="Description" />
              {candidate.summary ? (
                <p className="mt-4 whitespace-pre-line text-sm leading-6">{candidate.summary}</p>
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">No description yet.</p>
              )}
            </ProfileCard>
          )}
          {audience !== "discoverable" ? <ContactInfoDetails /> : null}
          <ProfileSections
            editable={editable}
            showEvidence={audience === "owner"}
            experience={experience}
            education={candidate.education ?? []}
            skills={candidate.skills}
            languages={candidate.languages ?? []}
            interests={candidate.interests ?? []}
            qualifications={qualifications}
            skillOffers={audience === "owner" ? candidate.skillOffers : undefined}
            confirmedSkills={
              audience === "owner"
                ? undefined
                : (candidate.skillOffers ?? []).filter((offer) => offer.acceptedAt && !offer.declinedAt).map((offer) => offer.name)
            }
          />
          {mainExtra}
        </div>
        <aside className="space-y-4">
          <ProfileCard>
            <ProfileSectionHeader icon={SlidersHorizontal} title="Career preferences" />
            <PreferenceSummary preferences={candidate.preferences} />
            {editable && hidePreferences ? (
              <p className="mt-4 inline-flex cursor-not-allowed items-center gap-1.5 text-sm font-medium text-muted-foreground/45">
                Preferences
                <span className="text-[10px] font-medium">Coming soon</span>
              </p>
            ) : editable && preferencesHref ? (
              <Button asChild variant="secondary" size="sm" className="mt-4">
                <Link href={preferencesHref}>Edit preferences</Link>
              </Button>
            ) : null}
          </ProfileCard>
          <ProfileCard>
            <ProfileSectionHeader icon={CalendarClock} title="Availability" />
            <p className="mt-4 text-sm text-muted-foreground">{summariseAvailability(candidate.availability)}</p>
            {editable && availabilityHref ? (
              <Button asChild variant="secondary" size="sm" className="mt-4">
                <Link href={availabilityHref}>Edit availability</Link>
              </Button>
            ) : null}
          </ProfileCard>
        </aside>
      </div>
    </div>
  );

  if (audience === "discoverable") return body;
  return (
    <ContactInfo email={email} phone={candidate.phone} locationLabel={candidate.location?.label} locationCity={candidate.location?.city} memberSince={candidate.createdAt} editable={editable}>
      {body}
    </ContactInfo>
  );
}

function PreferenceSummary({ preferences }: { preferences?: Candidate["preferences"] }) {
  if (!preferences) return <p className="mt-4 text-sm text-muted-foreground">No preferences shared.</p>;
  const kinds = [...preferences.employmentTypes.map((type) => EMPLOYMENT_TYPE_LABELS[type]), ...preferences.arrangements.map((item) => ARRANGEMENT_LABELS[item])];
  return (
    <div className="mt-4 space-y-2 text-sm">
      {preferences.desiredTitles.length ? <p className="font-medium text-navy">{preferences.desiredTitles.join(", ")}</p> : null}
      {preferences.industries.length ? <p className="text-muted-foreground">{preferences.industries.join(", ")}</p> : null}
      {kinds.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {kinds.map((kind) => (
            <li key={kind} className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary">
              {kind}
            </li>
          ))}
        </ul>
      ) : null}
      {preferences.weeklyHours ? (
        <p className="text-muted-foreground">
          {preferences.weeklyHours.min}–{preferences.weeklyHours.max} hours a week
        </p>
      ) : null}
    </div>
  );
}
