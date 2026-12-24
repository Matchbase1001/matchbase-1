"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { sanitizeAvailability } from "@/lib/domain/time";
import type { Candidate, ConsentType, CoverPresetId, QualificationDocument, Weekday } from "@/lib/domain/types";
import { addRoleSkillsToProfile, mergeExperience } from "@/lib/profile/experience";
import { isCoverPreset } from "@/lib/profile/covers";
import { AUSTRALIAN_REGIONS } from "@/lib/jobs/details";
import { requireCandidate } from "@/server/auth/session";
import { isBetaMode } from "@/server/beta/mode";
import { dataMode } from "@/server/db/mode";
import { getHiringRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { persistCandidate, recordCandidateConsent, requestLiveAccountDeletion, syncSavedName, candidateHasPendingDeletion } from "@/server/profile/save-candidate";
import { audit, notify } from "@/server/services/audit";
import { recordAuditEvent } from "@/server/services/notifications";
import { qualificationDocId, readStoredFile, removeStoredFile, storeDocument, storeProfilePhoto, storeQualificationEvidence, UploadError } from "@/server/services/storage";
import { answerClarification, declineClarification, moveStage } from "@/server/services/clarifications";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

function refresh() {
  revalidatePath("/candidate", "layout");
  revalidatePath("/login");
  revalidatePath("/employers/login");
}


// ---------------------------------------------------------------------------
// Clarifications
// ---------------------------------------------------------------------------

export async function answerMyClarification(clarificationId: string, value: string | number | boolean): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    await answerClarification({ clarificationId: String(clarificationId), candidateId: candidate.id, value });
    refresh();
    return undefined;
  });
}

export async function declineMyClarification(clarificationId: string): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    await declineClarification({ clarificationId: String(clarificationId), candidateId: candidate.id });
    refresh();
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

const isoDate = z.iso.date();
const optionalDate = isoDate.optional().or(z.literal("").transform(() => undefined));
const shortList = (max: number, len = 60) => z.array(z.string().trim().min(1).max(len)).max(max);

const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your name").max(120),
  preferredName: z.string().trim().min(1).max(60),
  phone: z.string().trim().max(40).optional(),
  headline: z.string().trim().max(160),
  summary: z.string().trim().max(2000),
  postcode: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Enter a 4-digit Australian postcode"),
  locationPreset: z
    .number()
    .int()
    .min(0)
    .max(AUSTRALIAN_REGIONS.length - 1),
  searchStatus: z.enum(["actively_looking", "open_to_opportunities", "not_looking", "temporarily_unavailable"]),
  skills: shortList(40),
  workRightsText: z.string().trim().max(200).default(""),
  qualifications: z.array(z.object({ name: z.string().trim().min(2).max(80), issuer: z.string().trim().max(80).optional(), expiresAt: optionalDate })).max(20),
  experience: z
    .array(
      z.object({
        id: z.string().max(40).optional(),
        title: z.string().trim().min(2).max(100),
        employer: z.string().trim().min(1).max(100),
        industry: z.string().trim().min(2).max(60),
        startDate: isoDate,
        endDate: optionalDate,
        responsibilities: z.string().trim().max(1000),
      }),
    )
    .max(20),
});
export type ProfileInput = z.input<typeof profileSchema>;

