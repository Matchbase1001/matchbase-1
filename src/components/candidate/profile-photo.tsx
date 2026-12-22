"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { PROFILE_PHOTO_ACCEPT, preparePhotoForUpload, profilePhotoUploadError } from "@/lib/profile-photo";
import { removeProfilePhoto, uploadProfilePhoto } from "@/server/actions/candidate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";

export function ProfilePhotoUpload({ name, uploadedAt }: { name: string; uploadedAt?: string }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [fileName, setFileName] = useState("");
  const [pending, start] = useTransition();
  const [removing, setRemoving] = useState(false);
  const src = uploadedAt ? `/candidate/profile/photo?v=${encodeURIComponent(uploadedAt)}` : "";

  const upload = (formData: FormData) =>
    start(async () => {
      setRemoving(false);
      const file = formData.get("photo");
      if (file instanceof File) {
        const prepared = await preparePhotoForUpload(file);
        if ("error" in prepared) {
          toast.error(prepared.error);
          return;
        }
        formData.set("photo", prepared.file);
      }
      try {
        const res = await uploadProfilePhoto(formData);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success("Photo saved");
        setFileName("");
        formRef.current?.reset();
        router.refresh();
      } catch (err) {
        toast.error(profilePhotoUploadError(err));
      }
    });

  const remove = () => {
    setRemoving(true);
    start(async () => {
      const res = await removeProfilePhoto();
      setRemoving(false);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Photo removed");
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile photo</CardTitle>
        <CardDescription>Shown on My Dashboard and when an employer opens your application. It is not used for matching.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-start">
        {src ? (
          <img src={src} alt={`${name} profile photo`} className="size-24 rounded-full border border-border object-cover" />
        ) : (
          <div className="flex size-24 items-center justify-center rounded-full border border-dashed border-border-strong bg-surface-subtle text-xs text-muted-foreground">No photo</div>
        )}
        <div className="min-w-0 flex-1 space-y-4">
          <form ref={formRef} action={upload} className="space-y-3">
            <Field
              label={uploadedAt ? "Replace your photo" : "Choose a photo from your computer"}
              htmlFor="profile-photo"
              required={!uploadedAt}
              hint="Any common photo, including JPEG, PNG, WEBP, and HEIC, up to 8 MB."
            >
              <Input
                id="profile-photo"
                name="photo"
                type="file"
                required={!uploadedAt}
                accept={PROFILE_PHOTO_ACCEPT}
                className="h-auto py-1.5"
                disabled={pending}
                onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
              />
            </Field>
            {fileName ? <p className="text-xs text-muted-foreground">Selected: {fileName}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending || !fileName}>
                <Upload /> {pending && !removing ? "Uploading…" : uploadedAt ? "Replace photo" : "Upload photo"}
              </Button>
              {uploadedAt ? (
                <Button type="button" variant="ghost" disabled={pending} onClick={remove}>
                  <Trash2 /> Remove
                </Button>
              ) : null}
            </div>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}
