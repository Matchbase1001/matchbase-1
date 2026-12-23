"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import { critiqueUploadedResume } from "@/server/actions/premium";

export function ResumeBuilder({
  jobs,
  resume,
  previewText,
  aiReady,
}: {
  jobs: { id: string; title: string; orgName: string }[];
  resume: { fileName: string; mimeType: string };
  previewText: string;
  aiReady: boolean;
}) {
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [critique, setCritique] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pdf = resume.mimeType === "application/pdf";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-56 flex-1 space-y-1 text-sm">
          <span className="font-medium">Job</span>
          <Select aria-label="Job for resume critique" value={jobId} onChange={(event) => setJobId(event.target.value)}>
            <option value="">Choose a job</option>
            {jobs.map((job) => (
              <option key={job.id} value={job.id}>{job.title} · {job.orgName}</option>
            ))}
          </Select>
        </label>
        <Button
          type="button"
          disabled={pending || !jobId || !aiReady}
          onClick={() =>
            start(async () => {
              const res = await critiqueUploadedResume(jobId);
              if (!res.ok) toast.error(res.error);
              else setCritique(res.data?.body ?? "");
            })
          }
        >
          {pending ? "Reading your resume…" : "Critique for this job"}
        </Button>
      </div>
      {!jobId ? <p className="text-sm text-muted-foreground">Choose a job first. Resume Builder critiques the uploaded resume against that job description and position.</p> : null}
      {!aiReady ? <p className="text-sm text-muted-foreground">Written critique needs AI to be configured. Your uploaded resume is still shown below.</p> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="font-semibold">Your uploaded resume</h2>
          <p className="mt-1 text-xs text-muted-foreground">{resume.fileName}</p>
          {pdf ? (
            <iframe title={resume.fileName} src="/candidate/profile/resume" className="mt-3 h-[640px] w-full rounded-lg border border-border bg-background" />
          ) : (
            <pre className="mt-3 max-h-[640px] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-background p-3 text-sm">{previewText || "This DOCX could not be previewed as text. The file is still stored on your profile."}</pre>
          )}
        </section>
        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="font-semibold">Advice and critique</h2>
          <p className="mt-1 text-sm text-muted-foreground">Edit the resume yourself in Canva or whatever tool you use. Resume Builder does not rewrite or replace the uploaded file.</p>
          {critique ? <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed">{critique}</p> : <p className="mt-4 text-sm text-muted-foreground">The critique for the selected job will appear here.</p>}
        </section>
      </div>
    </div>
  );
}
