"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { PROFILE_PHOTO_ACCEPT, preparePhotoForUpload, profilePhotoUploadError } from "@/lib/profile-photo";
import { updateProfileField, uploadProfilePhoto } from "@/server/actions/candidate";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form-controls";
import { Avatar } from "@/components/ui/misc";

export function ProfilePhotoButton({ name, photoUrl, size = "md" }: { name: string; photoUrl?: string; size?: "md" | "lg" }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const upload = (file: File | undefined) => {
    if (!file) return;
    start(async () => {
      const prepared = await preparePhotoForUpload(file);
      if ("error" in prepared) {
        toast.error(prepared.error);
        return;
      }
      const body = new FormData();
      body.set("photo", prepared.file);
      try {
        const res = await uploadProfilePhoto(body);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success("Photo saved");
        router.refresh();
      } catch (err) {
        toast.error(profilePhotoUploadError(err));
      }
    });
  };

  const box = size === "lg" ? "size-24 sm:size-28" : "size-20";
  const type = size === "lg" ? "text-2xl sm:text-3xl" : "text-xl";
  return (
    <label className={`group relative block ${box} shrink-0 cursor-pointer`}>
      {photoUrl ? <img src={photoUrl} alt={`${name} profile photo`} className={`${box} rounded-full object-cover`} /> : <Avatar name={name} tone="primary" className={`${box} ${type}`} />}
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-navy/70 px-1 text-center text-[11px] leading-tight font-medium text-white opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        {pending ? "Uploading…" : "Choose photo"}
      </span>
      <input
        type="file"
        accept={PROFILE_PHOTO_ACCEPT}
        className="sr-only"
        aria-label="Choose a profile photo"
        disabled={pending}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          upload(file);
        }}
      />
    </label>
  );
}

export function InlineProfileField({ field, value, prominent }: { field: "fullName" | "headline" | "summary"; value: string; prominent?: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [pending, start] = useTransition();

  const cancel = () => {
    setDraft(value);
    setEditing(false);
  };

  const save = () =>
    start(async () => {
      const res = await updateProfileField(field, draft);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Saved");
      setEditing(false);
      router.refresh();
    });

  const editButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
    >
      <Pencil /> Edit
    </Button>
  );

  if (field === "summary") {
    return (
      <section className="mt-6">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">Description</h3>
          {editing ? null : editButton}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Write about your years of experience, the industry you work in, or the skills you bring. You can also mention achievements or what you did in earlier jobs.
        </p>
        {editing ? (
          <FieldEditor multiline value={draft} pending={pending} onChange={setDraft} onSave={save} onCancel={cancel} label="Description" />
        ) : value ? (
          <p className="mt-2 text-sm whitespace-pre-line">{value}</p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">No description yet.</p>
        )}
      </section>
    );
  }

  if (field === "fullName") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {editing ? (
          <FieldEditor value={draft} pending={pending} onChange={setDraft} onSave={save} onCancel={cancel} label="Name" />
        ) : (
          <>
            <h2 className={prominent ? "text-3xl font-semibold tracking-tight text-balance sm:text-4xl" : "text-2xl font-semibold tracking-tight"}>{value}</h2>
            {editButton}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      {editing ? (
        <FieldEditor value={draft} pending={pending} onChange={setDraft} onSave={save} onCancel={cancel} label="Headline" />
      ) : (
        <>
          {value ? <p className="text-lg text-foreground/80">{value}</p> : <p className="text-sm text-muted-foreground">No headline yet.</p>}
          {editButton}
        </>
      )}
    </div>
  );
}

function FieldEditor({
  value,
  pending,
  multiline,
  label,
  onChange,
  onSave,
  onCancel,
}: {
  value: string;
  pending: boolean;
  multiline?: boolean;
  label: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="w-full space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      {multiline ? (
        <Textarea aria-label={label} value={value} disabled={pending} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input aria-label={label} value={value} disabled={pending} onChange={(e) => onChange(e.target.value)} />
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
