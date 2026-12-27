"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/overlay";
import {
  PRODUCT_LABELS,
  PRODUCT_PREF_KEY,
  PRODUCT_SHORT_LABELS,
  TEAMS_RESPONSIBILITY_PREF_KEY,
  type ProductId,
  type TeamsResponsibility,
} from "@/lib/products/types";
import {
  PRODUCT_HOME,
  candidateProductDestination,
  explicitTeamsDestination,
  isHiringPath,
  isJobSearchPath,
  isSharedCandidateAccountPath,
  isTeamsManagePath,
  isTeamsMyWorkPath,
  productLastPathStorageKey,
  resolveSavedProductDestination,
} from "@/lib/products/routing";
import { cn } from "@/lib/utils";

/** Remember an explicit My work / Manage team choice. A later generic Teams entry may restore it. */
export function rememberTeamsResponsibility(responsibility: TeamsResponsibility) {
  try {
    window.localStorage.setItem(TEAMS_RESPONSIBILITY_PREF_KEY, responsibility);
    document.cookie = `${TEAMS_RESPONSIBILITY_PREF_KEY}=${responsibility}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    /* storage can be blocked; the link destination is still explicit */
  }
}

function rememberProduct(product: ProductId) {
  try {
    window.localStorage.setItem(PRODUCT_PREF_KEY, product);
    document.cookie = `${PRODUCT_PREF_KEY}=${product}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    /* ignore quota / private mode */
  }
}

function rememberLastPath(product: ProductId, userId: string, pathWithSearch: string) {
  try {
    window.localStorage.setItem(productLastPathStorageKey(product, userId), pathWithSearch);
  } catch {
    /* ignore quota / private mode */
  }
}

function readLastPath(product: ProductId, userId: string): string | null {
  try {
    return window.localStorage.getItem(productLastPathStorageKey(product, userId));
  } catch {
    return null;
  }
}

/** Persist last valid destination while browsing so Switch product can restore it. */
export function useRememberProductPath(
  product: ProductId | null,
  userId: string | null | undefined,
  scope: "employer" | "candidate" = "employer",
) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  useEffect(() => {
    if (!product || !pathname || !userId) return;
    const search = searchParams?.toString();
    const query = search ? `?${search}` : "";
    const full = search ? `${pathname}?${search}` : pathname;
    if (scope === "candidate") {
      if (isSharedCandidateAccountPath(pathname) && (product === "hiring" || product === "teams")) {
        rememberProduct(product);
      } else if (product === "hiring" && isJobSearchPath(pathname, query)) {
        rememberLastPath("hiring", userId, full);
        rememberProduct("hiring");
      } else if (product === "teams" && isTeamsMyWorkPath(pathname, query)) {
        rememberLastPath("teams", userId, full);
        rememberProduct("teams");
      }
      return;
    }
    if (product === "hiring" && isHiringPath(pathname, query)) {
      rememberLastPath("hiring", userId, full);
      rememberProduct("hiring");
    } else if (
      product === "teams" &&
      (isTeamsManagePath(pathname, query) || isTeamsMyWorkPath(pathname, query))
    ) {
      rememberLastPath("teams", userId, full);
      rememberProduct("teams");
    }
  }, [product, pathname, searchParams, scope, userId]);
}

/** Top-of-sidebar product name only — not a chooser. */
export function ProductIdentity({
  current,
  collapsed,
  tone = "sidebar",
}: {
  current: ProductId;
  collapsed?: boolean;
  tone?: "sidebar" | "surface";
}) {
  const label = PRODUCT_LABELS[current];
  const short = PRODUCT_SHORT_LABELS[current];
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2",
        collapsed && "justify-center",
        tone === "sidebar" ? "text-white" : "text-foreground",
      )}
      aria-label={label}
    >
      {collapsed ? (
        <span className="text-[11px] font-semibold tracking-wide">{short[0]}</span>
      ) : (
        <p className="truncate text-sm font-semibold">{label}</p>
      )}
    </div>
  );
}

/**
 * Bottom-sidebar “Switch product” control. Shown only when the person has
 * effective access to both products. Organisation switching stays separate.
 */
