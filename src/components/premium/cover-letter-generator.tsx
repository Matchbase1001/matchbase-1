"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/components/ui/copy-button";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/form-controls";
import { generateCoverLetter, saveCoverLetter } from "@/server/actions/premium";

export function CoverLetterGenerator({
  jobs,
  aiReady,
}: {
  jobs: { id: string; title: string; orgName: string }[];
  aiReady: boolean;
}) {
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [body, setBody] = useState("");
  const [pending, start] = useTransition();

  function run(feedback?: "too_long" | "too_robotic" | "too_short", regenerate = false) {
    start(async () => {
      const res = await generateCoverLetter({ jobId, tone: "professional", feedback, currentBody: body, regenerate });
      if (!res.ok) toast.error(res.error);
      else setBody(res.data?.body ?? "");
    });
  }

  return (
    <div className="space-y-4">
      <label className="block max-w-xl space-y-1 text-sm">
        <span className="font-medium">Job</span>
        <Select aria-label="Job for cover letter" value={jobId} onChange={(event) => setJobId(event.target.value)}>
          <option value="">Choose a job</option>
          {jobs.map((job) => (
            <option key={job.id} value={job.id}>{job.title} · {job.orgName}</option>
          ))}
        </Select>
      </label>
      {!aiReady ? <p className="text-sm text-muted-foreground">Cover letter generation needs AI to be configured.</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending || !jobId || !aiReady} onClick={() => run()}>{pending ? "Writing…" : "Generate cover letter"}</Button>
        <Button type="button" variant="secondary" disabled={pending || !jobId || !aiReady} onClick={() => run(undefined, true)}>Regenerate</Button>
      </div>
      <Textarea aria-label="Cover letter" rows={16} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Your generated cover letter will appear here. You can edit every word." />
      {body ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={pending || !aiReady} onClick={() => run("too_long")}>Too long</Button>
          <Button type="button" variant="secondary" disabled={pending || !aiReady} onClick={() => run("too_robotic")}>Too robotic</Button>
          <Button type="button" variant="secondary" disabled={pending || !aiReady} onClick={() => run("too_short")}>Too short</Button>
          <CopyButton value={body} label="Copy cover letter" />
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await saveCoverLetter({ name: "Cover letter", body, tone: "professional", jobId });
                if (!res.ok) toast.error(res.error);
                else toast.success("Draft saved.");
              })
            }
          >
            Save draft
          </Button>
        </div>
      ) : null}
    </div>
  );
}