export async function updateProfile(input: ProfileInput): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = profileSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check your profile.");
    const v = parsed.data;
    for (const e of v.experience) if (e.endDate && e.endDate < e.startDate) throw new UserFacingError(`“${e.title}”: the end date is before the start date.`);
    const preset = AUSTRALIAN_REGIONS[v.locationPreset];
    candidate.fullName = v.fullName;
    candidate.preferredName = v.preferredName;
    if (candidate.userId) await syncSavedName(candidate.userId, v.fullName);
    candidate.phone = v.phone || undefined;
    candidate.headline = v.headline;
    candidate.summary = v.summary;
    candidate.location = { lat: preset.lat, lng: preset.lng, label: `${preset.city} ${v.postcode}`, city: preset.city, country: "Australia" };
    candidate.searchStatus = v.searchStatus;
    candidate.skills = Array.from(new Set(v.skills));
    candidate.workRightsText = v.workRightsText || undefined;
    // Keep provenance for entries that didn't change; anything edited becomes self-reported.
    const day = (d?: string) => d?.slice(0, 10) || undefined;
    candidate.qualifications = v.qualifications.map((q) => {
      const next = { name: q.name, issuer: q.issuer || undefined, expiresAt: day(q.expiresAt) };
      const prior = candidate.qualifications.find((p) => p.name === next.name && day(p.expiresAt) === next.expiresAt && (p.issuer || undefined) === next.issuer);
      return { ...next, expiresAt: prior?.expiresAt ?? next.expiresAt, source: prior?.source ?? "self_reported" };
    });
    candidate.experience = v.experience.map((e) => {
      const prior = candidate.experience.find((p) => p.id === e.id);
      const next = { ...e, endDate: day(e.endDate) };
      const unchanged =
        prior &&
        prior.title === next.title &&
        prior.employer === next.employer &&
        prior.industry === next.industry &&
        day(prior.startDate) === next.startDate &&
        day(prior.endDate) === next.endDate &&
        prior.responsibilities === next.responsibilities;
      return { ...next, startDate: unchanged ? prior.startDate : next.startDate, id: prior?.id ?? newId("exp"), source: unchanged ? prior.source : "self_reported" };
    });
    candidate.profileUpdatedAt = new Date().toISOString();
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

const profileFieldSchema = z.discriminatedUnion("field", [
  z.object({ field: z.literal("fullName"), value: z.string().trim().min(2, "Enter your name").max(120) }),
  z.object({ field: z.literal("headline"), value: z.string().trim().max(160) }),
  z.object({ field: z.literal("summary"), value: z.string().trim().max(2000) }),
]);

/** Updates one public profile field from My Dashboard. */
export async function updateProfileField(field: "fullName" | "headline" | "summary", value: string): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = profileFieldSchema.safeParse({ field, value });
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check that field.");
    candidate[parsed.data.field] = parsed.data.value;
    if (parsed.data.field === "fullName" && candidate.userId) await syncSavedName(candidate.userId, parsed.data.value);
    candidate.profileUpdatedAt = new Date().toISOString();
    await persistCandidate(candidate);
    refresh();
    revalidatePath("/employer/candidates", "layout");
    return undefined;
  });
}

const tagList = z.array(z.string().trim().min(1).max(60)).max(40);
const experienceListSchema = z
  .array(
    z.object({
      id: z.string().max(40).optional(),
      title: z.string().trim().min(2, "Enter a job title").max(100),
      employer: z.string().trim().min(1, "Enter an employer").max(100),
      industry: z.string().trim().min(2, "Enter an industry").max(60),
      startDate: isoDate,
      endDate: optionalDate,
      responsibilities: z.string().trim().max(1000).default(""),
      achievements: z.string().trim().max(500).default(""),
      skills: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
    }),
  )
  .max(20);
const educationListSchema = z
  .array(
    z.object({
      id: z.string().max(40).optional(),
      school: z.string().trim().min(2, "Enter a school").max(120),
      credential: z.string().trim().min(2, "Enter a qualification").max(120),
      startDate: optionalDate,
      endDate: optionalDate,
      details: z.string().trim().max(500).default(""),
    }),
  )
  .max(20);

function uniqueTags(values: string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function touchProfile(candidate: Candidate) {
  candidate.profileUpdatedAt = new Date().toISOString();
  await persistCandidate(candidate);
  refresh();
  revalidatePath("/employer/candidates", "layout");
}

export async function updateProfileSkills(skills: string[]): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = tagList.safeParse(skills);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check your skills.");
    candidate.skills = uniqueTags(parsed.data);
    await touchProfile(candidate);
    return undefined;
  });
}

const languagesSchema = z
  .array(z.object({ name: z.string().trim().min(2, "Name the language.").max(40), level: z.enum(["basic", "conversational", "fluent", "native"]) }))
  .max(10, "Up to 10 languages.");

/** Languages spoken and how well. Used only by jobs that ask for a language. */
export async function updateProfileLanguages(languages: unknown): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = languagesSchema.safeParse(languages);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check your languages.");
    const seen = new Set<string>();
    candidate.languages = parsed.data.filter((l) => {
      const k = l.name.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    await touchProfile(candidate);
    return undefined;
  });
}

export async function updateProfileInterests(interests: string[]): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = tagList.safeParse(interests);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check your interests.");
    candidate.interests = uniqueTags(parsed.data);
    await touchProfile(candidate);
    return undefined;
  });
}

