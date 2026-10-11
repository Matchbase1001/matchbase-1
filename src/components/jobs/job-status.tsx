"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CirclePause, CirclePlay, CircleStop, Ellipsis, Pencil } from "lucide-react";
import Link from "next/link";
import type { JobStatus } from "@/lib/domain/types";
import { setJobStatus } from "@/server/actions/jobs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/overlay";

export const JOB_STATUS_TONE = { draft: "neutral", open: "positive", paused: "warning", closed: "outline" } as const;
export const JOB_STATUS_LABEL: Record<JobStatus, string> = { draft: "Draft", open: "Open", paused: "Paused", closed: "Closed" };

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return <Badge tone={JOB_STATUS_TONE[status]}>{JOB_STATUS_LABEL[status]}</Badge>;
}

export function JobActions({ jobId, status, canEdit, canPublish }: { jobId: string; status: JobStatus; canEdit: boolean; canPublish: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const set = (s: JobStatus) =>
    start(async () => {
      const res = await setJobStatus(jobId, s);
      if (res.ok) {
        toast.success(`Job ${JOB_STATUS_LABEL[s].toLowerCase()}`);
        router.refresh();
      } else toast.error(res.error);
    });
  if (!canEdit) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Job actions" disabled={pending}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem asChild>
          <Link href={`/employer/jobs/${jobId}?tab=details`}>
            <Pencil /> Edit details
          </Link>
        </DropdownMenuItem>
        {status !== "open" && canPublish ? (
          <DropdownMenuItem onSelect={() => set("open")}>
            <CirclePlay /> {status === "draft" ? "Publish" : "Reopen"}
          </DropdownMenuItem>
        ) : null}
        {status === "open" ? (
          <DropdownMenuItem onSelect={() => set("paused")}>
            <CirclePause /> Pause applications
          </DropdownMenuItem>
        ) : null}
        {status !== "closed" ? (
          <DropdownMenuItem onSelect={() => set("closed")}>
            <CircleStop /> Close job
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
