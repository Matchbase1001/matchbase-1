"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CirclePause, CirclePlay, CircleStop, Ellipsis, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import type { JobStatus } from "@/lib/domain/types";
import { deleteJob, setJobStatus } from "@/server/actions/jobs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/overlay";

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
  jobTitle,
}: {
  jobId: string;
  status: JobStatus;
  canEdit: boolean;
  canPublish: boolean;
  /** The organisation's business details haven't been checked, so the job can't go live. */
  publishBlocked?: boolean;
  /** Shown in the delete confirmation. */
  jobTitle?: string;
}) {
  const [pending, start] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const router = useRouter();
  const set = (s: JobStatus) =>
    start(async () => {
      const res = await setJobStatus(jobId, s);
      if (res.ok) {
        if (s === "open" && status !== "open") {
          toast.success("Your job is live. Share the application link.");
          router.push(`/employer/jobs/${jobId}?published=1`);
          return;
        }
        toast.success(`Job ${JOB_STATUS_LABEL[s].toLowerCase()}`);
        router.refresh();
      } else toast.error(res.error);
    });
  const remove = () =>
    start(async () => {
      const res = await deleteJob(jobId);
      if (res.ok) {
        toast.success("Job deleted");
        setConfirmDelete(false);
        router.push("/employer/jobs");
        router.refresh();
      } else toast.error(res.error);
    });
  if (!canEdit) return null;
  return (
    <>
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
              <span className="text-xs text-muted-foreground">Verification is required before this can be an active job. Drafts can still be saved.</span>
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
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="text-danger-fg focus:text-danger-fg"
            onSelect={(e) => {
              e.preventDefault();
              setConfirmDelete(true);
            }}
          >
            <Trash2 /> Delete job
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Are you sure you want to delete this job post?"
        description={
          <>
            {jobTitle ? (
              <p>
                This permanently deletes <span className="font-medium text-foreground">{jobTitle}</span> and its applications, interviews and related hiring data. Closing the job keeps that history — delete only if you want it gone for good.
              </p>
            ) : (
              <p>This permanently deletes the job and its applications, interviews and related hiring data. Closing the job keeps that history — delete only if you want it gone for good.</p>
            )}
          </>
        }
        confirmLabel={pending ? "Deleting…" : "Delete job"}
        destructive
        onConfirm={remove}
      />
    </>
  );
}
