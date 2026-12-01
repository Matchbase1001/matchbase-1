import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export function JourneyFrame({
  eyebrow,
  title,
  description,
  step,
  stepCount,
  stepLabel,
  children,
  help,
  error,
  onBack,
  onContinue,
  continueLabel = "Continue",
  continueDisabled,
  pending,
  onCancel,
}: {
  eyebrow: string;
  title: string;
  description: string;
  step: number;
  stepCount: number;
  stepLabel: string;
  children: ReactNode;
  help?: ReactNode;
  error?: string | null;
  onBack?: () => void;
  onContinue?: () => void;
  continueLabel?: string;
  continueDisabled?: boolean;
  pending?: boolean;
  onCancel?: () => void;
}) {
  return (
    <section className="mx-auto max-w-xl">
      <Link href="/candidate/verify" className="text-sm text-primary hover:underline">
        Verification overview
      </Link>
      <p className="mt-4 text-sm font-medium text-primary">{eyebrow}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      <p className="mt-4 text-xs font-medium text-muted-foreground">
        Step {step + 1} of {stepCount} · {stepLabel}
      </p>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-neutral-bg" aria-hidden>
        <div className="h-full bg-primary" style={{ width: `${((step + 1) / stepCount) * 100}%` }} />
      </div>
      <div className="mt-6 space-y-4">{children}</div>
      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger-fg">
          {error}
        </p>
      ) : null}
      {help ? (
        <details className="mt-4 text-sm text-muted-foreground">
          <summary className="cursor-pointer text-foreground">More about this step</summary>
          <div className="mt-2 space-y-2">{help}</div>
        </details>
      ) : null}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-2">
          {onBack ? (
            <Button type="button" variant="ghost" disabled={pending} onClick={onBack}>
              Back
            </Button>
          ) : (
            <span />
          )}
          {onCancel ? (
            <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
        </div>
        {onContinue ? (
          <Button type="button" disabled={pending || continueDisabled} onClick={onContinue}>
            {pending ? "Working…" : continueLabel}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
