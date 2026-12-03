"use client";

import { useActionState } from "react";
import { CircleAlert } from "lucide-react";
import { changePortalPassword } from "@/server/actions/portal-password";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";

export function PortalPasswordForm() {
  const [state, action, pending] = useActionState(changePortalPassword, undefined);
  return (
    <form action={action} className="max-w-md space-y-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-navy">Choose a new password</h1>
        <p className="mt-2 text-sm text-muted-foreground">This account has to replace its temporary password before the admin portal opens.</p>
      </div>
      {state?.error ? (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-fg">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {state.error}
        </p>
      ) : null}
      <Field label="Current password" htmlFor="currentPassword" error={state?.fieldErrors?.currentPassword}>
        <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required />
      </Field>
      <Field label="New password" htmlFor="password" error={state?.fieldErrors?.password}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      <Field label="Confirm new password" htmlFor="confirmPassword" error={state?.fieldErrors?.confirmPassword}>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Update password"}
      </Button>
    </form>
  );
}