export async function updateProfileExperience(experience: unknown): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = experienceListSchema.safeParse(experience);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check your experience.");
    for (const e of parsed.data) if (e.endDate && e.endDate < e.startDate) throw new UserFacingError(`“${e.title}”: the end date is before the start date.`);
    candidate.experience = mergeExperience(candidate.experience, parsed.data, newId);
    candidate.skills = addRoleSkillsToProfile(candidate.skills, candidate.experience);
    await touchProfile(candidate);
    return undefined;
  });
}

export async function updateProfileEducation(education: unknown): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = educationListSchema.safeParse(education);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check your education.");
    for (const e of parsed.data) if (e.startDate && e.endDate && e.endDate < e.startDate) throw new UserFacingError(`“${e.credential}”: the end date is before the start date.`);
    candidate.education = parsed.data.map((e) => ({
      id: candidate.education?.find((p) => p.id === e.id)?.id ?? newId("edu"),
      school: e.school,
      credential: e.credential,
      startDate: e.startDate,
      endDate: e.endDate,
      details: e.details,
    }));
    await touchProfile(candidate);
    return undefined;
  });
}

const contactSchema = z.object({
  phone: z.string().trim().max(40).optional(),
  postcode: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Enter a 4-digit Australian postcode"),
  locationPreset: z
    .number()
    .int()
    .min(0)
    .max(AUSTRALIAN_REGIONS.length - 1),
});

/** Phone and location from My Dashboard contact details. */
export async function updateProfileContact(input: z.input<typeof contactSchema>): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = contactSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check your contact details.");
    const preset = AUSTRALIAN_REGIONS[parsed.data.locationPreset];
    candidate.phone = parsed.data.phone || undefined;
    candidate.location = { lat: preset.lat, lng: preset.lng, label: `${preset.city} ${parsed.data.postcode}`, city: preset.city, country: "Australia" };
    await touchProfile(candidate);
    return undefined;
  });
}

const qualificationDocumentSchema = z.object({
  storageKey: z.string().regex(/^[\w-]+\/qual_[\w]+\.(pdf|jpg|png|webp)$/),
  fileName: z.string().trim().min(1).max(120),
  mimeType: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp"]),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(4 * 1024 * 1024),
  uploadedAt: z.string().min(10).max(40),
});

const qualificationsSchema = z
  .array(
    z.object({
      name: z.string().trim().min(2, "Enter a name").max(80),
      issuer: z.string().trim().max(80).optional(),
      achievedAt: optionalDate,
      expiresAt: optionalDate,
      number: z.string().trim().max(40).optional(),
      credentialKind: z.enum(["degree", "vet", "certificate", "licence", "industry"]).optional(),
      document: qualificationDocumentSchema.optional(),
    }),
  )
  .max(20);

export async function uploadQualificationDocument(form: FormData): Promise<ActionResult<QualificationDocument>> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new UserFacingError("Choose a PDF or a screenshot to upload.");
    let stored;
    try {
      stored = await storeQualificationEvidence(file, candidate.id);
    } catch (err) {
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }
    return { ...stored, uploadedAt: new Date().toISOString() };
  });
}

export async function updateProfileQualifications(qualifications: unknown): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = qualificationsSchema.safeParse(qualifications);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check your qualifications.");
    const day = (d?: string) => d?.slice(0, 10) || undefined;
    const priorQualifications = candidate.qualifications;
    const previousDocs = priorQualifications.flatMap((q) => (q.document ? [q.document.storageKey] : []));
    const keptKeys = new Set<string>();
    candidate.qualifications = await Promise.all(parsed.data.map(async (q) => {
      const prior = priorQualifications.find((p) => p.name.toLowerCase() === q.name.toLowerCase());
      const stored = q.document && q.document.storageKey.startsWith(`${candidate.id}/`) && qualificationDocId(q.document.storageKey) ? await readStoredFile(q.document.storageKey) : null;
      const document = stored ? q.document : undefined;
      if (document) keptKeys.add(document.storageKey);
      const previousDocuments = [...(prior?.previousDocuments ?? [])];
      if (prior?.document && document && prior.document.storageKey !== document.storageKey) previousDocuments.push(prior.document);
      for (const old of previousDocuments) keptKeys.add(old.storageKey);
      const source = document ? "evidence_uploaded" : prior?.source && prior.source !== "evidence_uploaded" ? prior.source : "self_reported";
      return {
        name: q.name,
        issuer: q.issuer || undefined,
        number: q.number || undefined,
        achievedAt: day(q.achievedAt),
        expiresAt: day(q.expiresAt),
        document,
        previousDocuments: previousDocuments.length ? previousDocuments : undefined,
        credentialKind: q.credentialKind ?? prior?.credentialKind,
        source,
      };
    }));
    for (const key of previousDocs) {
      if (!keptKeys.has(key)) await removeStoredFile(key);
    }
    await touchProfile(candidate);
    return undefined;
  });
}

