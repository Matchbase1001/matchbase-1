"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { removeProfileResume, uploadProfileResume } from "@/server/actions/candidate";
import { formatDate } from "@/lib/utils";
import { DocumentOpenLink } from "@/components/applications/resume-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";

export interface SavedResume {
  fileName: string;
  sizeBytes: number;
  uploadedAt: string;
}

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ResumeUpload({ current }: { current: SavedResume | null }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [fileName, setFileName] = useState("");
  const [pending, start] = useTransition();
  const [removing, setRemoving] = useState(false);

  const upload = (formData: FormData) =>
    start(async () => {
      setRemoving(false);
      const res = await uploadProfileResume(formData);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Resume uploaded");
      setFileName("");
      formRef.current?.reset();
      router.refresh();
    });

  const remove = () =>
    start(async () => {
      setRemoving(true);
      const res = await removeProfileResume();
      setRemoving(false);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Resume removed");
      router.refresh();
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Upload your resume</CardTitle>
        <CardDescription>
          Choose a PDF or DOCX from your computer, up to 5 MB. It stays on your profile and is attached when you apply.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {current ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0">
                <DocumentOpenLink
                  href="/candidate/profile/resume"
                  fileName={current.fileName}
                  mimeType={current.fileName.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
                  className="block truncate text-sm font-medium text-primary hover:underline"
                />
                <p className="text-xs text-muted-foreground">
                  {fileSize(current.sizeBytes)} · uploaded {formatDate(current.uploadedAt)}
                </p>
              </div>
            </div>
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={remove}>
              <Trash2 /> Remove
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No resume uploaded yet.</p>
        )}

        <form ref={formRef} action={upload} className="space-y-3">
          <Field label={current ? "Replace with a file from your computer" : "Choose a file from your computer"} htmlFor="profile-resume" required={!current} hint="PDF or DOCX. It's private: only you and employers you've applied to can open it, and they see your latest version.">
            <Input
              id="profile-resume"
              name="resume"
              type="file"
              required
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="h-auto py-1.5"
              disabled={pending}
              onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
            />
          </Field>
          {fileName ? <p className="text-xs text-muted-foreground">Selected: {fileName}</p> : null}
          <Button type="submit" disabled={pending || !fileName}>
            <Upload /> {pending && !removing ? "Uploading…" : current ? "Replace resume" : "Upload resume"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
