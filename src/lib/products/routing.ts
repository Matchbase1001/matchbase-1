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

/** Explicit My work / Manage team destinations. `/app/teams` stays the preference-restoring entry. */
export function explicitTeamsDestination(responsibility: TeamsResponsibility): string {
  return responsibility === "my_work" ? TEAMS_MY_WORK_HOME : TEAMS_MANAGE_HOME;
}
export const JOB_SEARCH_HOME = "/candidate/dashboard";

/** Shown when Teams is locked, and when a direct Teams link is refused. */
export const TEAMS_LOCKED_MESSAGE =
  "Matchbase Teams will be available once you’ve been hired and added to an employer’s team.";

export const TEAMS_LOCKED_HREF = "/candidate/dashboard?teams=locked";

/**
 * Live roster, clocking, and workplace chat. Onboarding and ended employments do not qualify.
 */
export function hasActiveTeamMembership(statuses: readonly (string | undefined | null)[]): boolean {
  return statuses.some((status) => status === "active");
}

/**
 * My work portal: getting started, active work, or past employment.
 * This does not grant workplace chat or live roster actions.
 */
export function hasWorkPortalMembership(statuses: readonly (string | undefined | null)[]): boolean {
  return statuses.some(
    (status) => status === "active" || status === "onboarding" || status === "pending" || status === "ended" || status === "inactive",
  );
}

export const PRODUCT_LAST_PATH_KEY: Record<ProductId, string> = {
  hiring: "mf-product-last-hiring",
  teams: "mf-product-last-teams",
};

/** Last path is per person. A shared key restores another account's page after a demo switch. */
export function productLastPathStorageKey(product: ProductId, userId: string): string {
  return `${PRODUCT_LAST_PATH_KEY[product]}:${userId}`;
}

/**
 * Organisation members with no live job and no job-seeker profile do not belong
 * in the candidate shell — that shell labels them as a candidate.
 * Returns the employer destination, or null when the candidate shell is correct.
 */
export function redirectEmployerAwayFromCandidateShell(input: {
  hasLiveEmployment: boolean;
  candidateId?: string | null;
  hasEmployerContext: boolean;
  canManageTeams: boolean;
  canAccessHiring: boolean;
}): string | null {
  if (!input.hasEmployerContext || input.hasLiveEmployment || input.candidateId) return null;
  if (input.canManageTeams) return TEAMS_MANAGE_HOME;
  if (input.canAccessHiring) return PRODUCT_HOME.hiring;
  return "/employer/dashboard";
}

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
  return /^\/employer\/(hiring|dashboard|jobs|candidates|talent-pool|interviews|messages|simulator)(\/|$)/.test(pathname);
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
  return /^\/employer\/(teams|roster|employees|timesheets|time|payroll|search|workspaces|sales)(\/|$)/.test(pathname);
}

/** Settings and Privacy stay reachable from both candidate products. */
export function isSharedCandidateAccountPath(pathname: string): boolean {
  return (
    pathname === "/candidate/settings" ||
    pathname.startsWith("/candidate/settings/") ||
    pathname === "/candidate/privacy" ||
    pathname.startsWith("/candidate/privacy/")
  );
}

/** Personal Job Search (candidate) — independent of employer products. */
export function isJobSearchPath(pathname: string, search = ""): boolean {
  if (pathname.startsWith("/candidate/employee")) return false;
  if (isSharedCandidateAccountPath(pathname)) return false;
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
  if (/^\/employer\/(analytics|team|billing|details|settings|account|verification)(\/|$)/.test(pathname)) return null;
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

/** Candidate shell homes. Hiring is Job Search; Teams is the personal workplace, not employer payroll. */
export function candidateProductDestination(product: ProductId, saved: string | null | undefined): string {
  const fallback = product === "hiring" ? JOB_SEARCH_HOME : TEAMS_MY_WORK_HOME;
  if (!saved || !saved.startsWith("/") || saved.startsWith("//")) return fallback;
  const pathOnly = saved.split("?")[0] ?? saved;
  const search = saved.includes("?") ? `?${saved.split("?")[1]}` : "";
  if (product === "hiring" && isJobSearchPath(pathOnly, search)) return saved;
  if (product === "teams" && isTeamsMyWorkPath(pathOnly, search)) return saved;
  return fallback;
}

export function parseProductIntent(raw: string | null | undefined): ProductId | "both" | null {
  if (raw === "hiring" || raw === "teams" || raw === "both") return raw;
  return null;
}
