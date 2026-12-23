import type {
  Application,
  ApplicationDocument,
  Candidate,
  CandidateInvitation,
  ClarificationRequest,
  Interview,
  InterviewFeedback,
  Job,
  RecruiterNote,
  SkillOffer,
  StageChange,
  TalentPool,
} from "@/lib/domain/types";
import { emptyAvailability } from "@/lib/domain/time";
import { coerceCoverPreset } from "@/lib/profile/covers";

function mapCover(value: unknown): Candidate["cover"] {
  if (!value || typeof value !== "object") return undefined;
  const cover = value as { kind?: string; id?: string; storageKey?: string; mimeType?: string; uploadedAt?: string };
  if (cover.kind === "preset" && cover.id) {
    const id = coerceCoverPreset(cover.id);
    if (id) return { kind: "preset", id };
  }
  if (cover.kind === "upload" && cover.storageKey && cover.uploadedAt) {
    const mimeType = cover.mimeType === "image/png" || cover.mimeType === "image/webp" ? cover.mimeType : "image/jpeg";
    return { kind: "upload", storageKey: cover.storageKey, mimeType, uploadedAt: cover.uploadedAt };
  }
  return undefined;
}

function mapIdentityVerification(value: unknown): Candidate["identityVerification"] {
  if (!value || typeof value !== "object") return undefined;
  const record = value as NonNullable<Candidate["identityVerification"]>;
  if (record.status !== "draft" && record.status !== "unavailable" && record.status !== "processing" && record.status !== "verified" && record.status !== "unsuccessful") {
    return undefined;
  }
  return {
    status: record.status,
    country: record.country,
    documentKind: record.documentKind,
    providerId: record.providerId,
    providerRef: record.providerRef,
    consentAt: record.consentAt,
    verifiedAt: record.verifiedAt,
    note: record.note,
    paidAt: record.paidAt,
    stripeCheckoutSessionId: record.stripeCheckoutSessionId,
    stripePaymentIntentId: record.stripePaymentIntentId,
    updatedAt: record.updatedAt || new Date(0).toISOString(),
  };
}

function mapSkillOffers(value: unknown): SkillOffer[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is SkillOffer => Boolean(item && typeof item === "object" && "id" in item && "name" in item));
}

function toCamelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

export function rowToCamel<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[toCamelKey(k)] = v;
  return out as T;
}

function toSnakeKey(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

export function pickSnake(obj: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const camel of keys) {
    if (obj[camel] === undefined) continue;
    out[toSnakeKey(camel)] = obj[camel];
  }
  return out;
}

const DEFAULT_LOCATION = { lat: -33.8688, lng: 151.2093, label: "Not set", city: "", country: "" };

/** Map jobs row → domain Job. Supports singular employment_type and employment_types[]. */
export function mapJobRow(row: Record<string, unknown>): Job {
  const camel = rowToCamel<Job & { employmentType?: string; workplaceIds?: string[] }>(row);
  const types =
    Array.isArray(camel.employmentTypes) && camel.employmentTypes.length
      ? camel.employmentTypes
      : camel.employmentType
        ? [camel.employmentType as Job["employmentTypes"][number]]
        : [];
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    slug: String(camel.slug ?? ""),
    title: String(camel.title ?? ""),
    department: String(camel.department ?? ""),
    industry: String(camel.industry ?? ""),
    employmentTypes: types,
    positions: Number(camel.positions ?? 1),
    description: String(camel.description ?? ""),
    responsibilities: Array.isArray(camel.responsibilities) ? camel.responsibilities.map(String) : [],
    location: (camel.location as Job["location"]) ?? DEFAULT_LOCATION,
    arrangement: camel.arrangement ?? "onsite",
    salary: camel.salary ?? undefined,
    weeklyHours: camel.weeklyHours ?? undefined,
    contractDuration: camel.contractDuration,
    startDate: camel.startDate ?? undefined,
    deadline: camel.deadline ?? undefined,
    hiringManagerId: camel.hiringManagerId,
    reference: camel.reference,
    status: camel.status ?? "draft",
    requirements: Array.isArray(camel.requirements) ? camel.requirements : [],
    requirementsVersion: Number(camel.requirementsVersion ?? 1),
    questions: Array.isArray(camel.questions) ? camel.questions : [],
    marketplaceVisible: Boolean(camel.marketplaceVisible),
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
    updatedAt: String(camel.updatedAt ?? new Date(0).toISOString()),
    publishedAt: camel.publishedAt,
    ...(Array.isArray(camel.workplaceIds) && camel.workplaceIds.length
      ? { workplaceIds: camel.workplaceIds.map(String) }
      : {}),
  } as Job & { workplaceIds?: string[] };
}

