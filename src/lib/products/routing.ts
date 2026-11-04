import type { ProductId, TeamsResponsibility } from "./types";

/** Public marketing product pages (unauthenticated). */
export const PUBLIC_PRODUCT_PATH: Record<ProductId, string> = {
  hiring: "/hiring",
  teams: "/teams",
};

/**
 * Authenticated product entry points — must not collide with public marketing pages.
 * Implementation pages remain under /employer/* and /candidate/*.
 */
export const PRODUCT_HOME: Record<ProductId, string> = {
  hiring: "/app/hiring",
  teams: "/app/teams",
};

export const HIRING_IMPLEMENTATION_HOME = "/employer/dashboard";
export const TEAMS_MANAGE_HOME = "/employer/teams";
export const TEAMS_MY_WORK_HOME = "/candidate/employee?view=overview";
export const JOB_SEARCH_HOME = "/candidate/dashboard";

export const PRODUCT_LAST_PATH_KEY: Record<ProductId, string> = {
  hiring: "mf-product-last-hiring",
  teams: "mf-product-last-teams",
};

/** Signup/setup intent carried from public CTAs (not an entitlement). */
export const PRODUCT_INTENT_KEY = "mf-product-intent";

/** Paths that belong to Matchbase Hiring (employer). */
export function isHiringPath(pathname: string, search = ""): boolean {
  if (pathname === "/app/hiring" || pathname.startsWith("/app/hiring/")) return true;
  if (pathname.startsWith("/employer/messages/team")) return false;
  if (pathname.startsWith("/employer/notifications")) {
    const section = new URLSearchParams(search.replace(/^\?/, "")).get("section");
    return section !== "workplace" && section !== "teams";
  }
  if (pathname.startsWith("/employer/requests")) {
    return new URLSearchParams(search.replace(/^\?/, "")).get("tab") === "hiring";
  }
  return /^\/employer\/(hiring|dashboard|jobs|candidates|talent-pool|interviews|messages)(\/|$)/.test(pathname);
}

/** Paths that belong to Teams → Manage team (employer). */
export function isTeamsManagePath(pathname: string, search = ""): boolean {
  if (pathname === "/app/teams" || pathname.startsWith("/app/teams/")) return true;
  if (pathname.startsWith("/employer/messages/team")) return true;
  if (pathname.startsWith("/employer/notifications")) {
    const section = new URLSearchParams(search.replace(/^\?/, "")).get("section");
    return section === "workplace" || section === "teams";
  }
  if (pathname.startsWith("/employer/requests")) {
    return new URLSearchParams(search.replace(/^\?/, "")).get("tab") !== "hiring";
  }
  return /^\/employer\/(teams|roster|employees|timesheets|time|payroll)(\/|$)/.test(pathname);
}

/** Personal Job Search (candidate) — independent of employer products. */
export function isJobSearchPath(pathname: string, search = ""): boolean {
  if (pathname.startsWith("/candidate/employee")) return false;
  if (pathname.startsWith("/candidate/messages") && new URLSearchParams(search.replace(/^\?/, "")).get("view") === "team") return false;
  if (pathname.startsWith("/candidate/notifications") && new URLSearchParams(search.replace(/^\?/, "")).get("section") === "my_job") return false;
  return pathname.startsWith("/candidate/");
}

export function isTeamsMyWorkPath(pathname: string, search = ""): boolean {
  if (pathname.startsWith("/candidate/employee")) return true;
  if (pathname.startsWith("/candidate/messages") && new URLSearchParams(search.replace(/^\?/, "")).get("view") === "team") return true;
  if (pathname.startsWith("/candidate/notifications") && new URLSearchParams(search.replace(/^\?/, "")).get("section") === "my_job") return true;
  return false;
}

export function productForEmployerPath(pathname: string, search = ""): ProductId | null {
  if (isHiringPath(pathname, search)) return "hiring";
  if (isTeamsManagePath(pathname, search)) return "teams";
  if (/^\/employer\/(analytics|team|billing|settings|account|verification)(\/|$)/.test(pathname)) return null;
  return null;
}

export function teamsResponsibilityForPath(pathname: string, search = ""): TeamsResponsibility | null {
  if (isTeamsMyWorkPath(pathname, search)) return "my_work";
  if (isTeamsManagePath(pathname, search)) return "manage";
  return null;
}

export function homeForProduct(product: ProductId, responsibility?: TeamsResponsibility): string {
  if (product === "hiring") return PRODUCT_HOME.hiring;
  if (responsibility === "my_work") return TEAMS_MY_WORK_HOME;
  return PRODUCT_HOME.teams;
}

/** Safe last-path restore: only same-origin relative paths for that product. */
export function resolveSavedProductDestination(product: ProductId, saved: string | null | undefined): string {
  if (!saved || !saved.startsWith("/") || saved.startsWith("//")) return PRODUCT_HOME[product];
  const pathOnly = saved.split("?")[0] ?? saved;
  if (product === "hiring" && isHiringPath(pathOnly, saved.includes("?") ? `?${saved.split("?")[1]}` : "")) return saved;
  if (product === "teams" && (isTeamsManagePath(pathOnly, saved.includes("?") ? `?${saved.split("?")[1]}` : "") || isTeamsMyWorkPath(pathOnly, saved.includes("?") ? `?${saved.split("?")[1]}` : ""))) {
    return saved;
  }
  return PRODUCT_HOME[product];
}

export function parseProductIntent(raw: string | null | undefined): ProductId | "both" | null {
  if (raw === "hiring" || raw === "teams" || raw === "both") return raw;
  return null;
}