/** Stores a PDF or DOCX on the profile. Replaces any resume already saved. */
export async function uploadProfileResume(form: FormData): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const file = form.get("resume");
    if (!(file instanceof File) || file.size === 0) throw new UserFacingError("Choose a PDF or DOCX resume to upload.");
    let stored;
    try {
      stored = await storeDocument(file, { orgId: candidate.id });
    } catch (err) {
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }
    const previous = candidate.resume?.storageKey;
    candidate.resume = { id: newId("doc"), kind: "resume", ...stored, uploadedAt: new Date().toISOString() };
    candidate.profileUpdatedAt = new Date().toISOString();
    if (previous?.startsWith(`${candidate.id}/`)) await removeStoredFile(previous);
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

export async function removeProfileResume(): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const previous = candidate.resume?.storageKey;
    candidate.resume = undefined;
    candidate.profileUpdatedAt = new Date().toISOString();
    if (previous?.startsWith(`${candidate.id}/`)) await removeStoredFile(previous);
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

/** Stores a profile photo, converting formats we don't keep (such as HEIC) to JPEG. Replaces any photo already saved. */
export async function uploadProfilePhoto(form: FormData): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const file = form.get("photo");
    if (!(file instanceof File) || file.size === 0) throw new UserFacingError("Choose a photo to upload.");
    let stored;
    try {
      stored = await storeProfilePhoto(file, { ownerId: candidate.id });
    } catch (err) {
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }
    const previous = candidate.photo?.storageKey;
    candidate.photo = { ...stored, uploadedAt: new Date().toISOString() };
    candidate.profileUpdatedAt = new Date().toISOString();
    if (previous?.startsWith(`${candidate.id}/`)) await removeStoredFile(previous);
    await persistCandidate(candidate);
    refresh();
    revalidatePath("/employer/candidates", "layout");
    return undefined;
  });
}

export async function setProfileCover(id: CoverPresetId): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    if (!isCoverPreset(id)) throw new UserFacingError("Choose one of the banners.");
    const previous = candidate.cover?.kind === "upload" ? candidate.cover.storageKey : undefined;
    candidate.cover = { kind: "preset", id };
    candidate.profileUpdatedAt = new Date().toISOString();
    if (previous?.startsWith(`${candidate.id}/`)) await removeStoredFile(previous);
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

export async function uploadProfileCover(form: FormData): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const file = form.get("cover");
    if (!(file instanceof File) || file.size === 0) throw new UserFacingError("Choose an image to upload.");
    let stored;
    try {
      stored = await storeProfilePhoto(file, { ownerId: candidate.id });
    } catch (err) {
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }
    const previous = candidate.cover?.kind === "upload" ? candidate.cover.storageKey : undefined;
    candidate.cover = { kind: "upload", ...stored, uploadedAt: new Date().toISOString() };
    candidate.profileUpdatedAt = new Date().toISOString();
    if (previous?.startsWith(`${candidate.id}/`) && previous !== stored.storageKey) await removeStoredFile(previous);
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

export async function removeProfileCover(): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const previous = candidate.cover?.kind === "upload" ? candidate.cover.storageKey : undefined;
    candidate.cover = undefined;
    candidate.profileUpdatedAt = new Date().toISOString();
    if (previous?.startsWith(`${candidate.id}/`)) await removeStoredFile(previous);
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

export async function removeProfilePhoto(): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const previous = candidate.photo?.storageKey;
    candidate.photo = undefined;
    candidate.profileUpdatedAt = new Date().toISOString();
    if (previous?.startsWith(`${candidate.id}/`)) await removeStoredFile(previous);
    await persistCandidate(candidate);
    refresh();
    revalidatePath("/employer/candidates", "layout");
    return undefined;
  });
}

