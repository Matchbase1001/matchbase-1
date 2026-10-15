"use client";

import { useState, useTransition } from "react";
import { acceptInvitation, joinWithNewAccount, joinWithOAuth } from "@/server/actions/team";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";

export function JoinForm({ token, mode, provider }: { token: string; mode: "accept" | "create" | "provider"; provider?: { label: string; name: string } }) {
  const [name, setName] = useState(provider?.name ?? "");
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

  const withProvider = mode === "provider";
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = withProvider ? await joinWithOAuth(token, { name }) : await joinWithNewAccount(token, { name, password });
          if (!res.ok) setError(res.error);
        });
      }}
    >
      {withProvider ? <p className="text-sm text-muted-foreground">You&apos;re signed in with {provider?.label}, so there&apos;s no password to create.</p> : null}
      <Field label="Full name" htmlFor="join-name" required>
        <Input id="join-name" autoComplete="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </Field>
      {withProvider ? null : (
        <Field label="Password" htmlFor="join-password" required hint="At least 10 characters.">
          <Input id="join-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger-fg">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Joining…" : withProvider ? `Join with ${provider?.label}` : "Create account and join"}
      </Button>
    </form>
  );
}
