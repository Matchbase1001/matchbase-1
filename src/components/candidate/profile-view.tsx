import Link from "next/link";
import { MessageCircle } from "lucide-react";
import type { Candidate } from "@/lib/domain/types";
import { openEmployerChat } from "@/server/actions/chat";
import { ContactInfo, ContactInfoButton, ContactInfoDetails } from "@/components/candidate/contact-info";
import { InlineProfileField, ProfilePhotoButton } from "@/components/candidate/profile-inline";
import { ProfileSections } from "@/components/candidate/profile-sections";
import { Button } from "@/components/ui/button";
import { Avatar, DemoNotice } from "@/components/ui/misc";

/** Profile shown on the candidate My Dashboard page and when an employer opens an application. */
export function CandidateProfileView({
  candidate,
  email,
  photoUrl,
  demo,
  preview,
  editable,
  messageHref,
  messageApplicationId,
  extraActions,
}: {
  candidate: Pick<Candidate, "fullName" | "headline" | "summary" | "phone" | "experience" | "skills" | "education" | "interests" | "qualifications" | "location" | "createdAt">;
  email: string;
  photoUrl?: string;
  demo?: boolean;
  /** Same card an employer sees, without opening a real chat. */
  preview?: boolean;
  /** Candidate can change photo, name, headline, and description on My Dashboard. */
  editable?: boolean;
  /** Candidate opens their chat list. */
  messageHref?: string;
  /** Employer opens the chat room for this application. */
  messageApplicationId?: string;
  /** Extra buttons beside the name, such as the applicant's resume. */
  extraActions?: React.ReactNode;
}) {
  return (
    <ContactInfo email={email} phone={candidate.phone} locationLabel={candidate.location?.label} locationCity={candidate.location?.city} memberSince={candidate.createdAt} editable={editable}>
      <div className="space-y-4">
        <article className="rounded-xl border border-border bg-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              {editable ? (
                <ProfilePhotoButton name={candidate.fullName} photoUrl={photoUrl} />
              ) : photoUrl ? (
                <img src={photoUrl} alt={`${candidate.fullName} profile photo`} className="size-20 shrink-0 rounded-full object-cover" />
              ) : (
                <Avatar name={candidate.fullName} tone="primary" className="size-20 text-xl" />
              )}
              <div className="min-w-0">
                {editable ? (
                  <InlineProfileField field="fullName" value={candidate.fullName} />
                ) : (
                  <h2 className="text-2xl font-semibold tracking-tight">{candidate.fullName}</h2>
                )}
                {editable ? (
                  <InlineProfileField field="headline" value={candidate.headline} />
                ) : candidate.headline ? (
                  <p className="mt-1 text-[15px]">{candidate.headline}</p>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">No headline yet.</p>
                )}
                {demo && !preview ? (
                  <div className="mt-2">
                    <DemoNotice>Fictional candidate profile</DemoNotice>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {extraActions}
              <ContactInfoButton />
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
          </div>

          {editable ? (
            <InlineProfileField field="summary" value={candidate.summary} />
          ) : (
            <section className="mt-6">
              <h3 className="text-sm font-semibold">Description</h3>
              {candidate.summary ? <p className="mt-2 whitespace-pre-line text-sm">{candidate.summary}</p> : <p className="mt-2 text-sm text-muted-foreground">No description yet.</p>}
            </section>
          )}

          <ContactInfoDetails />
        </article>

        <ProfileSections
          editable={editable}
          experience={candidate.experience}
          education={candidate.education ?? []}
          skills={candidate.skills}
          interests={candidate.interests ?? []}
          qualifications={candidate.qualifications}
        />
      </div>
    </ContactInfo>
  );
}