export function jobToRow(job: Job & { workplaceIds?: string[] }): Record<string, unknown> {
  const primary = job.employmentTypes[0] ?? "casual";
  return {
    id: job.id,
    org_id: job.orgId,
    slug: job.slug,
    title: job.title,
    department: job.department,
    industry: job.industry,
    employment_type: primary,
    employment_types: job.employmentTypes,
    positions: job.positions,
    description: job.description,
    responsibilities: job.responsibilities,
    location: job.location,
    arrangement: job.arrangement,
    salary: job.salary ?? null,
    weekly_hours: job.weeklyHours ?? null,
    contract_duration: job.contractDuration ?? null,
    start_date: job.startDate ?? null,
    deadline: job.deadline ?? null,
    hiring_manager_id: job.hiringManagerId ?? null,
    reference: job.reference ?? null,
    status: job.status,
    requirements: job.requirements,
    requirements_version: job.requirementsVersion,
    questions: job.questions,
    marketplace_visible: job.marketplaceVisible,
    workplace_ids: job.workplaceIds ?? [],
    created_at: job.createdAt,
    updated_at: job.updatedAt,
    published_at: job.publishedAt ?? null,
  };
}

export function mapCandidateRow(row: Record<string, unknown>): Candidate {
  const camel = rowToCamel<Record<string, unknown>>(row);
  const discoverable = Boolean(camel.marketplaceDiscoverable ?? false);
  const paused = Boolean(camel.marketplacePaused ?? false);
  const hidden = Array.isArray(camel.hiddenOrgIds) ? camel.hiddenOrgIds.map(String) : [];
  return {
    id: String(camel.id),
    userId: camel.userId ? String(camel.userId) : undefined,
    fullName: String(camel.fullName ?? ""),
    preferredName: String(camel.preferredName ?? ""),
    email: String(camel.email ?? ""),
    phone: camel.phone ? String(camel.phone) : undefined,
    location: (camel.location as Candidate["location"]) ?? DEFAULT_LOCATION,
    headline: String(camel.headline ?? ""),
    summary: String(camel.summary ?? ""),
    searchStatus: (camel.searchStatus as Candidate["searchStatus"]) ?? "open_to_opportunities",
    experience: Array.isArray(camel.experience) ? (camel.experience as Candidate["experience"]) : [],
    skills: Array.isArray(camel.skills) ? camel.skills.map(String) : [],
    education: Array.isArray(camel.education) ? (camel.education as Candidate["education"]) : [],
    interests: Array.isArray(camel.interests) ? camel.interests.map(String) : [],
    qualifications: Array.isArray(camel.qualifications) ? (camel.qualifications as Candidate["qualifications"]) : [],
    yearsExperience: Number(camel.yearsExperience ?? 0),
    availability: (camel.availability as Candidate["availability"]) ?? emptyAvailability("Australia/Sydney"),
    preferences: (camel.preferences as Candidate["preferences"]) ?? {
      desiredTitles: [],
      industries: [],
      employmentTypes: [],
      arrangements: [],
      preferredLocations: [],
      willingToRelocate: false,
    },
    workRights: camel.workRights === null || camel.workRights === undefined ? undefined : Boolean(camel.workRights),
    workRightsText: camel.workRightsText ? String(camel.workRightsText) : undefined,
    marketplace: { discoverable, paused, hiddenOrgIds: hidden },
    consents: [],
    notificationPrefs: (camel.notificationPrefs as Candidate["notificationPrefs"]) ?? {
      inApp: true,
      email: false,
      clarificationRequests: true,
      invitations: false,
      jobRecommendations: true,
      maxClarificationsPerWeek: 3,
    },
    applicantOnly: Boolean(camel.applicantOnly),
    isDemo: Boolean(camel.isDemo),
    identityVerification: mapIdentityVerification(camel.identityVerification),
    cover: mapCover(camel.cover),
    skillOffers: mapSkillOffers(camel.skillOffers),
    profileUpdatedAt: String(camel.profileUpdatedAt ?? new Date(0).toISOString()),
    availabilityUpdatedAt: String(camel.availabilityUpdatedAt ?? new Date(0).toISOString()),
    salaryUpdatedAt: String(camel.salaryUpdatedAt ?? new Date(0).toISOString()),
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
  };
}

