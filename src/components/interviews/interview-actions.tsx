"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus, MessageSquarePlus } from "lucide-react";
import { addInterviewFeedback, respondToInterview, scheduleInterview, setInterviewStatus } from "@/server/actions/interviews";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/primitives";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const exec = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) {
        toast.error(res.error ?? "Something went wrong.");
        return;
      }
      toast.success(success);
      after?.();
      router.refresh();
    });
  return { pending, exec };
}

export function ScheduleInterviewDialog({
  applicationId,
  candidateName,
  members,
  timezone,
  defaultInterviewer,
}: {
  applicationId: string;
  candidateName: string;
  members: { id: string; name: string }[];
  timezone: string;
  defaultInterviewer: string;
}) {
  const [open, setOpen] = useState(false);
  const [local, setLocal] = useState("");
  const [duration, setDuration] = useState(30);
  const [format, setFormat] = useState<"video" | "phone" | "onsite">("video");
  const [where, setWhere] = useState("");
  const [who, setWho] = useState<string[]>([defaultInterviewer]);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const res = await scheduleInterview(applicationId, { local, durationMinutes: duration, format, locationOrLink: where, interviewerIds: who });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success(`Interview proposed to ${candidateName} in the app. No calendar invite was sent.`);
      setOpen(false);
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary">
          <CalendarPlus /> Schedule interview
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`Schedule an interview with ${candidateName}`}
        description={`Times are in ${timezone.replace("_", " ")}. The candidate is asked to confirm in the app. Calendar sync isn't connected, so you can download an .ics file afterwards.`}
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date and time" htmlFor="iv-when" required>
              <Input id="iv-when" type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} />
            </Field>
            <Field label="Duration" htmlFor="iv-dur">
              <Select id="iv-dur" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                {[15, 30, 45, 60, 90].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Format" htmlFor="iv-format">
              <Select id="iv-format" value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
                <option value="video">Video call</option>
                <option value="phone">Phone</option>
                <option value="onsite">In person</option>
              </Select>
            </Field>
            <Field label={format === "onsite" ? "Address" : format === "phone" ? "Who calls whom" : "Meeting link"} htmlFor="iv-where" required>
              <Input id="iv-where" value={where} maxLength={300} onChange={(e) => setWhere(e.target.value)} />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Interviewers</legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {members.map((m) => (
                <label key={m.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={who.includes(m.id)} onCheckedChange={(v) => setWho(v ? [...who, m.id] : who.filter((x) => x !== m.id))} />
                  {m.name}
                </label>
              ))}
            </div>
          </fieldset>
          {error ? (
            <p role="alert" className="text-sm text-danger-fg">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={pending || !local}>
              {pending ? "Proposing…" : "Propose interview"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function InterviewStatusActions({ id }: { id: string }) {
  const { pending, exec } = useRun();
  return (
    <div className="flex gap-1.5">
      <Button size="xs" variant="secondary" disabled={pending} onClick={() => exec(() => setInterviewStatus(id, "completed"), "Marked as completed")}>
        Mark completed
      </Button>
      <ConfirmDialog
        trigger={
          <Button size="xs" variant="ghost" disabled={pending}>
            Cancel
          </Button>
        }
        title="Cancel this interview?"
        description="The candidate is notified in the app."
        confirmLabel="Cancel interview"
        destructive
        onConfirm={() => exec(() => setInterviewStatus(id, "cancelled"), "Interview cancelled")}
      />
    </div>
  );
}

export function FeedbackDialog({ id, candidateName }: { id: string; candidateName: string }) {
  const [open, setOpen] = useState(false);
  const [rec, setRec] = useState<"strong_yes" | "yes" | "no" | "strong_no">("yes");
  const [notes, setNotes] = useState("");
  const { pending, exec } = useRun();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="xs" variant="secondary">
          <MessageSquarePlus /> Add feedback
        </Button>
      </DialogTrigger>
      <DialogContent title={`Feedback on ${candidateName}`} description="Visible to your team only. Keep it about the job's requirements and the interview.">
        <div className="space-y-4">
          <Field label="Recommendation" htmlFor={`fb-rec-${id}`}>
            <Select id={`fb-rec-${id}`} value={rec} onChange={(e) => setRec(e.target.value as typeof rec)}>
              <option value="strong_yes">Strong yes</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
              <option value="strong_no">Strong no</option>
            </Select>
          </Field>
          <Field label="Notes" htmlFor={`fb-notes-${id}`} required>
            <Textarea id={`fb-notes-${id}`} rows={5} maxLength={3000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end">
            <Button
              disabled={pending || notes.trim().length < 10}
              onClick={() =>
                exec(
                  () => addInterviewFeedback(id, rec, notes),
                  "Feedback saved",
                  () => setOpen(false),
                )
              }
            >
              Save feedback
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CandidateInterviewResponse({ id, status }: { id: string; status: string }) {
  const { pending, exec } = useRun();
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState("");
  if (asking) {
    return (
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          exec(
            () => respondToInterview(id, "reschedule_requested", msg),
            "Request sent to the employer",
            () => setAsking(false),
          );
        }}
      >
        <label htmlFor={`rs-${id}`} className="sr-only">
          Times that work for you
        </label>
        <Input id={`rs-${id}`} placeholder="Times that work better for you" value={msg} maxLength={500} onChange={(e) => setMsg(e.target.value)} />
        <Button type="submit" size="sm" disabled={pending || msg.trim().length < 3}>
          Send
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </form>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {status === "proposed" ? (
        <Button size="sm" disabled={pending} onClick={() => exec(() => respondToInterview(id, "confirmed"), "Interview confirmed")}>
          Confirm
        </Button>
      ) : null}
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => setAsking(true)}>
        Ask to reschedule
      </Button>
    </div>
  );
}
