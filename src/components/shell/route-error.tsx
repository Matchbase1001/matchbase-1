"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shared error boundary body. Shows the digest so support can correlate with server logs. */
export function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const permission = error.name === "AuthorizationError" || /does not have permission/i.test(error.message);
  return (
    <div role="alert" className="mx-auto mt-12 flex max-w-lg flex-col items-center gap-4 rounded-xl border border-border bg-surface px-6 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-danger-bg text-danger-fg">
        <AlertTriangle className="size-5" aria-hidden />
      </span>
      <div className="space-y-1.5">
        <h1 className="text-lg font-semibold">{permission ? "You don't have permission to do that" : "Something went wrong"}</h1>
        <p className="text-sm text-muted-foreground">
          {permission ? "Ask an organisation owner or administrator if you need access." : "The page couldn't be loaded. Nothing was changed. Try again, and if it keeps happening, contact support."}
        </p>
        {error.digest ? <p className="font-mono text-xs text-muted-foreground">Reference: {error.digest}</p> : null}
      </div>
      <Button variant="secondary" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
