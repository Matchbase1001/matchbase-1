"use client";

import { createBrowserClient } from "@supabase/ssr";
import { useEffect, useState } from "react";
import { RESET_SITE_KEY, recoverySite } from "@/lib/auth/password-recovery";
import { supabaseProjectUrl } from "@/server/supabase/project-url";

/**
 * Reset emails can land on the Site URL with a code or hash tokens. Send those
 * visits to Create a new password instead of leaving the person on the home page.
 */
export function RecoveryCatcher() {
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!projectUrl || !anonKey) return;

    const path = window.location.pathname;
    if (path === "/auth" || path.startsWith("/auth/")) return;

    const search = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    let storedSite: string | null = null;
    try {
      storedSite = sessionStorage.getItem(RESET_SITE_KEY);
    } catch {
      storedSite = null;
    }
    const site = recoverySite(search.get("site") ?? storedSite);
    const resetHref = (invalid: boolean) => `/reset-password/live?site=${site}${invalid ? "&invalid=1" : ""}`;

    const hashRecovery = hash.get("type") === "recovery" && !!hash.get("access_token") && !!hash.get("refresh_token");
    const hashError = !!hash.get("error") && (hash.get("type") === "recovery" || hash.get("type") === null);
    const queryRecovery =
      search.get("type") === "recovery" ||
      search.has("token_hash") ||
      (path === "/" && search.has("code") && !search.has("state")) ||
      (search.has("error") && (search.has("error_code") || search.has("error_description")));

    if (hashError && !hashRecovery) {
      window.location.replace(resetHref(true));
      return;
    }

    if (hashRecovery) {
      setOpening(true);
      const supabase = createBrowserClient(supabaseProjectUrl(projectUrl), anonKey);
      void supabase.auth
        .setSession({
          access_token: hash.get("access_token")!,
          refresh_token: hash.get("refresh_token")!,
        })
        .then(({ error }) => {
          window.location.replace(resetHref(!!error));
        });
      return;
    }

    if (!queryRecovery) return;
    const next = new URL("/auth/recovery", window.location.origin);
    search.forEach((value, name) => next.searchParams.set(name, value));
    next.searchParams.set("site", site);
    window.location.replace(`${next.pathname}${next.search}`);
  }, []);

  if (!opening) return null;
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-background/90 text-sm text-muted-foreground" role="status">
      Opening your reset link…
    </div>
  );
}
