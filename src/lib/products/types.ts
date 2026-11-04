/**
 * Matchbase product surface. Distinct from (1) Teams responsibility
 * (My work vs Manage team) and (2) personal Job Search.
 */
export type ProductId = "hiring" | "teams";

/** Responsibility inside Matchbase Teams — not a third product. */
export type TeamsResponsibility = "my_work" | "manage";

export type ProductEntitlements = {
  hiring: boolean;
  teams: boolean;
};

export const PRODUCT_LABELS: Record<ProductId, string> = {
  hiring: "Matchbase Hiring",
  teams: "Matchbase Teams",
};

export const PRODUCT_SHORT_LABELS: Record<ProductId, string> = {
  hiring: "Hiring",
  teams: "Teams",
};

export const PRODUCT_TAGLINES: Record<ProductId, string> = {
  hiring: "Find and hire people",
  teams: "Schedule, manage and pay your team",
};

/** Cookie / localStorage key for last valid employer product. */
export const PRODUCT_PREF_KEY = "mf-product";

/** Cookie / localStorage key for Teams responsibility when both apply. */
export const TEAMS_RESPONSIBILITY_PREF_KEY = "mf-teams-responsibility";
