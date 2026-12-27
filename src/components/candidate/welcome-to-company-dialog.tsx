"use client";

import { Dialog as RDialog } from "radix-ui";
import { Button } from "@/components/ui/button";

/**
 * Celebration shown after the candidate accepts a company invitation.
 * Continue navigates into My Job — employment is already created server-side.
 */
export function WelcomeToCompanyDialog({
  open,
  companyName,
  roleTitle,
  onContinue,
}: {
  open: boolean;
  companyName: string;
  roleTitle?: string;
  onContinue: () => void;
}) {
  return (
    <RDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onContinue();
      }}
    >
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 bg-navy/50 backdrop-blur-[2px] dark:bg-black/70" />
        <RDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-card-border bg-surface shadow-card px-6 py-8 text-center shadow-2xl focus-visible:outline-none">
          <div className="welcome-tick mx-auto mb-5 flex size-20 items-center justify-center" aria-hidden>
            <svg className="size-20" viewBox="0 0 52 52" fill="none">
              <circle
                className="welcome-tick-circle"
                cx="26"
                cy="26"
                r="24"
                stroke="var(--positive-fg)"
                strokeWidth="2.5"
                fill="var(--positive-bg)"
              />
              <path
                className="welcome-tick-check"
                d="M15.5 27.5 L22.5 34 L36.5 19.5"
                stroke="var(--positive-fg)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <RDialog.Title className="text-xl font-semibold tracking-tight text-foreground">Congratulations!</RDialog.Title>
          <RDialog.Description className="mt-2 text-sm text-muted-foreground">
            Welcome to <span className="font-medium text-foreground">{companyName}</span>
            {roleTitle ? (
              <>
                {" "}
                as <span className="font-medium text-foreground">{roleTitle}</span>
              </>
            ) : null}
            . Your My Job workplace is ready.
          </RDialog.Description>
          <Button type="button" className="mt-7 w-full" onClick={onContinue}>
            Continue
          </Button>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