/** Active applications that can receive an availability update. */
function activeApplications(candidateId: string) {
  return db().applications.filter((a) => a.candidateId === candidateId && a.stage !== "closed" && a.stage !== "hired");
}

export async function updateAvailability(input: unknown, shareWithApplicationIds: string[]): Promise<ActionResult<{ updatedApplications: number }>> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    const prior = candidate.availability;
    const next = sanitizeAvailability(input);
    if (!next) throw new UserFacingError("Please check your availability times.");
    // Earlier answers about specific shifts stay valid only for days that didn't change.
    const unchanged = (d: Weekday) => JSON.stringify(prior.days[d]) === JSON.stringify(next.days[d]);
    next.confirmations = (prior.confirmations ?? []).filter((c) => unchanged(c.day));
    next.exceptions = prior.exceptions ?? [];
    next.timezone = prior.timezone || next.timezone;
    candidate.availability = next;
    const now = new Date().toISOString();
    candidate.availabilityUpdatedAt = now;
    // Hiring availability stays on the candidate profile. Workplace schedules are saved separately.
    if (dataMode() === "supabase") {
      await persistCandidate(candidate);
      refresh();
      return { updatedApplications: 0 };
    }

    const ids = new Set(Array.isArray(shareWithApplicationIds) ? shareWithApplicationIds.map(String).slice(0, 50) : []);
    const apps = activeApplications(candidate.id).filter((a) => ids.has(a.id));
    for (const app of apps) {
      const existing = app.facts.availability?.value.kind === "availability" ? app.facts.availability.value.value : undefined;
      const merged = structuredClone(next);
      // Keep confirmations the employer already received for days that are unchanged on this application.
      merged.confirmations = (existing?.confirmations ?? []).filter((c) => existing && JSON.stringify(existing.days[c.day]) === JSON.stringify(next.days[c.day]));
      app.facts = { ...app.facts, availability: { value: { kind: "availability", value: merged }, source: "self_reported", updatedAt: now, evidence: "Updated by the candidate" } };
      app.updatedAt = now;
      audit({ orgId: app.orgId, actorId: user.id, action: "application.availability_updated", targetType: "application", targetId: app.id });
    }
    commit(Array.from(new Set(apps.map((a) => a.jobId))));
    refresh();
    return { updatedApplications: apps.length };
  });
}

const preferencesSchema = z.object({
  desiredTitles: shortList(10, 80),
  industries: shortList(10),
  employmentTypes: z.array(z.enum(["full_time", "part_time", "casual", "contract", "temporary", "internship", "other"])).max(7),
  arrangements: z.array(z.enum(["onsite", "hybrid", "remote"])).max(3),
  salary: z.object({ amount: z.number().min(0).max(10_000_000), currency: z.string().length(3), period: z.enum(["hour", "week", "month", "year"]) }).optional(),
  weeklyHours: z.object({ min: z.number().min(0).max(80), max: z.number().min(0).max(80) }).optional(),
  preferredLocations: shortList(10, 80),
  maxCommuteKm: z.number().min(0).max(500).optional(),
  startDate: optionalDate,
  willingToRelocate: z.boolean(),
});
export type PreferencesInput = z.input<typeof preferencesSchema>;

