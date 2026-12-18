"use client";

import { useActionState } from "react";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { completePasswordReset } from "@/server/actions/password-reset";
import { SITES, type Site } from "@/components/marketing/site-chrome";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";

export function ResetPasswordPanel({ site, token, valid }: { site: Site; token: string; valid: boolean }) {
  const forgotHref = site === "employer" ? "/employers/forgot-password" : "/forgot-password";
  if (!valid) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">This link has expired</CardTitle>
          <CardDescription>Request a new password reset link. Each link works once and lasts 30 minutes.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Button asChild className="w-full">
            <Link href={forgotHref}>Forgot your password?</Link>
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            <Link href={SITES[site].login} className="font-medium text-primary hover:underline">
              Back to sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">Create a new password</CardTitle>
        <CardDescription>Choose a password for this account. You&apos;ll sign in with it on the next screen.</CardDescription>
      </CardHeader>
      <CardContent>
        <ResetPasswordForm token={token} site={site} />
      </CardContent>
    </Card>
  );
}

function ResetPasswordForm({ token, site }: { token: string; site: Site }) {
  const [state, action, pending] = useActionState(completePasswordReset, undefined);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="site" value={site} />
      {state?.error ? (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-fg">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {state.error}
        </p>
      ) : null}
      <Field label="New password" htmlFor="password" error={state?.fieldErrors?.password} hint="At least 10 characters." required>
        <Input id="password" name="password" type="password" autoComplete="new-password" required aria-invalid={!!state?.fieldErrors?.password} />
      </Field>
      <Field label="Confirm password" htmlFor="confirmPassword" error={state?.fieldErrors?.confirmPassword} required>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required aria-invalid={!!state?.fieldErrors?.confirmPassword} />
      </Field>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Saving…" : "Save new password"}
      </Button>
    </form>
  );
}
