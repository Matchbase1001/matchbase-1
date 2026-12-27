"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { CoverArt } from "@/components/candidate/cover-presets";
import { InlineProfileField, ProfilePhotoButton } from "@/components/candidate/profile-inline";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { COVER_PRESETS } from "@/lib/profile/covers";
import { PROFILE_PHOTO_ACCEPT, preparePhotoForUpload, profilePhotoUploadError } from "@/lib/profile-photo";
import { removeProfileCover, setProfileCover, uploadProfileCover } from "@/server/actions/candidate";
import type { CoverPresetId } from "@/lib/domain/types";

export function ProfileHero({
  name,
  headline,
  photoUrl,
  coverPreset,
  coverImageUrl,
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
  coverPreset?: CoverPresetId;
  coverImageUrl?: string;
  editable?: boolean;
  location?: string;
  status?: string;
  currentRole?: string;
  highlights: string[];
  completion?: { label: string; done: boolean }[];
  children?: React.ReactNode;
}) {
  const [picking, setPicking] = useState(false);
  const preset = coverPreset ?? "dusk";

  return (
    <article className="rounded-3xl border border-card-border bg-surface shadow-card">
      <div className="relative h-36 overflow-hidden rounded-t-2xl sm:h-52">
        {coverImageUrl ? (
          <img src={coverImageUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <CoverArt id={preset} className="h-full w-full" />
        )}
        {editable ? (
          <Button type="button" variant="secondary" size="sm" className="absolute top-3 right-3 z-10 bg-surface/95" onClick={() => setPicking((open) => !open)}>
            <ImagePlus /> {picking ? "Close banners" : "Banner"}
          </Button>
        ) : null}
      </div>
      <div className="px-5 pb-6 sm:px-8">
        <div className="relative z-10 mt-5">
          <div className="inline-flex rounded-full bg-surface p-1 shadow-sm">
            {editable ? (
              <ProfilePhotoButton name={name} photoUrl={photoUrl} size="lg" />
            ) : photoUrl ? (
              <img src={photoUrl} alt={`${name} profile photo`} className="size-24 rounded-full object-cover sm:size-28" />
            ) : (
              <Avatar name={name} tone="primary" className="size-24 text-2xl sm:size-28 sm:text-3xl" />
            )}
          </div>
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
        {editable && picking ? <CoverPicker selected={coverImageUrl ? undefined : preset} uploaded={Boolean(coverImageUrl)} onClose={() => setPicking(false)} /> : null}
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

function CoverPicker({ selected, uploaded, onClose }: { selected?: CoverPresetId; uploaded: boolean; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const choose = (id: CoverPresetId) =>
    start(async () => {
      const res = await setProfileCover(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Banner saved");
      router.refresh();
    });

  const clear = () =>
    start(async () => {
      const res = await removeProfileCover();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Banner removed");
      onClose();
      router.refresh();
    });

  const upload = (file: File | undefined) => {
    if (!file) return;
    start(async () => {
      const prepared = await preparePhotoForUpload(file);
      if ("error" in prepared) {
        toast.error(prepared.error);
        return;
      }
      const body = new FormData();
      body.set("cover", prepared.file);
      try {
        const res = await uploadProfileCover(body);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success("Banner saved");
        router.refresh();
      } catch (err) {
        toast.error(profilePhotoUploadError(err));
      }
    });
  };

  return (
    <div className="mt-6 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Choose a profile banner</p>
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={clear}>
          <X /> Remove banner
        </Button>
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {COVER_PRESETS.map((cover) => (
          <li key={cover.id}>
            <button
              type="button"
              disabled={pending}
              onClick={() => choose(cover.id)}
              aria-pressed={!uploaded && selected === cover.id}
              className={`block w-full overflow-hidden rounded-lg border text-left ${!uploaded && selected === cover.id ? "border-primary ring-2 ring-primary" : "border-border"}`}
            >
              <CoverArt id={cover.id} className="h-16 w-full" />
              <span className="block px-2 py-1.5 text-xs font-medium">{cover.label}</span>
            </button>
          </li>
        ))}
      </ul>
      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-primary">
        <ImagePlus className="size-4" /> Upload your own image
        <input
          type="file"
          accept={PROFILE_PHOTO_ACCEPT}
          className="sr-only"
          disabled={pending}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            upload(file);
          }}
        />
      </label>
      <p className="mt-1 text-xs text-muted-foreground">JPEG, PNG, or WebP, up to 8 MB. The preset covers need no photo of your own.</p>
    </div>
  );
}
