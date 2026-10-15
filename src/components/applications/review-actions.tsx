"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Flag, MessageSquareText, Send, Sparkles } from "lucide-react";
import type { PipelineStage } from "@/lib/domain/types";
import { STAGE_LABELS } from "@/lib/domain/labels";
import { addNote, cancelClarification, moveApplicationStage, overrideMatch, sendClarifications, toggleMarkedForReview } from "@/server/actions/applications";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/primitives";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";

function useAction() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const exec = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (res.ok) {
        toast.success(success);
        after?.();
        router.refresh();
      } else toast.error(res.error ?? "Something went wrong.");
    });
  return { pending, exec };
}

export interface MissingItem {
  key: string;
  question: string;
  reason: string;
  alreadyAsked: boolean;
}

export function ClarificationRequester({
  applicationId,
  items,
  candidateFirstName,
  allowance,
  canSend,
}: {
  applicationId: string;
  items: MissingItem[];
  candidateFirstName: string;
  allowance: number;
  canSend: boolean;
}) {
  const askable = items.filter((i) => !i.alreadyAsked);
  const [selected, setSelected] = useState<string[]>(askable.map((i) => i.key));
  const { pending, exec } = useAction();
  if (items.length === 0) return null;
  return (
    <div className="rounded-xl border border-warning-fg/30 bg-warning-bg/40 p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-intelligence-soft text-intelligence-text">
          <Sparkles className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Missing Information Autopilot</p>
          <p className="text-[13px] text-muted-foreground">
            {askable.length
              ? `We can ask ${candidateFirstName} ${askable.length === 1 ? "one targeted question" : `${askable.length} targeted questions`} instead of guessing. Their answer will update the match automatically.`
              : "Everything missing has already been asked. Waiting for the candidate."}
          </p>
          <ul className="mt-3 space-y-2">
            {items.map((i) => (
              <li key={i.key} className="flex items-start gap-2.5 rounded-lg bg-surface p-2.5">
                <Checkbox
                  id={`m-${i.key}`}
                  disabled={i.alreadyAsked || !canSend}
                  checked={i.alreadyAsked || selected.includes(i.key)}
                  onCheckedChange={(v) => setSelected(v ? [...selected, i.key] : selected.filter((k) => k !== i.key))}
                  className="mt-0.5"
                />
                <label htmlFor={`m-${i.key}`} className="min-w-0 flex-1 text-sm">
                  <span className="font-medium">“{i.question}”</span>
                  <span className="block text-xs text-muted-foreground">{i.alreadyAsked ? "Already asked — awaiting answer" : i.reason}</span>
                </label>
              </li>
            ))}
          </ul>
          {canSend && askable.length ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button
                variant="intelligence"
                disabled={pending || selected.length === 0 || allowance === 0}
                onClick={() => exec(() => sendClarifications(applicationId, selected), `Sent ${selected.length} question${selected.length > 1 ? "s" : ""} to ${candidateFirstName}`)}
              >
                <Send /> {pending ? "Sending…" : `Request clarification`}
              </Button>
              <p className="text-xs text-muted-foreground">
                {allowance === 0 ? "This candidate has reached their weekly question limit or opted out." : `Delivered in-app. Email delivery isn't configured in this environment.`}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function CancelClarificationButton({ id }: { id: string }) {
  const { pending, exec } = useAction();
  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => exec(() => cancelClarification(id), "Clarification cancelled")}>
      Cancel
    </Button>
  );
}

const STAGES: PipelineStage[] = ["applied", "screening", "clarification", "ready_for_review", "shortlisted", "interview", "offer", "hired", "closed"];

export function StageControl({
  applicationId,
  stage,
  sensitiveStages,
  canMove,
  canSensitive,
  marked,
}: {
  applicationId: string;
  stage: PipelineStage;
  sensitiveStages: PipelineStage[];
  canMove: boolean;
  canSensitive: boolean;
  marked: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<PipelineStage>(stage);
  const [note, setNote] = useState("");
  const { pending, exec } = useAction();
  const onOpenChange = (next: boolean) => {
    if (next) {
      setTarget(stage);
      setNote("");
    }
    setOpen(next);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        aria-pressed={marked}
        onClick={() => exec(() => toggleMarkedForReview(applicationId), marked ? "Removed from the top of Applications" : "Marked for review. They're pinned to the top of Applications.")}
      >
        <Flag className={marked ? "fill-primary text-primary" : undefined} /> {marked ? "Marked for review" : "Mark for review"}
      </Button>
      {canMove ? (
        <Dialog open={open} onOpenChange={onOpenChange}>
          <DialogTrigger asChild>
            <Button size="sm">Move stage</Button>
          </DialogTrigger>
          <DialogContent title="Move to a different stage" description="Stage changes are recorded in the application history.">
            <div className="space-y-4">
              <Field label="New stage" htmlFor="stage-target">
                <Select id="stage-target" value={target} onChange={(e) => setTarget(e.target.value as PipelineStage)}>
                  {STAGES.map((s) => (
                    <option key={s} value={s} disabled={sensitiveStages.includes(s) && !canSensitive}>
                      {STAGE_LABELS[s]}
                      {sensitiveStages.includes(s) && !canSensitive ? " (recruiter only)" : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Note (optional)"
                htmlFor="stage-note"
                hint={target === "closed" ? "Explain why the candidate is not progressing. This decision is made by you, not the system." : undefined}
              >
                <Textarea id="stage-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <Button
                disabled={pending || target === stage}
                onClick={() => exec(() => moveApplicationStage([applicationId], target, note || undefined), `Moved to ${STAGE_LABELS[target]}`, () => setOpen(false))}
              >
                {pending ? "Moving…" : "Confirm move"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

export function NoteComposer({ applicationId }: { applicationId: string }) {
  const [body, setBody] = useState("");
  const { pending, exec } = useAction();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        exec(
          () => addNote(applicationId, body),
          "Note added",
          () => setBody(""),
        );
      }}
    >
      <label htmlFor="note-body" className="sr-only">
        Add a note
      </label>
      <Textarea id="note-body" rows={3} placeholder="Add a private note for your team…" value={body} onChange={(e) => setBody(e.target.value)} />
      <Button type="submit" size="sm" variant="secondary" disabled={pending || !body.trim()}>
        <MessageSquareText /> Add note
      </Button>
    </form>
  );
}

export function OverrideDialog({ applicationId, existing }: { applicationId: string; existing?: { decision: string; reason: string } }) {
  const [open, setOpen] = useState(false);
  const [decision, setDecision] = useState<"advance" | "hold" | "not_progressing">("advance");
  const [reason, setReason] = useState("");
  const { pending, exec } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          {existing ? "Change override" : "Override recommendation"}
        </Button>
      </DialogTrigger>
      <DialogContent title="Override the recommendation" description="Your judgement takes precedence over the matching result. A documented reason is required and recorded in the audit log.">
        <div className="space-y-4">
          <Field label="Decision" htmlFor="ov-decision">
            <Select id="ov-decision" value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)}>
              <option value="advance">Advance for review anyway</option>
              <option value="hold">Hold — revisit later</option>
              <option value="not_progressing">Not progressing</option>
            </Select>
          </Field>
          <Field label="Reason" htmlFor="ov-reason" required hint="At least 10 characters. Keep it job-related.">
            <Textarea id="ov-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button disabled={pending || reason.trim().length < 10} onClick={() => exec(() => overrideMatch(applicationId, decision, reason), "Override recorded", () => setOpen(false))}>
            Record override
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
