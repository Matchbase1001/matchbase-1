"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { submitScoreSheet } from "@/server/actions/interviews";

const RECS = [
  { v: "strong_yes", l: "Strong yes" },
  { v: "yes", l: "Yes" },
  { v: "no", l: "No" },
  { v: "strong_no", l: "Strong no" },
] as const;

/** Phone-friendly 1–5 sheet built from the job's must-haves and priorities. */
export function ScoreSheet({ interviewId, applicationId, items, done }: { interviewId: string; applicationId: string; items: string[]; done: boolean }) {
  const [scores, setScores] = useState<Record<string, number>>({});
  const [rec, setRec] = useState<(typeof RECS)[number]["v"] | null>(null);
  const [notes, setNotes] = useState("");
  const [msg, setMsg] = useState<string | null>(done ? "Already scored. Sending again replaces your scores." : null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-5">
      {items.map((label) => (
        <fieldset key={label} className="space-y-2">
          <legend className="text-sm font-medium">{label}</legend>
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <Button key={n} type="button" size="sm" className="min-w-11" variant={scores[label] === n ? "primary" : "secondary"} aria-pressed={scores[label] === n} onClick={() => setScores({ ...scores, [label]: n })}>
                {n}
              </Button>
            ))}
          </div>
        </fieldset>
      ))}
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Overall</legend>
        <div className="flex flex-wrap gap-2">
          {RECS.map((r) => (
            <Button key={r.v} type="button" size="sm" variant={rec === r.v ? "primary" : "secondary"} aria-pressed={rec === r.v} onClick={() => setRec(r.v)}>
              {r.l}
            </Button>
          ))}
        </div>
      </fieldset>
      <textarea className="min-h-24 w-full rounded-md border border-border bg-background p-2 text-sm" placeholder="Notes about the role-related things you saw (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2500} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={pending || !rec || !Object.keys(scores).length}
          onClick={() =>
            start(async () => {
              const r = await submitScoreSheet({ interviewId, scores: Object.entries(scores).map(([label, score]) => ({ label, score })), recommendation: rec!, notes });
              setMsg(r.ok ? "Saved. The interview is marked done." : r.error);
            })
          }
        >
          {pending ? "Saving…" : "Save scores"}
        </Button>
        <Button asChild variant="secondary">
          <Link href={`/employer/candidates/${applicationId}`}>Open applicant</Link>
        </Button>
      </div>
      {msg ? <p className="text-sm text-muted-foreground">{msg}</p> : null}
    </div>
  );
}
