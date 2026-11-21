"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { respondToEmploymentVerification } from "@/server/actions/employment-verification";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";

export function VerifyEmploymentForm({ token }: { token: string }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [done, setDone] = useState<"confirmed" | "declined" | null>(null);
  const [pending, start] = useTransition();

  const send = (confirm: boolean) =>
    start(async () => {
      const res = await respondToEmploymentVerification(token, { name, role, confirm });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setDone(confirm ? "confirmed" : "declined");
    });

  if (done === "confirmed") return <p className="text-sm">Recorded. The role is now verified. You do not need a Matchbase account.</p>;
  if (done === "declined") return <p className="text-sm">Recorded. The role stays on the profile as self-reported experience, marked unable to verify.</p>;

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        send(true);
      }}
    >
      <Field label="Your name" htmlFor="verifier-name" required>
        <Input id="verifier-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="Your role" htmlFor="verifier-role" required hint="For example, store manager.">
        <Input id="verifier-role" value={role} maxLength={80} onChange={(event) => setRole(event.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Confirm this employment"}
        </Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => send(false)}>
          Unable to confirm
        </Button>
      </div>
    </form>
  );
}