export function candidateToRow(c: Candidate): Record<string, unknown> {
  return {
    id: c.id,
    user_id: c.userId ?? null,
    full_name: c.fullName,
    preferred_name: c.preferredName,
    email: c.email,
    phone: c.phone ?? null,
    location: c.location,
    headline: c.headline,
    summary: c.summary,
    search_status: c.searchStatus,
    experience: c.experience,
    skills: c.skills,
    education: c.education ?? [],
    interests: c.interests ?? [],
    qualifications: c.qualifications,
    years_experience: c.yearsExperience,
    availability: c.availability,
    preferences: c.preferences,
    work_rights: c.workRights ?? null,
    work_rights_text: c.workRightsText ?? null,
    marketplace_discoverable: c.marketplace.discoverable,
    marketplace_paused: c.marketplace.paused,
    hidden_org_ids: c.marketplace.hiddenOrgIds,
    notification_prefs: c.notificationPrefs,
    applicant_only: c.applicantOnly,
    is_demo: c.isDemo,
    ...(c.identityVerification ? { identity_verification: c.identityVerification } : {}),
    cover: c.cover ?? null,
    skill_offers: c.skillOffers ?? [],
    profile_updated_at: c.profileUpdatedAt,
    availability_updated_at: c.availabilityUpdatedAt,
    salary_updated_at: c.salaryUpdatedAt,
    created_at: c.createdAt,
  };
}

export type ApplicationExtras = {
  stageHistory?: StageChange[];
  notes?: RecruiterNote[];
  documents?: ApplicationDocument[];
};

export function mapApplicationRow(row: Record<string, unknown>, extras: ApplicationExtras = {}): Application {
  const camel = rowToCamel<Application>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    jobId: String(camel.jobId),
    candidateId: String(camel.candidateId),
    source: camel.source,
    stage: camel.stage,
    stageHistory: extras.stageHistory ?? [],
    facts: (camel.facts as Application["facts"]) ?? {},
    answers: (camel.answers as Application["answers"]) ?? {},
    documents: extras.documents ?? [],
    notes: extras.notes ?? [],
    assignedRecruiterId: camel.assignedRecruiterId,
    override: camel.override,
    markedForReview: Boolean(camel.markedForReview),
    appliedAt: String(camel.appliedAt ?? new Date(0).toISOString()),
    updatedAt: String(camel.updatedAt ?? new Date(0).toISOString()),
    firstReviewedAt: camel.firstReviewedAt,
    importJobId: camel.importJobId,
  };
}

export function applicationCoreToRow(app: Application): Record<string, unknown> {
  return {
    id: app.id,
    org_id: app.orgId,
    job_id: app.jobId,
    candidate_id: app.candidateId,
    source: app.source,
    stage: app.stage,
    facts: app.facts,
    answers: app.answers,
    assigned_recruiter_id: app.assignedRecruiterId ?? null,
    override: app.override ?? null,
    marked_for_review: app.markedForReview,
    import_job_id: app.importJobId ?? null,
    applied_at: app.appliedAt,
    updated_at: app.updatedAt,
    first_reviewed_at: app.firstReviewedAt ?? null,
  };
}

