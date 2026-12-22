import "server-only";
import type { Candidate, EssentialOutcome, Job, SearchStatus, Weekday } from "@/lib/domain/types";
import { expandSkillTerms } from "@/lib/domain/skill-match";
import { summariseAvailability } from "@/lib/domain/time";
import { freshness } from "@/lib/domain/freshness";
import { profileToFacts } from "@/lib/forms/questions";
import { evaluateApplication } from "@/lib/matching/evaluate";
import { hoursFit, type HoursFit } from "@/lib/matching/hours-fit";
import { compareVacancyRank } from "@/lib/matching/rank";
import { isWithinPast } from "@/lib/utils";
import { dataMode, getHiringRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { hasActivePlus } from "@/server/services/entitlements";
import { evaluateOptions } from "@/server/services/matching";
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
  /** Absolute rank among vacancy-ranked results (1-based). Absent when browsing without a vacancy. */
  rank?: number;
  /** Vacancy match summary — preference alignment, not a hiring probability. */
  match?: MarketplaceMatchSummary;
}

export interface MarketplaceMatchSummary {
  essential: EssentialOutcome;
  preferenceScore: number | null;
  preferenceCoverage: number;
  hoursFit: HoursFit;
  summary: string;
  missingCount: number;
}

export function isDiscoverableBy(c: Candidate, orgId: string): boolean {
  return c.marketplace.discoverable && !c.marketplace.paused && !c.applicantOnly && !c.marketplace.hiddenOrgIds.includes(orgId);
}

/** Logs a full preview (at most once an hour per viewer); candidates see these on their privacy page. */
export async function recordProfileView(orgId: string, userId: string, candidateId: string) {
  if (dataMode() === "supabase") {
    const { serviceClient } = await import("@/server/supabase/clients");
    const sb = serviceClient();
    const since = new Date(Date.now() - 3_600_000).toISOString();
    const { data } = await sb
      .from("data_access_logs")
      .select("id")
      .eq("org_id", orgId)
      .eq("actor_id", userId)
      .eq("candidate_id", candidateId)
      .eq("purpose", "marketplace_profile_view")
      .gte("at", since)
      .limit(1);
    if (data?.length) return;
    await sb.from("data_access_logs").insert({ org_id: orgId, actor_id: userId, candidate_id: candidateId, purpose: "marketplace_profile_view" });
    return;
  }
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

export const MARKETPLACE_PAGE_SIZE = 24;

export interface MarketplaceFilters {
  q?: string;
  city?: string;
  day?: Weekday;
  minYears?: number;
  pool?: string;
  /** Vacancy used for role-specific ranking. Required for ranked recommendations. */
  jobId?: string;
  essential?: EssentialOutcome;
  page?: number;
  pageSize?: number;
}

export interface MarketplaceSearchResult {
  total: number;
  discoverable: number;
  cities: string[];
  pool?: { id: string; name: string };
  job?: Pick<Job, "id" | "title" | "status" | "weeklyHours">;
  ranked: boolean;
  page: number;
  pages: number;
  pageSize: number;
  previews: CandidatePreview[];
}

async function filterCandidates(orgId: string, f: MarketplaceFilters) {
  const repo = getHiringRepo();
  const pool = f.pool ? await repo.getTalentPool(orgId, f.pool) : null;
  const inPool = pool ? new Set(pool.candidateIds) : null;
  const q = f.q?.toLowerCase().trim();
  const all = await repo.listDiscoverableCandidates({ viewerOrgId: orgId });
  const cities = [...new Set(all.map((c) => c.location.city))].sort();
  const filtered = all.filter((c) => {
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
  return { pool, all, cities, filtered };
}

/** Rank discoverable candidates against a vacancy's essentials, preferences, and hours. */
export function rankMarketplaceForJob(orgId: string, job: Job, candidates: Candidate[]) {
  const opts = evaluateOptions(job);
  const plusLookup = dataMode() === "demo" ? db() : null;
  return candidates.map((c) => {
    const match = evaluateApplication(
      {
        applicationId: `marketplace:${c.id}`,
        jobId: job.id,
        requirementsVersion: job.requirementsVersion,
        requirements: job.requirements,
        facts: profileToFacts(c),
      },
      opts,
    );
    const fit = hoursFit({
      jobHours: job.weeklyHours,
      preferredHours: c.preferences.weeklyHours,
      availability: c.availability,
    });
    const promoted = plusLookup && c.userId ? hasActivePlus(plusLookup, c.userId) : false;
    return { candidate: c, match, hoursFit: fit, promoted };
  });
}

export async function searchMarketplace(orgId: string, f: MarketplaceFilters): Promise<MarketplaceSearchResult> {
  const { pool, all, cities, filtered } = await filterCandidates(orgId, f);
  const pageSize = Math.min(60, Math.max(1, f.pageSize ?? MARKETPLACE_PAGE_SIZE));
  const jobRow = f.jobId ? await getHiringRepo().getJob(orgId, f.jobId) : null;
  const job = jobRow?.status === "open" ? jobRow : undefined;

  if (job) {
    const rankedRows = rankMarketplaceForJob(orgId, job, filtered)
      .filter((row) => !f.essential || row.match.essential === f.essential)
      .sort((a, b) =>
        compareVacancyRank(
          {
            essential: a.match.essential,
            preferenceScore: a.match.preferenceScore,
            promoted: a.promoted,
            hoursFit: a.hoursFit.status,
            profileUpdatedAt: a.candidate.profileUpdatedAt,
          },
          {
            essential: b.match.essential,
            preferenceScore: b.match.preferenceScore,
            promoted: b.promoted,
            hoursFit: b.hoursFit.status,
            profileUpdatedAt: b.candidate.profileUpdatedAt,
          },
        ),
      );

    const total = rankedRows.length;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(Math.max(1, f.page ?? 1), pages);
    const start = (page - 1) * pageSize;
    const previews = rankedRows.slice(start, start + pageSize).map((row, i) => {
      const preview = toPreview(row.candidate);
      preview.promoted = row.promoted || undefined;
      preview.rank = start + i + 1;
      preview.match = {
        essential: row.match.essential,
        preferenceScore: row.match.preferenceScore,
        preferenceCoverage: row.match.preferenceCoverage,
        hoursFit: row.hoursFit,
        summary: row.match.summary,
        missingCount: row.match.missing.length,
      };
      return preview;
    });

    return {
      total,
      discoverable: all.length,
      cities,
      pool: pool ? { id: pool.id, name: pool.name } : undefined,
      job: { id: job.id, title: job.title, status: job.status, weeklyHours: job.weeklyHours },
      ranked: true,
      page,
      pages,
      pageSize,
      previews,
    };
  }

  // Directory browse without vacancy ranking — paginated, not a hard illustrative cap.
  const sorted = [...filtered].sort((a, b) => b.profileUpdatedAt.localeCompare(a.profileUpdatedAt));
  const total = sorted.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, f.page ?? 1), pages);
  const start = (page - 1) * pageSize;
  return {
    total,
    discoverable: all.length,
    cities,
    pool: pool ? { id: pool.id, name: pool.name } : undefined,
    ranked: false,
    page,
    pages,
    pageSize,
    previews: sorted.slice(start, start + pageSize).map(toPreview),
  };
}
