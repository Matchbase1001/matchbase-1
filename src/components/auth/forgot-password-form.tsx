"use client";

import { useActionState } from "react";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { requestPasswordReset } from "@/server/actions/password-reset";
import type { Site } from "@/components/marketing/site-chrome";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { DemoNotice } from "@/components/ui/misc";

export function ForgotPasswordForm({ site }: { site: Site }) {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);
  if (state?.sent) {
    return (
      <div role="status" aria-live="polite" className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {state.sent.demoPath
            ? "Email is not configured, so this link was not emailed. Use it to choose a new password, then sign in."
            : `If an account uses ${state.sent.email}, a reset link is shown on this page. Email is not configured, so nothing was sent.`}
        </p>
        {state.sent.demoPath ? (
          <DemoNotice className="w-full flex-wrap py-2 leading-relaxed">
            Demo delivery.{" "}
            <Link href={state.sent.demoPath} className="font-semibold underline">
              Create a new password
            </Link>
          </DemoNotice>
        ) : null}
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4" noValidate>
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
        {pending ? "Preparing link…" : "Send reset link"}
      </Button>
    </form>
  );
}
