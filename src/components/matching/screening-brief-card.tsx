"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ScreeningBrief } from "@/lib/matching/screening-brief";
import { aiScreeningBrief, sendFollowUpQuestions } from "@/server/actions/screening";

/** Why this applicant ranks here, and three questions to ask. Optional AI rewrite. */
export function ScreeningBriefCard({ applicationId, brief, aiAvailable, returning }: { applicationId: string; brief: ScreeningBrief; aiAvailable: boolean; returning?: string | null }) {
  const [shown, setShown] = useState(brief);
  const [ai, setAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Screening brief</CardTitle>
          <CardDescription>{ai ? "Written by AI from this job's requirements only. Check it before relying on it." : "From your must-haves and priorities only, never personal details."}</CardDescription>
        </div>
        {aiAvailable && !ai ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setError(null);
                const res = await aiScreeningBrief(applicationId);
                if (res.ok && res.data) {
                  setShown(res.data);
                  setAi(res.data.ai);
                } else if (!res.ok) setError(res.error);
              })
            }
          >
            <Sparkles className="size-4" aria-hidden /> {pending ? "Writing…" : "Rewrite with AI"}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {returning ? <p className="rounded-md bg-muted px-3 py-2 text-[13px]">{returning}</p> : null}
        <div className="space-y-1">
          <p>{shown.why[0]}</p>
          <p className="text-muted-foreground">{shown.why[1]}</p>
        </div>
        <div>
          <p className="font-medium">Ask in the interview</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            {shown.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const res = await sendFollowUpQuestions({ applicationId, questions: shown.questions });
              setError(res.ok ? `Sent ${res.data!.sent} questions. Their replies appear in this applicant's chat.` : res.error);
            })
          }
        >
          Send these questions to the applicant
        </Button>
        {error ? <p className="text-[13px] text-muted-foreground">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
