"use client";

import { startTransition, useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Briefcase, CircleAlert, UserRound } from "lucide-react";
import { signup } from "@/server/actions/auth";
import { normalizeVerificationCode, readSignupFields, toFieldErrors, verificationCodeFormatError } from "@/lib/signup-validation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { AbnResultPanel, abnChoiceComplete, initialAbnChoice, type AbnChoice } from "@/components/auth/abn-result-panel";
import { normaliseAbn } from "@/lib/abn/format";
import type { AbnCheckView } from "@/lib/abn/types";
import { DemoNotice } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

export function SignupForm({ initialType }: { initialType: "employer" | "candidate" }) {
  const [state, action, pending] = useActionState(signup, undefined);
  const [type, setType] = useState(initialType);
  const [name, setName] = useState("");
  const [organisation, setOrganisation] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [terms, setTerms] = useState(false);
  const [abn, setAbn] = useState("");
  const [differentTradingName, setDifferentTradingName] = useState(false);
  const [tradingName, setTradingName] = useState("");
  const [workplace, setWorkplace] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [clientFieldErrors, setClientFieldErrors] = useState<Record<string, string>>({});
  const [dismissedFields, setDismissedFields] = useState<string[]>([]);
  const [demoDelivery, setDemoDelivery] = useState<{ email: string; code: string } | null>(null);
  const incomingDelivery = state?.verification?.demoCode ? { email: state.verification.email, code: state.verification.demoCode } : null;
  if (incomingDelivery && (demoDelivery?.email !== incomingDelivery.email || demoDelivery.code !== incomingDelivery.code)) {
    setDemoDelivery(incomingDelivery);
    setVerificationCode("");
  }

  const [abnView, setAbnView] = useState<AbnCheckView | null>(null);
  const [abnChoice, setAbnChoice] = useState<AbnChoice>({ decision: "", name: "" });
  const [editingAbn, setEditingAbn] = useState(false);
  if (state?.abn && state.abn !== abnView) {
    setAbnView(state.abn);
    setAbnChoice(initialAbnChoice(state.abn));
    setEditingAbn(false);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const onVerifyStep = Boolean(state?.verification && state.verification.email === normalizedEmail);
  const issuedCode = onVerifyStep ? (state?.verification?.demoCode ?? (demoDelivery?.email === normalizedEmail ? demoDelivery.code : undefined)) : undefined;

  const employer = type === "employer";
  const typedTradingName = differentTradingName ? tradingName.trim() : "";
  const abnFresh =
    !!abnView &&
    !editingAbn &&
    abnView.checkedFor.abn === normaliseAbn(abn) &&
    abnView.checkedFor.organisation === organisation.trim() &&
    abnView.checkedFor.tradingName === typedTradingName;
  const panelView = employer && onVerifyStep && abnFresh ? abnView : null;
  const abnReady = !employer || (!!panelView && abnChoiceComplete(panelView, abnChoice));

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
    const form = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const intent = submitter instanceof HTMLButtonElement && submitter.value === "create" ? "create" : submitter instanceof HTMLButtonElement && submitter.value === "abn" ? "abn" : "code";
    const data = new FormData(form, submitter instanceof HTMLElement ? submitter : undefined);
    const parsed = readSignupFields(data);
    const next = parsed.success ? {} : toFieldErrors(parsed.error);
    if (intent === "create") {
      const codeError = verificationCodeFormatError(normalizeVerificationCode(String(data.get("verificationCode") ?? "")));
      if (codeError) next.verificationCode = codeError;
    }
    if (Object.keys(next).length > 0) {
      setClientFieldErrors(next);
      setDismissedFields([]);
      return;
    }
    setClientFieldErrors({});
    setDismissedFields([]);
    startTransition(() => {
      action(data);
    });
  }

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
      {state?.error ? (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-fg">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {state.error}
        </p>
      ) : null}
      <Field label="Full name" htmlFor="name" error={fe.name} required>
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
      {type === "employer" ? (
        <Field label="Organisation name" htmlFor="organisation" error={fe.organisation} required>
          <Input
            id="organisation"
            name="organisation"
            autoComplete="organization"
            value={organisation}
            onChange={(e) => {
              setOrganisation(e.target.value);
              dismiss("organisation");
            }}
            aria-invalid={!!fe.organisation}
          />
        </Field>
      ) : null}
      {employer ? (
        <>
          <Field label="Australian Business Number (ABN)" htmlFor="abn" error={fe.abn} hint="11 digits. We check it with the Australian Business Register." required>
            <Input
              id="abn"
              name="abn"
              inputMode="numeric"
              autoComplete="off"
              placeholder="12 345 678 901"
              value={abn}
              onChange={(e) => {
                setAbn(e.target.value);
                dismiss("abn");
                dismiss("abnDecision");
              }}
              aria-invalid={!!fe.abn}
            />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={differentTradingName}
              onChange={(e) => setDifferentTradingName(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--primary)]"
            />
            <span>We trade under a different name</span>
          </label>
          {differentTradingName ? (
            <Field label="Trading name" htmlFor="tradingName" error={fe.tradingName} hint="The name customers know you by, if it's different from your organisation name.">
              <Input
                id="tradingName"
                name="tradingName"
                value={tradingName}
                onChange={(e) => {
                  setTradingName(e.target.value);
                  dismiss("tradingName");
                }}
                aria-invalid={!!fe.tradingName}
              />
            </Field>
          ) : null}
          <Field label="Workplace or store (optional)" htmlFor="workplace" error={fe.workplace} hint="For example, Sydney CBD store. It's kept separate from your business details.">
            <Input
              id="workplace"
              name="workplace"
              value={workplace}
              onChange={(e) => {
                setWorkplace(e.target.value);
                dismiss("workplace");
              }}
              aria-invalid={!!fe.workplace}
            />
          </Field>
          {panelView ? (
            <>
              <input type="hidden" name="abnDecision" value={abnChoice.decision} />
              <input type="hidden" name="abnName" value={abnChoice.decision === "confirm" ? abnChoice.name : ""} />
              <AbnResultPanel
                view={panelView}
                choice={abnChoice}
                onChoice={(c) => {
                  setAbnChoice(c);
                  dismiss("abnDecision");
                }}
                onEdit={() => {
                  setEditingAbn(true);
                  document.getElementById("abn")?.focus();
                }}
                error={fe.abnDecision}
                busy={pending}
              />
            </>
          ) : onVerifyStep ? (
            <div className="space-y-2 rounded-lg border border-dashed border-border p-3">
              <p className="text-sm text-muted-foreground">Check your ABN again after changing your business details.</p>
              <Button type="submit" name="intent" value="abn" variant="secondary" size="sm" className="w-full sm:w-auto" disabled={pending}>
                Check ABN
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      <Field label={type === "employer" ? "Work email" : "Email"} htmlFor="email" error={fe.email} required>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            dismiss("email");
          }}
          aria-invalid={!!fe.email}
        />
      </Field>
      <Field label="Password" htmlFor="password" error={fe.password} hint="At least 10 characters." required>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={password}
          aria-invalid={!!fe.password}
          onChange={(e) => {
            setPassword(e.target.value);
            dismiss("password");
            dismiss("confirmPassword");
          }}
        />
      </Field>
      <Field label="Confirm password" htmlFor="confirmPassword" error={fe.confirmPassword} required>
        <Input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          aria-invalid={!!fe.confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            dismiss("confirmPassword");
          }}
        />
      </Field>
      {onVerifyStep ? (
        <>
          {issuedCode ? (
            <div role="status" aria-live="polite">
              <DemoNotice className="w-full flex-wrap py-2 leading-relaxed">
                Demo delivery. Email is not configured, so this code was not emailed. Verification code <span className="font-mono text-sm font-semibold tracking-[0.18em]">{issuedCode}</span>
              </DemoNotice>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Enter the 6-digit verification code for this email.</p>
          )}
          <Field label="Verification code" htmlFor="verificationCode" error={fe.verificationCode} required>
            <Input
              id="verificationCode"
              name="verificationCode"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoCorrect="off"
              spellCheck={false}
              maxLength={6}
              value={verificationCode}
              aria-invalid={!!fe.verificationCode}
              onChange={(e) => {
                setVerificationCode(e.target.value);
                dismiss("verificationCode");
              }}
            />
          </Field>
        </>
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
      <SignupButtons onVerifyStep={onVerifyStep} accountLabel={employer ? "Create employer account" : "Create free profile"} pending={pending} canCreate={abnReady} />
      {type === "candidate" ? <p className="text-center text-xs text-muted-foreground">Your profile stays private until you choose to make it discoverable.</p> : null}
    </form>
  );
}

function SignupButtons({ onVerifyStep, accountLabel, pending, canCreate }: { onVerifyStep: boolean; accountLabel: string; pending: boolean; canCreate: boolean }) {
  const status = useFormStatus();
  const busy = pending || status.pending;
  const intent = String(status.data?.get("intent") ?? "");
  if (!onVerifyStep) {
    return (
      <Button type="submit" name="intent" value="code" className="w-full" disabled={busy}>
        {busy ? "Sending code…" : "Continue"}
      </Button>
    );
  }
  return (
    <div className="space-y-2">
      <Button type="submit" name="intent" value="create" className="w-full" disabled={busy || !canCreate}>
        {busy && intent === "create" ? "Creating account…" : accountLabel}
      </Button>
      <Button type="submit" name="intent" value="code" variant="secondary" className="w-full" disabled={busy}>
        {busy && intent === "code" ? "Sending code…" : "Send a new code"}
      </Button>
    </div>
  );
}
