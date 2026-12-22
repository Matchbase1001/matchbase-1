"use client";

import { useEffect, useRef } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id: string) => void;
    };
    __matchbaseTurnstileReady?: () => void;
  }
}

const SCRIPT_ID = "cf-turnstile-script";
const READY_EVENT = "matchbase:turnstile-ready";

/**
 * Cloudflare Turnstile "verify you're human". Renders nothing unless the site
 * key is set. Calls onToken with a fresh token, or "" when it expires.
 */
export function HumanCheck({ onToken, resetSignal = 0 }: { onToken: (token: string) => void; resetSignal?: number }) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const tokenCallback = useRef(onToken);
  useEffect(() => {
    tokenCallback.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!siteKey) return;
    const render = () => {
      if (!box.current || !window.turnstile || widget.current) return;
      widget.current = window.turnstile.render(box.current, {
        sitekey: siteKey,
        callback: (token: string) => tokenCallback.current(token),
        "expired-callback": () => tokenCallback.current(""),
        "error-callback": () => tokenCallback.current(""),
      });
    };
    if (window.turnstile) render();
    window.addEventListener(READY_EVENT, render);
    if (!document.getElementById(SCRIPT_ID)) {
      window.__matchbaseTurnstileReady = () => window.dispatchEvent(new Event(READY_EVENT));
      const script = document.createElement("script");
      script.id = SCRIPT_ID;
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__matchbaseTurnstileReady";
      script.async = true;
      document.head.appendChild(script);
    }
    return () => {
      window.removeEventListener(READY_EVENT, render);
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey]);

  // A token works once: after a failed submit, ask for a new one.
  useEffect(() => {
    if (resetSignal && widget.current && window.turnstile) {
      window.turnstile.reset(widget.current);
      tokenCallback.current("");
    }
  }, [resetSignal]);

  if (!siteKey) return null;
  return <div ref={box} className="min-h-[65px]" />;
}
