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
    <article className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <div className="shrink-0">
          {editable ? (
            <ProfilePhotoButton name={name} photoUrl={photoUrl} size="lg" />
          ) : photoUrl ? (
            <img src={photoUrl} alt={`${name} profile photo`} className="size-24 rounded-full object-cover sm:size-28" />
          ) : (
            <Avatar name={name} tone="primary" className="size-24 text-2xl sm:size-28 sm:text-3xl" />
          )}
        </div>
        <div className="min-w-0 flex-1">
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
            <ul className="mt-3 flex flex-wrap gap-2">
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