export function mapClarificationRow(row: Record<string, unknown>): ClarificationRequest {
  const camel = rowToCamel<ClarificationRequest & { createdByAutopilot?: boolean }>(row);
  const createdBy = camel.createdByAutopilot ? "autopilot" : (camel.createdBy as ClarificationRequest["createdBy"]);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    jobId: String(camel.jobId),
    applicationId: String(camel.applicationId),
    candidateId: String(camel.candidateId),
    requirementId: String(camel.requirementId),
    attribute: camel.attribute,
    question: String(camel.question ?? ""),
    reason: String(camel.reason ?? ""),
    answerType: camel.answerType,
    options: camel.options,
    slot: camel.slot,
    status: camel.status,
    createdBy: createdBy ?? "autopilot",
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
    dueAt: String(camel.dueAt ?? new Date(0).toISOString()),
    remindersSent: Number(camel.remindersSent ?? 0),
    lastReminderAt: camel.lastReminderAt,
    response: camel.response,
    outcomeChange: camel.outcomeChange,
  };
}

export function clarificationToRow(c: ClarificationRequest): Record<string, unknown> {
  const autopilot = c.createdBy === "autopilot";
  return {
    id: c.id,
    org_id: c.orgId,
    job_id: c.jobId,
    application_id: c.applicationId,
    candidate_id: c.candidateId,
    requirement_id: c.requirementId,
    attribute: c.attribute,
    question: c.question,
    reason: c.reason,
    answer_type: c.answerType,
    options: c.options ?? null,
    slot: c.slot ?? null,
    status: c.status,
    created_by: autopilot ? null : c.createdBy,
    created_by_autopilot: autopilot,
    due_at: c.dueAt,
    reminders_sent: c.remindersSent,
    last_reminder_at: c.lastReminderAt ?? null,
    response: c.response ?? null,
    outcome_change: c.outcomeChange ?? null,
    created_at: c.createdAt,
  };
}

export function mapInterviewRow(row: Record<string, unknown>, feedback: InterviewFeedback[] = []): Interview {
  const camel = rowToCamel<Interview>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    jobId: String(camel.jobId),
    applicationId: String(camel.applicationId),
    candidateId: String(camel.candidateId),
    scheduledAt: String(camel.scheduledAt),
    durationMinutes: Number(camel.durationMinutes),
    timezone: String(camel.timezone ?? ""),
    format: camel.format,
    locationOrLink: String(camel.locationOrLink ?? ""),
    interviewerIds: Array.isArray(camel.interviewerIds) ? camel.interviewerIds.map(String) : [],
    status: camel.status,
    feedback,
    calendarSync: camel.calendarSync ?? "not_connected",
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
    updatedAt: String(camel.updatedAt ?? new Date(0).toISOString()),
  };
}

export function interviewToRow(i: Interview): Record<string, unknown> {
  return {
    id: i.id,
    org_id: i.orgId,
    job_id: i.jobId,
    application_id: i.applicationId,
    candidate_id: i.candidateId,
    scheduled_at: i.scheduledAt,
    duration_minutes: i.durationMinutes,
    timezone: i.timezone,
    format: i.format,
    location_or_link: i.locationOrLink,
    interviewer_ids: i.interviewerIds,
    status: i.status,
    calendar_sync: i.calendarSync,
    created_at: i.createdAt,
    updated_at: i.updatedAt,
  };
}

export function mapTalentPoolRow(row: Record<string, unknown>, candidateIds: string[] = []): TalentPool {
  const camel = rowToCamel<TalentPool>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    name: String(camel.name ?? ""),
    description: String(camel.description ?? ""),
    candidateIds,
    createdBy: String(camel.createdBy ?? ""),
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
  };
}

export function mapInvitationRow(row: Record<string, unknown>): CandidateInvitation {
  const camel = rowToCamel<CandidateInvitation>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    jobId: String(camel.jobId),
    candidateId: String(camel.candidateId),
    message: String(camel.message ?? ""),
    status: camel.status,
    sentBy: String(camel.sentBy ?? ""),
    sentAt: String(camel.sentAt ?? new Date(0).toISOString()),
    respondedAt: camel.respondedAt,
    candidateMessage: camel.candidateMessage,
  };
}

export function invitationToRow(i: CandidateInvitation): Record<string, unknown> {
  return {
    id: i.id,
    org_id: i.orgId,
    job_id: i.jobId,
    candidate_id: i.candidateId,
    message: i.message,
    status: i.status,
    sent_by: i.sentBy,
    sent_at: i.sentAt,
    responded_at: i.respondedAt ?? null,
    candidate_message: i.candidateMessage ?? null,
  };
}