export async function updatePreferences(input: PreferencesInput): Promise<ActionResult> {
  return run(async () => {
    if (await isBetaMode()) throw new UserFacingError("Preferences are coming soon.");
    const { candidate } = await requireCandidate();
    const parsed = preferencesSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check your preferences.");
    const v = parsed.data;
    if (v.weeklyHours && v.weeklyHours.min > v.weeklyHours.max) throw new UserFacingError("Minimum hours must not exceed maximum hours.");
    const salaryChanged = JSON.stringify(v.salary) !== JSON.stringify(candidate.preferences.salary);
    candidate.preferences = { ...v, salary: v.salary ? { ...v.salary, currency: v.salary.currency.toUpperCase() } : undefined };
    const now = new Date().toISOString();
    if (salaryChanged) candidate.salaryUpdatedAt = now;
    candidate.profileUpdatedAt = now;
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Privacy & consent
// ---------------------------------------------------------------------------

export async function setMarketplaceSettings(input: { discoverable: boolean; paused: boolean }): Promise<ActionResult> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    const discoverable = input.discoverable === true;
    const paused = input.paused === true;
    if (discoverable !== candidate.marketplace.discoverable) {
      const context = discoverable ? "Opted in from privacy settings" : "Opted out from privacy settings";
      candidate.consents.push({
        id: newId("con"),
        type: "marketplace_discovery",
        granted: discoverable,
        at: new Date().toISOString(),
        context,
      });
      if (dataMode() === "supabase") {
        await recordCandidateConsent(candidate.id, "marketplace_discovery", discoverable, context);
        try {
          await recordAuditEvent({ actorId: user.id, action: discoverable ? "candidate.marketplace_opt_in" : "candidate.marketplace_opt_out", targetType: "candidate", targetId: candidate.id });
        } catch (err) {
          console.error("[candidate] marketplace audit", err instanceof Error ? err.message : err);
        }
      } else {
        audit({ actorId: user.id, action: discoverable ? "candidate.marketplace_opt_in" : "candidate.marketplace_opt_out", targetType: "candidate", targetId: candidate.id });
      }
    }
    candidate.marketplace = { ...candidate.marketplace, discoverable, paused };
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

export async function setOrganisationHidden(orgId: string, hidden: boolean): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    if (dataMode() !== "supabase" && !db().organisations.some((o) => o.id === orgId)) throw new UserFacingError("That employer could not be found.");
    const set = new Set(candidate.marketplace.hiddenOrgIds);
    if (hidden) set.add(orgId);
    else set.delete(orgId);
    candidate.marketplace.hiddenOrgIds = Array.from(set);
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

const CANDIDATE_CONSENTS: ConsentType[] = ["marketing_email", "clarification_messages"];

export async function setConsent(type: ConsentType, granted: boolean): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    if (!CANDIDATE_CONSENTS.includes(type)) throw new UserFacingError("This consent can't be changed here.");
    candidate.consents.push({ id: newId("con"), type, granted: granted === true, at: new Date().toISOString(), context: "Changed in privacy settings" });
    if (type === "clarification_messages") candidate.notificationPrefs.clarificationRequests = granted === true;
    if (dataMode() === "supabase") await recordCandidateConsent(candidate.id, type, granted === true, "Changed in privacy settings");
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

const notificationSchema = z.object({
  inApp: z.boolean(),
  email: z.boolean(),
  clarificationRequests: z.boolean(),
  invitations: z.boolean(),
  jobRecommendations: z.boolean(),
  maxClarificationsPerWeek: z.number().int().min(0).max(10),
});

export async function updateNotificationPrefs(input: z.input<typeof notificationSchema>): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    const parsed = notificationSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError("Please check your notification settings.");
    const changedClar = parsed.data.clarificationRequests !== candidate.notificationPrefs.clarificationRequests;
    candidate.notificationPrefs = parsed.data;
    if (changedClar)
      candidate.consents.push({
        id: newId("con"),
        type: "clarification_messages",
        granted: parsed.data.clarificationRequests,
        at: new Date().toISOString(),
        context: "Changed in notification settings",
      });
    if (dataMode() === "supabase" && changedClar) {
      await recordCandidateConsent(candidate.id, "clarification_messages", parsed.data.clarificationRequests, "Changed in notification settings");
    }
    await persistCandidate(candidate);
    refresh();
    return undefined;
  });
}

export async function requestAccountDeletion(): Promise<ActionResult> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    if (dataMode() === "supabase") {
      if (await candidateHasPendingDeletion(user.id)) throw new UserFacingError("You already have a pending deletion request.");
      await requestLiveAccountDeletion(user.id, candidate.id);
      candidate.marketplace = { ...candidate.marketplace, discoverable: false, paused: true };
      await recordCandidateConsent(candidate.id, "marketplace_discovery", false, "Account deletion requested");
      await persistCandidate(candidate);
      refresh();
      return undefined;
    }
    const state = db();
    if (state.deletionRequests.some((r) => r.userId === user.id && r.status === "pending")) throw new UserFacingError("You already have a pending deletion request.");
    state.deletionRequests.push({ id: newId("del"), userId: user.id, candidateId: candidate.id, requestedAt: new Date().toISOString(), status: "pending" });
    // Stop discovery immediately while the request is processed.
    candidate.marketplace = { ...candidate.marketplace, discoverable: false, paused: true };
    candidate.consents.push({ id: newId("con"), type: "marketplace_discovery", granted: false, at: new Date().toISOString(), context: "Account deletion requested" });
    audit({ actorId: user.id, action: "candidate.deletion_requested", targetType: "candidate", targetId: candidate.id });
    commit();
    refresh();
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Applications & invitations
// ---------------------------------------------------------------------------

