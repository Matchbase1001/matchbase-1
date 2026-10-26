"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save } from "lucide-react";
import type { JobDetailsInput } from "@/lib/jobs/schema";
import { updateJobDetails } from "@/server/actions/jobs";
import { Button } from "@/components/ui/button";
import { JobDetailsForm } from "./job-details-form";

export function cleanDetails(v: JobDetailsInput): JobDetailsInput {
  return {
    ...v,
    positions: v.positions ?? 1,
    responsibilities: (v.responsibilities ?? []).map((r) => r.trim()).filter(Boolean),
    // Unticked options must not carry leftover values into save/publish.
    startDate: v.includeStartDate ? v.startDate : "",
    deadline: v.includeDeadline ? v.deadline : "",
    salaryMin: v.includePay ? v.salaryMin : "",
    salaryMax: v.includePay ? v.salaryMax : "",
    hoursMin: v.includeHours ? v.hoursMin : "",
    hoursMax: v.includeHours ? v.hoursMax : "",
  };
}

export function JobDetailsEditor({ jobId, initial, canEdit }: { jobId: string; initial: JobDetailsInput; canEdit: boolean }) {
  const [value, setValue] = useState(initial);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="max-w-4xl space-y-4">
      <JobDetailsForm value={value} onChange={setValue} disabled={!canEdit || pending} />
      {canEdit ? (
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await updateJobDetails(jobId, cleanDetails(value));
              if (res.ok) {
                toast.success("Job details saved");
                router.refresh();
              } else toast.error(res.error);
            })
          }
        >
          <Save /> {pending ? "Saving…" : "Save details"}
        </Button>
      ) : null}
    </div>
  );
}
