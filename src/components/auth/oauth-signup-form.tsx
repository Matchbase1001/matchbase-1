"use client";

import { startTransition, useActionState, useState } from "react";
import Link from "next/link";
import { Briefcase, CircleAlert, UserRound } from "lucide-react";
import { completeOAuthSignup } from "@/server/actions/auth";
import { normalizeVerificationCode, readOAuthSignupFields, toFieldErrors, verificationCodeFormatError } from "@/lib/signup-validation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { DemoNotice } from "@/components/ui/misc";
import { BusinessFields, useBusinessFields } from "@/components/auth/business-fields";
import { cn } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Asks only for what Google or Apple didn't share. A provider-verified email is
 * shown read-only; otherwise the person types one and confirms it with a code.
 */
export function OAuthSignupForm({
  initialType,
  initialName,
  providerLabel,
  verifiedEmail,
  suggestedEmail,
}: {
  initialType: "employer" | "candidate";
  initialName: string;
  providerLabel: string;
  verifiedEmail?: string;
  suggestedEmail?: string;
}) {
  const [state, action, pending] = useActionState(completeOAuthSignup, undefined);
  const [type, setType] = useState(initialType);
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(verifiedEmail ?? suggestedEmail ?? "");
  const [code, setCode] = useState("");
  const [terms, setTerms] = useState(false);
  const [clientFieldErrors, setClientFieldErrors] = useState<Record<string, string>>({});
  const [dismissedFields, setDismissedFields] = useState<string[]>([]);
  const biz = useBusinessFields(state?.abn);

  // Remember the code we sent, even when a later response (an ABN check) doesn't repeat it.
  const [sent, setSent] = useState<{ email: string; demoCode?: string; existing: boolean } | null>(null);
  // Only a "send code" response says whether the email has an account.
  const incoming =
    state?.verification && typeof state.existingAccount === "boolean" ? { email: state.verification.email, demoCode: state.verification.demoCode, existing: state.existingAccount } : null;
  if (incoming && (sent?.email !== incoming.email || sent.demoCode !== incoming.demoCode)) {
    setSent(incoming);
    setCode("");
  }

  const needsCode = !verifiedEmail;
  const normalizedEmail = email.trim().toLowerCase();
  const codeSent = needsCode && sent?.email === normalizedEmail;
  const linking = codeSent && sent.existing;
  const employer = type === "employer";

  const fe = { ...(state?.fieldErrors ?? {}) };
  for (const field of dismissedFields) delete fe[field];
  Object.assign(fe, clientFieldErrors);

  function dismiss(field: string) {
    setClientFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setDismissedFields((prev) => (prev.includes(field) ? prev : [...prev, field]));
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(event.currentTarget, submitter instanceof HTMLElement ? submitter : undefined);
    const intent = String(data.get("intent") ?? "create");
    let next: Record<string, string> = {};
    if (needsCode && intent !== "abn" && !EMAIL_PATTERN.test(normalizedEmail)) next.email = "Enter a valid email address";
    if (intent === "link" || intent === "create") {
      if (needsCode) {
        const codeError = verificationCodeFormatError(normalizeVerificationCode(code));
        if (codeError) next.verificationCode = codeError;
      }
    }
    if (intent === "create" || intent === "abn") {
      const parsed = readOAuthSignupFields(data);
      next = { ...(parsed.success ? {} : toFieldErrors(parsed.error)), ...next };
      if (intent === "abn") delete next.terms;
    }
    setClientFieldErrors(next);
    setDismissedFields([]);
    if (Object.keys(next).length > 0) return;
    startTransition(() => {
      action(data);
    });
  }

  const codeBlock = codeSent ? (
    <>
      {sent.demoCode ? (
        <div role="status" aria-live="polite">
          <DemoNotice className="w-full flex-wrap py-2 leading-relaxed">
            Demo delivery. Email is not configured, so this code was not emailed. Verification code <span className="font-mono text-sm font-semibold tracking-[0.18em]">{sent.demoCode}</span>
          </DemoNotice>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">We emailed a 6-digit code to {sent.email}.</p>
      )}
      <Field label="Verification code" htmlFor="verificationCode" error={fe.verificationCode} required>
        <Input
          id="verificationCode"
          name="verificationCode"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          aria-invalid={!!fe.verificationCode}
          onChange={(e) => {
            setCode(e.target.value);
            dismiss("verificationCode");
          }}
        />
      </Field>
    </>
  ) : null;

  const emailField = needsCode ? (
    <div className="space-y-2">
      <Field label={employer ? "Work email" : "Email"} htmlFor="email" error={fe.email} hint={`${providerLabel} didn't share a confirmed email, so we'll send you a code.`} required>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          aria-invalid={!!fe.email}
          onChange={(e) => {
            setEmail(e.target.value);
            dismiss("email");
          }}
        />
      </Field>
      <Button type="submit" name="intent" value="code" variant="secondary" size="sm" disabled={pending}>
        {codeSent ? "Send a new code" : "Send code"}
      </Button>
    </div>
  ) : (
    <Field label={employer ? "Work email" : "Email"} htmlFor="email" hint={`Confirmed by ${providerLabel}.`}>
      <Input id="email" value={verifiedEmail} readOnly disabled />
    </Field>
  );

  const errorBanner = state?.error ? (
    <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-fg">
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {state.error}
    </p>
  ) : null;

  if (linking) {
    return (
      <form action={action} className="space-y-4" noValidate onSubmit={onSubmit}>
        {errorBanner}
        {emailField}
        <p className="rounded-md bg-primary-soft/50 px-3 py-2 text-sm" data-testid="oauth-link-existing">
          There&apos;s already a Matchbase account for {sent.email}. Enter the code to connect {providerLabel} to it and sign in.
        </p>
        {codeBlock}
        <Button type="submit" name="intent" value="link" className="w-full" disabled={pending}>
          {pending ? "Connecting…" : `Connect ${providerLabel} and sign in`}
        </Button>
      </form>
    );
  }

  const businessReady = !employer || biz.ready;
  const ready = businessReady && (!needsCode || codeSent);

  return (
    <form action={action} className="space-y-4" noValidate onSubmit={onSubmit}>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium">I want to…</legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { v: "employer", label: "Hire people", icon: Briefcase },
              { v: "candidate", label: "Find work", icon: UserRound },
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
              <span className="block text-sm font-semibold">{o.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {errorBanner}
      <Field label="Full name" htmlFor="name" error={fe.name} hint={initialName ? undefined : `${providerLabel} didn't share your name.`} required>
        <Input
          id="name"
          name="name"
          autoComplete="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            dismiss("name");
          }}
          aria-invalid={!!fe.name}
        />
      </Field>
      {emailField}
      {codeBlock}
      {employer ? (
        <BusinessFields biz={biz} fe={fe} dismiss={dismiss} pending={pending} checkPrompt="We check your ABN with the Australian Business Register before creating your account." />
      ) : null}
      <div>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="terms"
            checked={terms}
            onChange={(e) => {
              setTerms(e.target.checked);
              dismiss("terms");
            }}
            className="mt-0.5 size-4 accent-[var(--primary)]"
            aria-invalid={!!fe.terms}
          />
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
      <Button type="submit" name="intent" value="create" className="w-full" disabled={pending || !ready}>
        {pending ? "Creating account…" : employer ? "Create employer account" : "Create free profile"}
      </Button>
      {!ready ? (
        <p className="text-center text-xs text-muted-foreground">
          {needsCode && !codeSent ? "Send a code to your email to continue." : "Check your ABN above to continue."}
        </p>
      ) : !employer ? (
        <p className="text-center text-xs text-muted-foreground">Your profile stays private until you choose to make it discoverable.</p>
      ) : null}
    </form>
  );
}
