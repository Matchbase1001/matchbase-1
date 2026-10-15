"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BadgeCheck, CircleAlert, RotateCcw, ShieldOff } from "lucide-react";
import { NOTE_MAX, NOTE_MIN, type ReviewDecision } from "@/lib/abn/review";
import { formatAbn } from "@/lib/abn/format";
import type { VerificationStatus } from "@/lib/domain/types";
import { reviewBusiness } from "@/server/actions/admin";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";

const COPY: Record<ReviewDecision, { button: string; title: string; description: string; hint: string; icon: typeof BadgeCheck; variant: "primary" | "secondary" | "danger" }> = {
  verify: {
    button: "Verify business",
    title: "Verify this business",
    description: "Only verify after checking the business is real and the person signing up acts for it, for example against ASIC records or documents they've sent.",
    hint: "Say what you checked. The organisation sees this note in Settings.",
    icon: BadgeCheck,
    variant: "primary",
  },
  restrict: {
    button: "Restrict",
    title: "Restrict this business",
    description: "The organisation can keep working on drafts, but can't publish. Its open jobs are paused straight away.",
    hint: "Explain why in plain English. The organisation sees this note in Settings.",
    icon: ShieldOff,
    variant: "danger",
  },
  pending: {
    button: "Back to review",
    title: "Move back to review",
    description: "Use this when you need more information. The organisation can't publish while under review, and its open jobs are paused.",
    hint: "Say what you're waiting for. The organisation sees this note in Settings.",
    icon: RotateCcw,
    variant: "secondary",
  },
};

const TARGET: Record<ReviewDecision, VerificationStatus> = { verify: "business_verified", restrict: "restricted", pending: "pending_review" };

export function BusinessReviewActions({
  orgId,
  orgName,
  status,
  hasAbn,
  checkedAbn,
  checkedAbnHeldElsewhere,
}: {
  orgId: string;
  orgName: string;
  status: VerificationStatus;
  hasAbn: boolean;
  checkedAbn?: string;
  checkedAbnHeldElsewhere: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {(["verify", "restrict", "pending"] as const)
        .filter((d) => TARGET[d] !== status)
        .map((d) => (
          <ReviewDialog
            key={d}
            decision={d}
            orgId={orgId}
            orgName={orgName}
            canRecordAbn={d === "verify" && !hasAbn && !!checkedAbn && !checkedAbnHeldElsewhere}
            checkedAbn={checkedAbn}
          />
        ))}
    </div>
  );
}

function ReviewDialog({ decision, orgId, orgName, canRecordAbn, checkedAbn }: { decision: ReviewDecision; orgId: string; orgName: string; canRecordAbn: boolean; checkedAbn?: string }) {
  const router = useRouter();
  const copy = COPY[decision];
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [recordAbn, setRecordAbn] = useState(canRecordAbn);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = `review-${decision}-${orgId}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setNote("");
          setError(null);
          setRecordAbn(canRecordAbn);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant={copy.variant}>
          <copy.icon /> {copy.button}
        </Button>
      </DialogTrigger>
      <DialogContent title={`${copy.title}: ${orgName}`} description={copy.description}>
        <div className="space-y-4">
          <Field label="Reviewer note" htmlFor={`${id}-note`} hint={copy.hint} required>
            <Textarea id={`${id}-note`} rows={4} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {canRecordAbn && checkedAbn ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={recordAbn} onChange={(e) => setRecordAbn(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                Record ABN <span className="font-mono">{formatAbn(checkedAbn)}</span> on this organisation
              </span>
            </label>
          ) : null}
          {error ? (
            <p role="alert" className="flex items-start gap-2 text-sm text-danger-fg">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button
              variant={copy.variant}
              disabled={pending || note.trim().length < NOTE_MIN}
              onClick={() =>
                start(async () => {
                  const res = await reviewBusiness(orgId, { decision, note, recordAbn: canRecordAbn && recordAbn });
                  if (!res.ok) {
                    setError(res.error);
                    return;
                  }
                  const paused = res.data?.pausedJobs ?? 0;
                  toast.success(`${orgName} updated${paused ? `. ${paused} open ${paused === 1 ? "job" : "jobs"} paused.` : ""}`);
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              {pending ? "Saving…" : copy.button}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
