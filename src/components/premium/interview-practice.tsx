"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form-controls";
import { answerInterview, helpInterviewAnswer, startInterview } from "@/server/actions/premium";
import type { InterviewSession } from "@/lib/premium/types";

export function InterviewHub({
  jobs,
  remaining,
  premium,
  aiReady,
}: {
  jobs: { jobId: string; jobTitle: string; orgName: string }[];
  remaining: number;
  premium: boolean;
  aiReady: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(jobs[0]?.jobId ?? "");
  const [pending, start] = useTransition();
  const blocked = !premium && remaining <= 0;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {`${remaining} of 3 free practices left today.`}
        {premium ? " Premium can continue after that daily free limit." : " After that, Matchbase Premium is required."}
      </p>
      {!aiReady ? <p className="text-sm text-muted-foreground">Interview practice needs AI to be configured. A practice will not start, and a free session will not be used, until then.</p> : null}
      {jobs.length ? (
        <ul className="space-y-2">
          {jobs.map((job) => (
            <li key={job.jobId}>
              <button
                type="button"
                onClick={() => setSelected(job.jobId)}
                className={`w-full rounded-lg border p-3 text-left ${selected === job.jobId ? "border-primary bg-primary-soft" : "border-border"}`}
              >
                <p className="font-medium">{job.jobTitle}</p>
                <p className="text-sm text-muted-foreground">{job.orgName}</p>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {blocked ? (
        <div className="rounded-xl border border-primary/20 bg-primary-soft/40 p-4">
          <p className="text-sm font-medium">You have used today's 3 free interview practices.</p>
          <p className="mt-1 text-sm text-muted-foreground">Join Matchbase Premium to continue practising.</p>
          <Button asChild className="mt-3"><Link href="/candidate/premium/checkout">Join Premium</Link></Button>
        </div>
      ) : (
        <Button
          type="button"
          disabled={pending || !selected || !aiReady}
          onClick={() =>
            start(async () => {
              const res = await startInterview(selected);
              if (!res.ok || !res.data) toast.error(res.ok ? "Could not start." : res.error);
              else router.push(`/candidate/interview?session=${res.data.id}`);
            })
          }
        >
          {pending ? "Preparing the interview…" : "Start interview practice"}
        </Button>
      )}
    </div>
  );
}

export function InterviewSimulation({ session }: { session: InterviewSession }) {
  const router = useRouter();
  const [answer, setAnswer] = useState("");
  const [help, setHelp] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const questions = session.questions ?? [];
  const asked = session.turns.filter((turn) => turn.role === "interviewer").length;
  const currentQuestion = [...session.turns].reverse().find((turn) => turn.role === "interviewer");
  const complete = session.status === "complete";
  const progress = Math.min(asked, questions.length || 5);

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-surface p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{session.title}</p>
          <h2 className="text-lg font-semibold">{complete ? "Practice wrap-up" : `Question ${progress} of ${questions.length || 5}`}</h2>
        </div>
        <div className="h-2 w-28 overflow-hidden rounded-full bg-border">
          <div className="h-full bg-primary transition-all" style={{ width: `${(progress / (questions.length || 5)) * 100}%` }} />
        </div>
      </div>
      <ol className="space-y-3">
        {session.turns.map((turn) => (
          <li key={turn.id} className={`rounded-xl px-3 py-2 text-sm ${turn.role === "interviewer" ? "border border-border bg-background" : "bg-primary-soft text-primary"}`}>
            <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">{turn.role === "interviewer" ? "Interviewer" : "You"}</p>
            <p className="mt-1 whitespace-pre-wrap">{turn.text}</p>
            {turn.feedback ? <p className="mt-2 text-muted-foreground">{turn.feedback}</p> : null}
          </li>
        ))}
      </ol>
      {complete ? (
        <Button asChild variant="secondary"><Link href="/candidate/interview">Back to applied jobs</Link></Button>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            start(async () => {
              const res = await answerInterview(session.id, answer);
              if (!res.ok) toast.error(res.error);
              else {
                setAnswer("");
                setHelp(null);
                router.refresh();
              }
            });
          }}
        >
          <Textarea aria-label="Your answer" rows={5} value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="Answer in your own words." />
          {help ? <p className="whitespace-pre-wrap rounded-lg border border-border bg-background p-3 text-sm">{help}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending || answer.trim().length < 2}>{pending ? "Listening…" : "Send answer"}</Button>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await helpInterviewAnswer(session.id);
                  if (!res.ok) toast.error(res.error);
                  else setHelp(res.data?.help ?? "");
                })
              }
            >
              Help me answer
            </Button>
          </div>
          {currentQuestion ? <p className="sr-only">{currentQuestion.text}</p> : null}
        </form>
      )}
    </section>
  );
}
