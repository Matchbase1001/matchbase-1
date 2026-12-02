"use client";

import { useState, useTransition } from "react";
import { appealVerification } from "@/server/actions/business-verification";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form-controls";

export function AppealForm() {
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <form
      className="mt-6 max-w-xl space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        setMessage(null);
        start(async () => {
          const res = await appealVerification(note);
          setMessage(res.ok ? "The appeal was recorded for a Matchbase reviewer." : res.error);
        });
      }}
    >
      <label className="block text-sm font-medium" htmlFor="appeal">
        Ask for a review
      </label>
      <Textarea id="appeal" value={note} onChange={(event) => setNote(event.target.value)} placeholder="What should be looked at again?" />
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Submit appeal"}
      </Button>
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
    </form>
  );
}
