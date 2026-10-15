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

export function JobActions({
  jobId,
  status,
  canEdit,
  canPublish,
  publishBlocked = false,
}: {
  jobId: string;
  status: JobStatus;
  canEdit: boolean;
  canPublish: boolean;
  /** The organisation's business details haven't been checked, so the job can't go live. */
  publishBlocked?: boolean;
}) {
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
          {status === "draft" ? (
            <Link href={`/employer/jobs/new?draft=${jobId}`}>
              <Pencil /> Continue editing
            </Link>
          ) : (
            <Link href={`/employer/jobs/${jobId}?tab=details`}>
              <Pencil /> Edit details
            </Link>
          )}
        </DropdownMenuItem>
        {status !== "open" && canPublish && publishBlocked ? (
          <DropdownMenuItem disabled className="max-w-64 flex-col items-start gap-0.5">
            <span className="flex items-center gap-2">
              <CirclePlay /> {status === "draft" ? "Publish" : "Reopen"}
            </span>
            <span className="text-xs text-muted-foreground">Available once your business details are checked.</span>
          </DropdownMenuItem>
        ) : status !== "open" && canPublish ? (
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
