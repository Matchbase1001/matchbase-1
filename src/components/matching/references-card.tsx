"use client";

import { useEffect, useState, useTransition } from "react";
import { UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/form-controls";
import { REFERENCE_QUESTIONS, type ReferenceCheck } from "@/lib/references";
import { referencesFor, requestReference } from "@/server/actions/references";

/** Ask a referee six structured questions by email; their answers show here. */
export function ReferencesCard({ applicationId, canRequest }: { applicationId: string; canRequest: boolean }) {
  const [refs, setRefs] = useState<ReferenceCheck[]>([]);
  const [f, setF] = useState({ refereeName: "", refereeEmail: "", relationship: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = () => referencesFor(applicationId).then((r) => r.ok && setRefs(r.data!.references));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per applicant
  }, [applicationId]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserCheck className="size-5" aria-hidden /> References
        </CardTitle>
        <CardDescription>The referee gets an email link with six short questions (about two minutes). You&apos;re notified when it comes back.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {refs.map((r) => (
          <div key={r.id} className="space-y-1 rounded-lg border border-border p-3">
            <p className="font-medium">
              {r.refereeName}
              {r.relationship ? ` · ${r.relationship}` : ""} · <span className="text-muted-foreground">{r.status === "completed" ? "received" : "waiting for reply"}</span>
            </p>
            {r.status === "completed"
              ? REFERENCE_QUESTIONS.map((q) => (
                  <p key={q.id}>
                    <span className="text-muted-foreground">{q.label}</span> {q.kind === "rating" ? `${r.answers[q.id]}/5` : r.answers[q.id]}
                  </p>
                ))
              : null}
          </div>
        ))}
        {canRequest ? (
          <div className="grid gap-2 sm:grid-cols-3">
            <Input aria-label="Referee name" placeholder="Referee name" value={f.refereeName} onChange={(e) => setF({ ...f, refereeName: e.target.value })} />
            <Input aria-label="Referee email" placeholder="Referee email" type="email" value={f.refereeEmail} onChange={(e) => setF({ ...f, refereeEmail: e.target.value })} />
            <Input aria-label="Relationship" placeholder="e.g. Store manager at Uniqlo" value={f.relationship} onChange={(e) => setF({ ...f, relationship: e.target.value })} />
            <div className="sm:col-span-3">
              <Button
                type="button"
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await requestReference({ applicationId, ...f });
                    if (!r.ok) setMsg(r.error);
                    else {
                      setMsg(r.data!.emailed ? "Sent. You'll be notified when they reply." : `Email isn't available, so send them this link yourself: ${r.data!.link}`);
                      setF({ refereeName: "", refereeEmail: "", relationship: "" });
                      await load();
                    }
                  })
                }
              >
                Request reference
              </Button>
            </div>
          </div>
        ) : null}
        {msg ? <p className="text-[13px] text-muted-foreground">{msg}</p> : null}
      </CardContent>
    </Card>
  );
}
