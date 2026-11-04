"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeftRight, Check } from "lucide-react";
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
  type ProductId,
} from "@/lib/products/types";
import {
  PRODUCT_HOME,
  PRODUCT_LAST_PATH_KEY,
  isHiringPath,
  isTeamsManagePath,
  isTeamsMyWorkPath,
  resolveSavedProductDestination,
} from "@/lib/products/routing";
import { cn } from "@/lib/utils";

function rememberProduct(product: ProductId) {
  try {
    window.localStorage.setItem(PRODUCT_PREF_KEY, product);
    document.cookie = `${PRODUCT_PREF_KEY}=${product}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    /* ignore quota / private mode */
  }
}

function rememberLastPath(product: ProductId, pathWithSearch: string) {
  try {
    window.localStorage.setItem(PRODUCT_LAST_PATH_KEY[product], pathWithSearch);
  } catch {
    /* ignore */
  }
}

function readLastPath(product: ProductId): string | null {
  try {
    return window.localStorage.getItem(PRODUCT_LAST_PATH_KEY[product]);
  } catch {
    return null;
  }
}

/** Persist last valid destination while browsing so Switch product can restore it. */
export function useRememberProductPath(product: ProductId | null) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  useEffect(() => {
    if (!product || !pathname) return;
    const search = searchParams?.toString();
    const full = search ? `${pathname}?${search}` : pathname;
    if (product === "hiring" && isHiringPath(pathname, search ? `?${search}` : "")) {
      rememberLastPath("hiring", full);
      rememberProduct("hiring");
    } else if (
      product === "teams" &&
      (isTeamsManagePath(pathname, search ? `?${search}` : "") || isTeamsMyWorkPath(pathname, search ? `?${search}` : ""))
    ) {
      rememberLastPath("teams", full);
      rememberProduct("teams");
    }
  }, [product, pathname, searchParams]);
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
  collapsed,
  tone = "sidebar",
}: {
  current: ProductId;
  available: readonly ProductId[];
  collapsed?: boolean;
  tone?: "sidebar" | "surface";
}) {
  useRememberProductPath(current);
  if (available.length < 2) return null;

  return (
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
        {available.map((p) => {
          const dest = resolveSavedProductDestination(p, typeof window !== "undefined" ? readLastPath(p) : null);
          return (
            <DropdownMenuItem
              key={p}
              className="items-start gap-3 py-2.5"
              onSelect={() => {
                rememberProduct(p);
                if (p === current) return;
                // Full navigation so product chrome remounts with the correct nav.
                window.location.assign(dest);
              }}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{PRODUCT_LABELS[p]}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{PRODUCT_TAGLINES[p]}</span>
              </span>
              {p === current ? <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-label="Current product" /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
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
  myWorkHref = "/candidate/employee?view=overview",
  manageHref = PRODUCT_HOME.teams,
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
        onClick={() => {
          try {
            window.localStorage.setItem("mf-teams-responsibility", "my_work");
            document.cookie = `mf-teams-responsibility=my_work; path=/; max-age=31536000; samesite=lax`;
          } catch {
            /* ignore */
          }
        }}
      >
        My work
      </Link>
      <Link
        href={manageHref}
        aria-current={current === "manage" ? "page" : undefined}
        className={item(current === "manage")}
        onClick={() => {
          try {
            window.localStorage.setItem("mf-teams-responsibility", "manage");
            document.cookie = `mf-teams-responsibility=manage; path=/; max-age=31536000; samesite=lax`;
          } catch {
            /* ignore */
          }
        }}
      >
        Manage team
      </Link>
    </div>
  );
}
