"use client";

import { Briefcase, MapPin } from "lucide-react";
import { InlineProfileField, ProfilePhotoButton } from "@/components/candidate/profile-inline";
import { profileCardClass } from "@/components/candidate/profile-chrome";
import { Avatar } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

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
    <article className={profileCardClass}>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <div className="shrink-0">
          {editable ? (
            <ProfilePhotoButton name={name} photoUrl={photoUrl} size="lg" />
          ) : photoUrl ? (
            <img src={photoUrl} alt={`${name} profile photo`} className="size-24 rounded-full object-cover ring-4 ring-primary-soft sm:size-28" />
          ) : (
            <Avatar name={name} tone="primary" className="size-24 text-2xl ring-4 ring-primary-soft sm:size-28 sm:text-3xl" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          {editable ? (
            <InlineProfileField field="fullName" value={name} prominent />
          ) : (
            <h2 className="text-3xl font-semibold tracking-tight text-balance text-navy sm:text-4xl">{name}</h2>
          )}
          {editable ? (
            <InlineProfileField field="headline" value={headline} />
          ) : headline ? (
            <p className="mt-1 text-lg text-foreground/80">{headline}</p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">No headline yet.</p>
          )}
          {location || status || currentRole ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {location ? (
                <li className="inline-flex items-center gap-1.5 rounded-lg bg-surface-subtle px-2.5 py-1 text-xs font-medium text-foreground">
                  <MapPin className="size-3.5 text-muted-foreground" aria-hidden />
                  {location}
                </li>
              ) : null}
              {status ? <li className="rounded-lg bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary">{status}</li> : null}
              {currentRole ? (
                <li className="inline-flex items-center gap-1.5 rounded-lg bg-surface-subtle px-2.5 py-1 text-xs font-medium text-foreground">
                  <Briefcase className="size-3.5 text-muted-foreground" aria-hidden />
                  {currentRole}
                </li>
              ) : null}
            </ul>
          ) : null}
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
  const done = items.filter((item) => item.done).length;
  const remaining = items.filter((item) => !item.done);
  const width = ["w-0", "w-1/5", "w-2/5", "w-3/5", "w-4/5", "w-full"][done] ?? "w-full";
  if (remaining.length === 0) {
    return <p className="mt-4 inline-flex rounded-full bg-positive-bg px-3 py-1 text-xs font-medium text-positive-fg">Profile basics are in place</p>;
  }
  return (
    <div className="mt-4 max-w-md">
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>
          {done} of {items.length} basics added
        </span>
        <span>Still to add: {remaining.map((item) => item.label.toLowerCase()).join(", ")}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-neutral-bg">
        <div className={cn("h-full rounded-full bg-primary", width)} />
      </div>
    </div>
  );
}
