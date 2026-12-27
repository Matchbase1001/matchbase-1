"use client";

import { InlineProfileField, ProfilePhotoButton } from "@/components/candidate/profile-inline";
import { Avatar } from "@/components/ui/misc";

export function ProfileHero({
  name,
  headline,
  photoUrl,
  editable,
  location,
  status,
  currentRole,
  highlights,
  completion,
  children,
}: {
  name: string;
  headline: string;
  photoUrl?: string;
  coverPreset?: string;
  coverImageUrl?: string;
  editable?: boolean;
  location?: string;
  status?: string;
  currentRole?: string;
  highlights: string[];
  completion?: { label: string; done: boolean }[];
  children?: React.ReactNode;
}) {
  return (
    <article className="rounded-3xl border border-card-border bg-surface shadow-card">
      <div className="px-5 pt-6 pb-6 sm:px-8">
        <div className="inline-flex rounded-full bg-surface p-1 shadow-sm">
          {editable ? (
            <ProfilePhotoButton name={name} photoUrl={photoUrl} size="lg" />
          ) : photoUrl ? (
            <img src={photoUrl} alt={`${name} profile photo`} className="size-24 rounded-full object-cover sm:size-28" />
          ) : (
            <Avatar name={name} tone="primary" className="size-24 text-2xl sm:size-28 sm:text-3xl" />
          )}
        </div>
        <div className="mt-4 max-w-3xl">
          {editable ? (
            <InlineProfileField field="fullName" value={name} prominent />
          ) : (
            <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{name}</h2>
          )}
          {editable ? (
            <InlineProfileField field="headline" value={headline} />
          ) : headline ? (
            <p className="mt-1 text-lg text-foreground/80">{headline}</p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">No headline yet.</p>
          )}
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {location ? <span>{location}</span> : null}
            {status ? <span>{status}</span> : null}
            {currentRole ? <span>{currentRole}</span> : null}
          </p>
          {highlights.length ? (
            <ul className="mt-4 flex flex-wrap gap-2">
              {highlights.map((item) => (
                <li key={item} className="rounded-full bg-primary-soft px-3 py-1 text-sm font-medium text-primary">
                  {item}
                </li>
              ))}
            </ul>
          ) : null}
          {editable && completion ? <Completion items={completion} /> : null}
          {children}
        </div>
      </div>
    </article>
  );
}

function Completion({ items }: { items: { label: string; done: boolean }[] }) {
  const remaining = items.filter((item) => !item.done);
  if (remaining.length === 0) return <p className="mt-4 text-sm text-muted-foreground">Profile basics are in place.</p>;
  return (
    <p className="mt-4 text-sm text-muted-foreground">
      Still to add: {remaining.map((item) => item.label.toLowerCase()).join(", ")}.
    </p>
  );
}
