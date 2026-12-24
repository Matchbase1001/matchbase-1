"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { submitReference } from "@/server/actions/references";

type Q = { id: string; label: string; kind: string; options?: readonly string[] };

export function ReferenceForm({ token, orgName, refereeName, questions }: { token: string; orgName: string; refereeName: string; questions: Q[] }) {
  const [a, setA] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await submitReference({ token, answers: a });
          if (!r.ok) setError(r.error);
          else router.refresh();
        });
      }}
    >
      <header>
        <p className="text-sm text-muted-foreground">{orgName}</p>
        <h1 className="text-2xl font-semibold">Hi {refereeName.split(" ")[0]}, thanks for giving a reference</h1>
        <p className="mt-1 text-sm text-muted-foreground">Six short questions. Your answers go only to {orgName}.</p>
      </header>
      {questions.map((q) => (
        <fieldset key={q.id} className="space-y-2">
          <legend className="font-medium">{q.label}</legend>
          {q.kind === "text" ? (
            <textarea className="min-h-20 w-full rounded-md border border-border bg-background p-2 text-sm" value={a[q.id] ?? ""} onChange={(e) => setA({ ...a, [q.id]: e.target.value })} maxLength={2000} required />
          ) : (
            <div className="flex flex-wrap gap-2">
              {(q.kind === "rating" ? ["1", "2", "3", "4", "5"] : (q.options ?? [])).map((o) => (
                <Button key={o} type="button" size="sm" variant={a[q.id] === o ? "primary" : "secondary"} onClick={() => setA({ ...a, [q.id]: o })} aria-pressed={a[q.id] === o}>
                  {q.kind === "rating" ? `${o}${o === "1" ? " poor" : o === "5" ? " excellent" : ""}` : o}
                </Button>
              ))}
            </div>
          )}
        </fieldset>
      ))}
      {error ? <p className="text-danger-fg">{error}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send reference"}
      </Button>
    </form>
  );
}