export function SwitchProductControl({
  current,
  available,
  userId,
  collapsed,
  tone = "sidebar",
  locked,
  scope = "employer",
}: {
  current: ProductId;
  available: readonly ProductId[];
  /** Scopes the restored page so one demo persona cannot open another's last path. */
  userId: string;
  collapsed?: boolean;
  tone?: "sidebar" | "surface";
  /** Products listed but not navigable. The value is the explanation shown on activate. */
  locked?: Partial<Record<ProductId, string>>;
  /** Candidate shell restores Job Search and My work. Employer shell is unchanged. */
  scope?: "employer" | "candidate";
}) {
  useRememberProductPath(current, userId, scope);
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const products = (["hiring", "teams"] as const).filter((product) => available.includes(product) || locked?.[product]);
  if (products.length < 2) return null;

  function selectProduct(product: ProductId) {
    const reason = locked?.[product];
    if (reason) {
      setNotice(reason);
      return;
    }
    rememberProduct(product);
    if (product === current) return;
    const saved = readLastPath(product, userId);
    const dest = scope === "candidate" ? candidateProductDestination(product, saved) : resolveSavedProductDestination(product, saved);
    router.push(dest);
  }

  return (
    <>
      <div
        role="group"
        aria-label="Teams and Hiring"
        className={cn(
          "grid grid-cols-2 gap-1 rounded-full p-1",
          tone === "sidebar" ? "bg-black/25" : "bg-muted",
          collapsed && "w-full",
        )}
      >
        {products.map((product) => {
          const reason = locked?.[product];
          const active = product === current && !reason;
          const label = PRODUCT_SHORT_LABELS[product];
          return (
            <button
              key={product}
              type="button"
              aria-pressed={active}
              aria-label={reason ? `${PRODUCT_LABELS[product]}, unavailable` : PRODUCT_LABELS[product]}
              title={reason ?? PRODUCT_LABELS[product]}
              onClick={() => selectProduct(product)}
              className={cn(
                "flex h-7 min-w-0 items-center justify-center rounded-full px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-0",
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : tone === "sidebar"
                    ? "text-sidebar-muted hover:text-white focus-visible:outline-white/60"
                    : "text-muted-foreground hover:text-foreground focus-visible:outline-ring",
                reason && "opacity-60",
              )}
            >
              <span className={cn("truncate", collapsed && "sr-only")}>{label}</span>
              {collapsed ? <span aria-hidden>{label[0]}</span> : null}
            </button>
          );
        })}
      </div>
      <Dialog open={notice !== null} onOpenChange={(open) => { if (!open) setNotice(null); }}>
        {notice ? (
          <DialogContent title="Matchbase Teams" description={notice} className="max-w-sm">
            <DialogClose asChild>
              <Button type="button">OK</Button>
            </DialogClose>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}

/** @deprecated Prefer ProductIdentity + SwitchProductControl. Kept for transitional imports. */
export function ProductSwitcher(props: {
  current: ProductId;
  available: readonly ProductId[];
  collapsed?: boolean;
  tone?: "sidebar" | "surface";
}) {
  return <ProductIdentity current={props.current} collapsed={props.collapsed} tone={props.tone} />;
}

/** Compact responsibility switch inside Teams (not a product). */
export function TeamsResponsibilitySwitch({
  current,
  showMyWork,
  showManage,
  myWorkHref = explicitTeamsDestination("my_work"),
  manageHref = explicitTeamsDestination("manage"),
  tone = "surface",
}: {
  current: "my_work" | "manage";
  showMyWork: boolean;
  showManage: boolean;
  myWorkHref?: string;
  manageHref?: string;
  tone?: "sidebar" | "surface";
}) {
  if (!showMyWork || !showManage) return null;
  const item = (active: boolean) =>
    cn(
      "flex-1 rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors",
      tone === "sidebar"
        ? active
          ? "bg-sidebar text-white shadow-sm"
          : "text-sidebar-muted hover:text-white"
        : active
          ? "bg-surface text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground",
    );
  return (
    <div
      role="group"
      aria-label="Teams responsibility"
      className={cn("flex gap-1 rounded-lg p-1", tone === "sidebar" ? "bg-sidebar-accent/50" : "bg-muted")}
    >
      <Link
        href={myWorkHref}
        aria-current={current === "my_work" ? "page" : undefined}
        className={item(current === "my_work")}
        onClick={() => rememberTeamsResponsibility("my_work")}
      >
        My work
      </Link>
      <Link
        href={manageHref}
        aria-current={current === "manage" ? "page" : undefined}
        className={item(current === "manage")}
        onClick={() => rememberTeamsResponsibility("manage")}
      >
        Manage team
      </Link>
    </div>
  );
}
