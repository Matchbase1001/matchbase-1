"use client";

import { Eye } from "lucide-react";
import type { Job } from "@/lib/domain/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { JobPublicSummary } from "./job-public-summary";

/** Shows employers the job advertisement exactly as candidates see it. */
export function JobPreviewButton({ job, orgName }: { job: Job; orgName: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Eye /> Preview Job
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-w-3xl"
        title="Preview Job"
        description={job.status === "open" ? "This is how candidates see your job." : "This is how candidates will see your job once it's open."}
      >
        <div className="py-2">
          <JobPublicSummary job={job} orgName={orgName} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
