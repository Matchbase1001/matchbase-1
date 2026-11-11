"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeftRight, Check, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/overlay";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/overlay";
import {
  PRODUCT_LABELS,
  PRODUCT_PREF_KEY,
  PRODUCT_SHORT_LABELS,
  PRODUCT_TAGLINES,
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
      if (product === "hiring" && isJobSearchPath(pathname, query)) {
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
  const [notice, setNotice] = useState<string | null>(null);
  const products = (["hiring", "teams"] as const).filter((product) => available.includes(product) || locked?.[product]);
  if (products.length < 2) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex h-9 w-full items-center gap-3 rounded-md text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-0",
              tone === "sidebar"
                ? "px-2.5 text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white focus-visible:outline-white/60"
                : "px-2.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring",
              collapsed && "justify-center px-0",
            )}
            aria-label="Switch product"
          >
            <ArrowLeftRight className="size-[18px] shrink-0" aria-hidden />
            {!collapsed ? <span className="truncate">Switch product</span> : <span className="sr-only">Switch product</span>}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-72" align="start" side="top">
          <DropdownMenuLabel>Switch product</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {products.map((p) => {
            const reason = locked?.[p];
            return (
              <DropdownMenuItem
                key={p}
                className={cn("items-start gap-3 py-2.5", reason && "text-muted-foreground opacity-60")}
                aria-label={reason ? `${PRODUCT_LABELS[p]}, unavailable` : undefined}
                onSelect={() => {
                  if (reason) {
                    setNotice(reason);
                    return;
                  }
                  rememberProduct(p);
                  if (p === current) return;
                  const saved = readLastPath(p, userId);
                  const dest = scope === "candidate" ? candidateProductDestination(p, saved) : resolveSavedProductDestination(p, saved);
                  // Full navigation so product chrome remounts with the correct nav.
                  window.location.assign(dest);
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{PRODUCT_LABELS[p]}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{reason ?? PRODUCT_TAGLINES[p]}</span>
                </span>
                {reason ? <Lock className="mt-0.5 size-4 shrink-0" aria-hidden /> : null}
                {p === current && !reason ? <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-label="Current product" /> : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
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
