"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { removeProfileResume, uploadProfileResume } from "@/server/actions/candidate";
import { formatDate } from "@/lib/utils";
import { DocumentOpenLink } from "@/components/applications/resume-button";
import { Button } from "@/components/ui/button";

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
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <h3 className="text-sm font-semibold">Resume</h3>
      <p className="mt-1 text-sm text-muted-foreground">A PDF or DOCX, up to 4 MB. It stays on your profile and is attached when you apply. Only you and employers you&apos;ve applied to can open it.</p>
      <div className="mt-4 space-y-3">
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
        ) : null}

        <form ref={formRef} action={upload} className="flex flex-wrap items-center gap-3">
          <input
            id="profile-resume"
            name="resume"
            type="file"
            required
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            disabled={pending}
            onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
          />
          <label
            htmlFor="profile-resume"
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm font-medium hover:bg-neutral-bg"
          >
            <FileText className="size-4" aria-hidden /> {current ? "Choose a new file" : "Choose a file"}
          </label>
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{fileName || (current ? "No new file chosen" : "No resume uploaded yet")}</span>
          <Button type="submit" size="sm" disabled={pending || !fileName}>
            <Upload /> {pending && !removing ? "Uploading…" : current ? "Replace" : "Upload"}
          </Button>
        </form>
      </div>
    </section>
  );
}