export async function withdrawApplication(applicationId: string): Promise<ActionResult> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    if (dataMode() === "supabase") {
      const repo = getHiringRepo();
      const app = await repo.getApplicationById(applicationId);
      if (!app || app.candidateId !== candidate.id) throw new UserFacingError("This application could not be found.");
      if (app.stage === "closed" || app.stage === "hired") throw new UserFacingError("This application is already closed.");
      moveStage(app, "closed", user.id, "Withdrawn by the candidate");
      await repo.upsertApplication(app);
      refresh();
      return undefined;
    }
    const state = db();
    const app = state.applications.find((a) => a.id === applicationId && a.candidateId === candidate.id);
    if (!app) throw new UserFacingError("This application could not be found.");
    if (app.stage === "closed" || app.stage === "hired") throw new UserFacingError("This application is already closed.");
    moveStage(app, "closed", user.id, "Withdrawn by the candidate");
    for (const c of state.clarifications) if (c.applicationId === app.id && c.status === "pending") c.status = "cancelled";
    const job = state.jobs.find((j) => j.id === app.jobId);
    const recipients = new Set<string>(
      app.assignedRecruiterId ? [app.assignedRecruiterId] : state.members.filter((m) => m.orgId === app.orgId && (m.role === "owner" || m.role === "recruiter")).map((m) => m.userId),
    );
    for (const userId of recipients)
      notify({
        userId,
        kind: "status_change",
        section: "hiring",
        title: `${candidate.fullName} withdrew their application`,
        body: job?.title ?? "",
        href: `/employer/candidates/${app.id}`,
      });
    audit({ orgId: app.orgId, actorId: user.id, action: "application.withdrawn", targetType: "application", targetId: app.id });
    commit([app.jobId]);
    refresh();
    return undefined;
  });
}

export async function respondToInvitation(invitationId: string, response: "declined" | "info_requested", message?: string): Promise<ActionResult> {
  return run(async () => {
    const { candidate } = await requireCandidate();
    if (dataMode() === "supabase") {
      const repo = getHiringRepo();
      const inv = await repo.getInvitation(invitationId);
      if (!inv || inv.candidateId !== candidate.id) throw new UserFacingError("This invitation could not be found.");
      if (inv.status !== "pending" && inv.status !== "info_requested") throw new UserFacingError("You've already responded to this invitation.");
      if (response !== "declined" && response !== "info_requested") throw new UserFacingError("Unknown response.");
      const note = (message ?? "").trim().slice(0, 1000);
      if (response === "info_requested" && note.length < 5) throw new UserFacingError("Tell the employer what you'd like to know.");
      inv.status = response;
      inv.respondedAt = new Date().toISOString();
      inv.candidateMessage = note || undefined;
      await repo.upsertInvitation(inv);
      refresh();
      return undefined;
    }
    const state = db();
    const inv = state.candidateInvitations.find((i) => i.id === invitationId && i.candidateId === candidate.id);
    if (!inv) throw new UserFacingError("This invitation could not be found.");
    if (inv.status !== "pending" && inv.status !== "info_requested") throw new UserFacingError("You've already responded to this invitation.");
    if (response !== "declined" && response !== "info_requested") throw new UserFacingError("Unknown response.");
    const note = (message ?? "").trim().slice(0, 1000);
    if (response === "info_requested" && note.length < 5) throw new UserFacingError("Tell the employer what you'd like to know.");
    inv.status = response;
    inv.respondedAt = new Date().toISOString();
    inv.candidateMessage = note || undefined;
    const job = state.jobs.find((j) => j.id === inv.jobId);
    notify({
      userId: inv.sentBy,
      kind: "invitation",
      title: response === "declined" ? `${candidate.preferredName} declined your invitation` : `${candidate.preferredName} asked a question about ${job?.title ?? "your role"}`,
      body: note || (job?.title ?? ""),
      href: "/employer/talent-pool?tab=invitations",
    });
    commit();
    refresh();
    return undefined;
  });
}
