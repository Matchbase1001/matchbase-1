import "server-only";
import type { Candidate, SearchStatus, Weekday } from "@/lib/domain/types";
import { expandSkillTerms } from "@/lib/domain/skill-match";
import { summariseAvailability } from "@/lib/domain/time";
import { freshness } from "@/lib/domain/freshness";
import { isWithinPast } from "@/lib/utils";
import { commit, db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";

/**
 * Marketplace previews. Only candidates who opted in (and haven't paused or
 * hidden this organisation) are visible, and previews never include name,
 * contact details or exact location.
 */
export interface CandidatePreview {
  id: string;
  alias: string;
  headline: string;
  city: string;
  country: string;
  searchStatus: SearchStatus;
  yearsExperience: number;
  skills: string[];
  qualifications: string[];
  recentTitles: string[];
  availabilitySummary: string;
  availableDays: Weekday[];
  weeklyHours?: { min: number; max: number };
  profileUpdatedAt: string;
  availabilityFreshness: ReturnType<typeof freshness>;
  /** Set from server-side entitlements only; promotion applies within equal canonical scores. */
  promoted?: boolean;
}

export function isDiscoverableBy(c: Candidate, orgId: string): boolean {
  return c.marketplace.discoverable && !c.marketplace.paused && !c.applicantOnly && !c.marketplace.hiddenOrgIds.includes(orgId);
}

/** Logs a full preview (at most once an hour per viewer); candidates see these on their privacy page. */
export function recordProfileView(orgId: string, userId: string, candidateId: string) {
  const state = db();
  const recent = state.dataAccessLogs.some(
    (l) => l.orgId === orgId && l.actorId === userId && l.candidateId === candidateId && l.purpose === "marketplace_profile_view" && isWithinPast(l.at, 3_600_000),
  );
  if (recent) return;
  state.dataAccessLogs.unshift({ id: newId("dal"), orgId, actorId: userId, candidateId, purpose: "marketplace_profile_view", at: new Date().toISOString() });
  commit();
}

export function aliasFor(candidateId: string): string {
  return `Candidate ${candidateId
    .replace(/^cand_/, "")
    .slice(-5)
    .toUpperCase()}`;
}

export function toPreview(c: Candidate): CandidatePreview {
  return {
    id: c.id,
    alias: aliasFor(c.id),
    headline: c.headline,
    city: c.location.city,
    country: c.location.country,
    searchStatus: c.searchStatus,
    yearsExperience: c.yearsExperience,
    skills: c.skills,
    qualifications: c.qualifications.map((q) => q.name),
    recentTitles: c.experience.slice(0, 2).map((e) => e.title),
    availabilitySummary: summariseAvailability(c.availability),
    availableDays: (Object.keys(c.availability.days) as Weekday[]).filter((d) => c.availability.days[d].status === "available"),
    weeklyHours: c.preferences.weeklyHours,
    profileUpdatedAt: c.profileUpdatedAt,
    availabilityFreshness: freshness(c.availabilityUpdatedAt, "availability"),
  };
}

export interface MarketplaceFilters {
  q?: string;
  city?: string;
  day?: Weekday;
  minYears?: number;
  pool?: string;
}

export function searchMarketplace(orgId: string, f: MarketplaceFilters) {
  const state = db();
  const pool = f.pool ? state.talentPools.find((p) => p.id === f.pool && p.orgId === orgId) : undefined;
  const inPool = pool ? new Set(pool.candidateIds) : null;
  const q = f.q?.toLowerCase().trim();
  const all = state.candidates.filter((c) => isDiscoverableBy(c, orgId));
  const cities = [...new Set(all.map((c) => c.location.city))].sort();
  const results = all.filter((c) => {
    if (inPool && !inPool.has(c.id)) return false;
    if (f.city && c.location.city !== f.city) return false;
    if (f.day && c.availability.days[f.day].status !== "available") return false;
    if (f.minYears && c.yearsExperience < f.minYears) return false;
    if (q) {
      const hay = [c.headline, ...c.skills, ...expandSkillTerms(c.skills), ...c.experience.map((e) => e.title), ...c.qualifications.map((x) => x.name)].join(" ").toLowerCase();
      if (!q.split(/\s+/).every((t) => hay.includes(t))) return false;
    }
    return true;
  });
  results.sort((a, b) => b.profileUpdatedAt.localeCompare(a.profileUpdatedAt));
  return { total: results.length, discoverable: all.length, cities, pool, previews: results.slice(0, 60).map(toPreview) };
}
