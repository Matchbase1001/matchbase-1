"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

export interface SignInOption {
  provider: "google" | "apple";
  label: string;
  /** "standin": no keys yet, so a local test screen stands in for the provider (development only). */
  mode: "live" | "standin";
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.27c0-.82-.07-1.6-.2-2.36H12v4.47h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.73Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.29 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4.01-3.1Z" />
      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.6 4.58 1.8l3.44-3.44A11.97 11.97 0 0 0 1.28 6.6l4.01 3.1C6.23 6.86 8.88 4.75 12 4.75Z" />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px] fill-current" aria-hidden>
      <path d="M16.37 12.62c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.77-3.32-1.8-1.41-.14-2.76.83-3.47.83-.72 0-1.82-.81-2.99-.79a4.43 4.43 0 0 0-3.75 2.27c-1.6 2.77-.41 6.88 1.15 9.13.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.78.74 2.99.72 1.24-.02 2.02-1.12 2.77-2.23a9.9 9.9 0 0 0 1.26-2.58 3.99 3.99 0 0 1-2.43-3.65ZM14.1 5.86c.63-.77 1.06-1.83.94-2.89-.91.04-2.02.61-2.67 1.37-.58.67-1.1 1.76-.96 2.8 1.02.08 2.06-.51 2.69-1.28Z" />
    </svg>
  );
}

/**
 * "Continue with Google / Apple". Plain links rather than <Link> so the
 * browser never prefetches the start route (which sets a handshake cookie).
 */
export function OAuthButtons({ options, next, site, verb = "Continue" }: { options: SignInOption[]; next?: string; site: "seeker" | "employer"; verb?: string }) {
  const [pending, setPending] = useState<string | null>(null);
  if (options.length === 0) return null;
  const params = new URLSearchParams();
  if (site === "employer") params.set("site", "employer");
  if (next) params.set("next", next);
  const query = params.size ? `?${params}` : "";
  return (
    <div className="space-y-2" data-testid="oauth-buttons">
      {options.map((o) => {
        const busy = pending === o.provider;
        return (
          <a
            key={o.provider}
            href={`/auth/${o.provider}/start${query}`}
            aria-busy={busy}
            aria-disabled={pending !== null}
            onClick={(event) => {
              if (pending) {
                event.preventDefault();
                return;
              }
              setPending(o.provider);
            }}
            className={cn(
              "flex h-10 w-full items-center justify-center gap-2 rounded-md border text-sm font-medium outline-ring transition-colors focus-visible:outline-2",
              pending && !busy ? "pointer-events-none opacity-60" : "",
              o.provider === "apple" ? "border-black bg-black text-white hover:bg-black/85" : "border-border-strong bg-surface hover:bg-surface-subtle",
            )}
          >
            {o.provider === "google" ? <GoogleMark /> : <AppleMark />}
            <span>{busy ? "Continuing…" : `${verb} with ${o.label}`}</span>
          </a>
        );
      })}
    </div>
  );
}

export function OrDivider({ label = "or" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground" role="separator">
      <span className="h-px flex-1 bg-border" />
      {label}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
