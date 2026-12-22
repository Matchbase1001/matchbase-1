"use client";

import { useActionState } from "react";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { RESET_SITE_KEY } from "@/lib/auth/password-recovery";
import { requestPasswordReset } from "@/server/actions/password-reset";
import type { Site } from "@/components/marketing/site-chrome";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
export function ForgotPasswordForm({ site }: { site: Site }) {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);
  if (state?.sent) {
    return (
      <div role="status" aria-live="polite" className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {state.sent.demoPath
            ? "Email is not configured, so this link was not emailed. Use it to choose a new password, then sign in."
            : `If an account uses ${state.sent.email}, we sent a reset link. Open the Matchbase email to create a new password.`}
        </p>
        {state.sent.demoPath ? (
          <p className="text-sm">
            <Link href={state.sent.demoPath} className="font-semibold text-primary underline">
              Create a new password
            </Link>
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form
      action={action}
      className="space-y-4"
      noValidate
      onSubmit={() => {
        try {
          sessionStorage.setItem(RESET_SITE_KEY, site);
        } catch {
          // The recovery link still carries the site when the email keeps /auth/recovery.
        }
      }}
    >
      <input type="hidden" name="site" value={site} />
      {state?.error ? (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-fg">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {state.error}
        </p>
      ) : null}
      <Field label="Email" htmlFor="email" error={state?.fieldErrors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required aria-invalid={!!state?.fieldErrors?.email} />
      </Field>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Sending…" : "Send reset link"}
      </Button>
    </form>
  );
}
