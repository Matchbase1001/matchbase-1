"use client";

import { useState, useTransition } from "react";
import { Dialog as RDialog } from "radix-ui";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { dismissWelcome } from "@/server/actions/welcome";

/** Small first-account welcome. Get started only closes the popup. */
export function WelcomeToMatchbase({ open: initiallyOpen }: { open: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [pending, start] = useTransition();

  const close = () => {
    start(async () => {
      await dismissWelcome();
      setOpen(false);
    });
  };

  if (!open) return null;

  return (
    <RDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <RDialog.Portal>
        <RDialog.Overlay className="welcome-matchbase-overlay fixed inset-0 z-50 bg-navy/45 backdrop-blur-[2px] dark:bg-black/70" />
        <RDialog.Content className="welcome-matchbase-card fixed top-1/2 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-card-border bg-surface px-6 py-8 text-center shadow-2xl focus-visible:outline-none">
          <div className="welcome-matchbase-logo mx-auto mb-5 flex size-16 items-center justify-center rounded-full bg-primary-soft">
            <LogoMark className="h-9" />
          </div>
          <div className="welcome-matchbase-copy">
            <Wordmark className="text-[22px]" />
            <RDialog.Title className="mt-4 text-2xl font-semibold tracking-tight text-navy">Welcome to Matchbase</RDialog.Title>
            <RDialog.Description className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Your account is ready. Take a look around, and get started whenever you feel ready.
            </RDialog.Description>
          </div>
          <Button type="button" className="mt-7 w-full" disabled={pending} onClick={close}>
            Get started
          </Button>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
