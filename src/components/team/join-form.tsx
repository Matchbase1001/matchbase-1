"use client";

import { useState, useTransition } from "react";
import { acceptInvitation, joinWithNewAccount } from "@/server/actions/team";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";

export function JoinForm({ token, mode }: { token: string; mode: "accept" | "create" }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (mode === "accept") {
    return (
      <div className="space-y-3">
        {error ? (
          <p role="alert" className="text-sm text-danger-fg">
            {error}
          </p>
        ) : null}
        <Button
          className="w-full"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await acceptInvitation(token);
              if (!res.ok) setError(res.error);
            })
          }
        >
          {pending ? "Joining…" : "Accept invitation"}
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await joinWithNewAccount(token, { name, password });
          if (!res.ok) setError(res.error);
        });
      }}
    >
      <Field label="Full name" htmlFor="join-name" required>
        <Input id="join-name" autoComplete="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Password" htmlFor="join-password" required hint="At least 10 characters.">
        <Input id="join-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-danger-fg">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Creating account…" : "Create account and join"}
      </Button>
    </form>
  );
}
