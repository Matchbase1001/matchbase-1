"use client";

import { useState, useTransition } from "react";
import { setPortalBetaMode } from "@/server/actions/portal-beta";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Switch } from "@/components/ui/primitives";

/** The Admin Portal switch. Yes saves the platform setting. No leaves it unchanged. */
export function BetaModeControl({ enabled }: { enabled: boolean }) {
  const [on, setOn] = useState(enabled);
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const turningOn = pending === true;

  return (
    <>
      <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5">
        <span className="text-sm font-medium text-foreground">Beta mode</span>
        <span className="text-xs text-muted-foreground">{on ? "On" : "Off"}</span>
        <Switch checked={on} onCheckedChange={setPending} disabled={busy} aria-label="Beta mode" />
      </div>
      <Dialog open={pending !== null} onOpenChange={(open) => { if (!open && !busy) setPending(null); }}>
        <DialogContent title={turningOn ? "Switch to beta mode?" : "Switch to live mode?"} className="max-w-sm">
          <p className="text-sm text-foreground">
            {turningOn ? "Are you sure you want to switch to beta mode?" : "Are you sure you want to switch to live mode?"}
          </p>
          {error ? <p role="alert" className="mt-3 text-sm text-danger-fg">{error}</p> : null}
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setPending(null)}>
              No
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || pending === null}
              onClick={() => {
                if (pending === null) return;
                const next = pending;
                const form = new FormData();
                form.set("enabled", next ? "yes" : "no");
                start(async () => {
                  const result = await setPortalBetaMode(undefined, form);
                  if (!result.ok) {
                    setError(result.error);
                    return;
                  }
                  setOn(next);
                  setError(null);
                  setPending(null);
                });
              }}
            >
              {busy ? "Saving…" : "Yes"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
