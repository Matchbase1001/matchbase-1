"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Briefcase, CircleAlert, UserRound } from "lucide-react";
import { signup } from "@/server/actions/auth";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";

export function SignupForm({ initialType }: { initialType: "employer" | "candidate" }) {
  const [state, action, pending] = useActionState(signup, undefined);
  const [type, setType] = useState(initialType);
  const fe = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium">I want to…</legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { v: "employer", label: "Hire people", sub: "Employer account", icon: Briefcase },
              { v: "candidate", label: "Find work", sub: "Free, always", icon: UserRound },
            ] as const
          ).map((o) => (
            <label
              key={o.v}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-ring",
                type === o.v ? "border-primary bg-primary-soft/50" : "border-border hover:border-border-strong",
              )}
            >
              <input type="radio" name="accountType" value={o.v} checked={type === o.v} onChange={() => setType(o.v)} className="sr-only" />
              <o.icon className={cn("size-5", type === o.v ? "text-primary" : "text-muted-foreground")} aria-hidden />
              <span>
                <span className="block text-sm font-semibold">{o.label}</span>
                <span className="block text-xs text-muted-foreground">{o.sub}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {state?.error ? (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-fg">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {state.error}
        </p>
      ) : null}
      <Field label="Full name" htmlFor="name" error={fe.name} required>
        <Input id="name" name="name" autoComplete="name" aria-invalid={!!fe.name} />
      </Field>
      {type === "employer" ? (
        <Field label="Organisation name" htmlFor="organisation" error={fe.organisation} required>
          <Input id="organisation" name="organisation" autoComplete="organization" aria-invalid={!!fe.organisation} />
        </Field>
      ) : null}
      <Field label={type === "employer" ? "Work email" : "Email"} htmlFor="email" error={fe.email} required>
        <Input id="email" name="email" type="email" autoComplete="email" aria-invalid={!!fe.email} />
      </Field>
      <Field label="Password" htmlFor="password" error={fe.password} hint="At least 10 characters." required>
        <Input id="password" name="password" type="password" autoComplete="new-password" aria-invalid={!!fe.password} />
      </Field>
      <div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="terms" className="mt-0.5 size-4 accent-[var(--primary)]" aria-invalid={!!fe.terms} />
          <span>
            I agree to the{" "}
            <Link href="/terms" className="text-primary hover:underline">
              terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="text-primary hover:underline">
              privacy overview
            </Link>
            .
          </span>
        </label>
        {fe.terms ? (
          <p role="alert" className="mt-1 text-xs text-danger-fg">
            {fe.terms}
          </p>
        ) : null}
      </div>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Creating account…" : type === "employer" ? "Create employer account" : "Create free profile"}
      </Button>
      {type === "candidate" ? <p className="text-center text-xs text-muted-foreground">Your profile stays private until you choose to make it discoverable.</p> : null}
    </form>
  );
}
