import "server-only";

import { revalidatePath } from "next/cache";
import type { EmploymentType, QualificationFact, WeeklyAvailability } from "@/lib/domain/types";
import type { Employee, Offer } from "@/lib/domain/workforce";
import { resolveOfferPayArrangement } from "@/lib/workforce/offer-handoff";
import { employerTeamHref } from "@/lib/workforce/workplace-hrefs";
import { matchOpenTeamMember } from "@/server/demo/employee-dedupe";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { ONBOARDING_TASK_DEFS } from "@/server/services/workforce";
import { emitOrgMemberNotifications, recordAuditEvent } from "@/server/services/notifications";
import { newId } from "@/server/util/ids";

export interface PlaceInPeopleCandidate {
  id: string;
  userId?: string;
  email: string;
  fullName: string;
  skills?: string[];
  qualifications?: QualificationFact[];
  /** From the candidate profile; carried into the team record on hire. */
  phone?: string;
  location?: { city?: string };
  availability?: WeeklyAvailability;
}

export interface PlaceInPeopleInput {
  orgId: string;
  actorId: string;
  applicationId: string;
  candidate: PlaceInPeopleCandidate;
  roleTitle: string;
  employmentTypes: EmploymentType[];
  startDate: string;
  workplaceIds: string[];
  /** Accepted offer, when the person is joining on agreed terms. */
  offer?: Offer | null;
  /** Skip the employer notification. Callers that already notify pass false. */
  notify?: boolean;
  /** Availability given on this application. Preferred over the profile's. */
  applicationAvailability?: WeeklyAvailability;
}

/** What the person already told us when applying, so they don't enter it again in Teams. */
function carriedOver(input: PlaceInPeopleInput): Pick<Employee, "mobile" | "address" | "availability"> {
  const source = input.applicationAvailability ?? input.candidate.availability;
  const availability = source && Object.values(source.days ?? {}).some((d) => d && d.status !== "unknown") ? { ...structuredClone(source), confirmations: [], exceptions: [] } : undefined;
  return {
    mobile: input.candidate.phone?.trim() || undefined,
    address: input.candidate.location?.city?.trim() || undefined,
    availability,
  };
}

/**
 * One open People card when an applicant is hired or accepts an offer.
 * An existing open card is reused. A new card is Onboarding, not roster-active.
 * sourceOfferId is set only when pay and workplaces are already known, so a later
 * Start onboarding can still finish a record that is missing those terms.
 */
export async function placeApplicantInPeople(input: PlaceInPeopleInput): Promise<{ employeeId: string; created: boolean }> {
  // Callers have already checked who may do this (the employer hiring, or the applicant accepting their own offer).
  // An applicant isn't in the team yet, so their own database access can't add them: the server writes it.
  const repo = dataMode() === "demo" ? getWorkforceRepo() : (await import("@/server/db/supabase-workforce-repo")).createSupabaseWorkforceRepo({ useServiceRole: true });
  const employees = await repo.listEmployees(input.orgId);
  const existing = matchOpenTeamMember(employees, input.orgId, {
    candidateId: input.candidate.id,
    userId: input.candidate.userId,
    email: input.candidate.email,
  });
  const at = new Date().toISOString();

  if (existing) {
    const next = alignExisting(existing, input, at);
    if (next) await repo.upsertEmployee(next);
    revalidatePeople();
    return { employeeId: existing.id, created: false };
  }

  const terms = termsFromOffer(input.offer);
  const employee: Employee = {
    id: newId("emp"),
    orgId: input.orgId,
    userId: input.candidate.userId,
    candidateId: input.candidate.id,
    sourceApplicationId: input.applicationId,
    sourceOfferId: terms?.sourceOfferId,
    sourceOfferRevision: terms?.sourceOfferRevision,
    fullName: input.candidate.fullName || "New employee",
    email: input.candidate.email || "",
    workplaceIds: terms?.workplaceIds ?? input.workplaceIds,
    roleTitle: terms?.roleTitle ?? input.roleTitle,
    skills: input.candidate.skills ?? [],
    qualifications: input.candidate.qualifications ?? [],
    employmentTypes: terms?.employmentTypes ?? input.employmentTypes,
    startDate: terms?.startDate ?? input.startDate,
    ...carriedOver(input),
    maxWeeklyHours: terms?.maxWeeklyHours,
    payArrangement: terms?.payArrangement,
    hourlyRateCents: terms?.hourlyRateCents,
    salaryCentsWeekly: terms?.salaryCentsWeekly,
    status: "onboarding",
    leave: [],
    version: 1,
    createdAt: at,
    updatedAt: at,
  };

  await repo.upsertEmployee(employee);
  for (const [kind, label] of ONBOARDING_TASK_DEFS) {
    await repo.upsertOnboardingTask({
      id: newId("tsk"),
      orgId: input.orgId,
      employeeId: employee.id,
      kind,
      label,
      status: "not_started",
      provenance: terms?.sourceOfferId
        ? `created when they joined from offer ${terms.sourceOfferId}`
        : `created when hired from application ${input.applicationId}`,
      updatedAt: at,
    });
  }
  await repo.upsertPayrollProfile({
    id: newId("ppr"),
    orgId: input.orgId,
    employeeId: employee.id,
    taxDeclarationStatus: "missing",
    bankStatus: "missing",
    superStatus: "missing",
    updatedAt: at,
    version: 1,
  });

  await recordAuditEvent({
    orgId: input.orgId,
    actorId: input.actorId,
    action: "employee.added_to_people",
    targetType: "employee",
    targetId: employee.id,
    detail: terms?.sourceOfferId
      ? `${input.candidate.fullName} joined · offer ${terms.sourceOfferId}`
      : `${input.candidate.fullName} hired · application ${input.applicationId}`,
    idempotencyKey: `audit:employee.added_to_people:${input.orgId}:${input.candidate.id}:${employee.id}`,
  });

  if (input.notify !== false) {
    await emitOrgMemberNotifications({
      orgId: input.orgId,
      exceptUserId: input.actorId,
      entry: {
        kind: "employment",
        section: "workplace",
        title: `${employee.fullName} is in People`,
        body: `${employee.roleTitle} · new starter (onboarding). Roster activation stays a separate step.`,
        href: employerTeamHref({ employeeId: employee.id }),
        actionRequired: false,
        idempotencyKey: `people.added:${input.orgId}:${input.candidate.id}`,
      },
    });
  }

  revalidatePeople();
  return { employeeId: employee.id, created: true };
}

function revalidatePeople() {
  revalidatePath("/employer/employees");
  revalidatePath("/employer/teams");
}

interface OfferTerms {
  roleTitle: string;
  employmentTypes: EmploymentType[];
  startDate: string;
  workplaceIds: string[];
  maxWeeklyHours?: number;
  payArrangement?: Employee["payArrangement"];
  hourlyRateCents?: number;
  salaryCentsWeekly?: number;
  sourceOfferId: string;
  sourceOfferRevision: number;
}

/** Copy agreed terms only when pay is supported and a workplace is known. */
function termsFromOffer(offer: Offer | null | undefined): OfferTerms | null {
  if (!offer || offer.status !== "accepted") return null;
  if (!offer.workplaceIds?.length) return null;
  const pay = resolveOfferPayArrangement(offer);
  if (!pay.ok) return null;
  return {
    roleTitle: offer.roleTitle,
    employmentTypes: offer.employmentTypes,
    startDate: offer.startDate,
    workplaceIds: offer.workplaceIds,
    maxWeeklyHours: offer.hoursPerWeek > 0 ? offer.hoursPerWeek : undefined,
    payArrangement: pay.payArrangement,
    hourlyRateCents: pay.payRateCents,
    salaryCentsWeekly: pay.salaryCentsWeekly,
    sourceOfferId: offer.id,
    sourceOfferRevision: offer.revision,
  };
}

/**
 * Attach this application to an existing card. Onboarding cards created for this
 * application pick up accepted-offer terms. Active people keep their current role and pay.
 */
function alignExisting(existing: Employee, input: PlaceInPeopleInput, at: string): Employee | null {
  const next: Employee = { ...existing };
  let dirty = false;
  if (!next.candidateId) {
    next.candidateId = input.candidate.id;
    dirty = true;
  }
  const carried = carriedOver(input);
  if (!next.mobile && carried.mobile) {
    next.mobile = carried.mobile;
    dirty = true;
  }
  if (!next.address && carried.address) {
    next.address = carried.address;
    dirty = true;
  }
  if (!next.availability && carried.availability) {
    next.availability = carried.availability;
    dirty = true;
  }
  if (!next.userId && input.candidate.userId) {
    next.userId = input.candidate.userId;
    dirty = true;
  }
  if (!next.sourceApplicationId) {
    next.sourceApplicationId = input.applicationId;
    dirty = true;
  }

  const terms = termsFromOffer(input.offer);
  const canTakeOffer =
    !!terms &&
    !next.sourceOfferId &&
    !next.sourceInvitationId &&
    (next.status === "onboarding" || next.status === "pending") &&
    next.sourceApplicationId === input.applicationId;
  if (canTakeOffer && terms) {
    next.roleTitle = terms.roleTitle;
    next.employmentTypes = terms.employmentTypes;
    next.startDate = terms.startDate;
    next.workplaceIds = terms.workplaceIds;
    next.maxWeeklyHours = terms.maxWeeklyHours;
    next.payArrangement = terms.payArrangement;
    next.hourlyRateCents = terms.hourlyRateCents;
    next.salaryCentsWeekly = terms.salaryCentsWeekly;
    next.sourceOfferId = terms.sourceOfferId;
    next.sourceOfferRevision = terms.sourceOfferRevision;
    dirty = true;
  }

  if (!dirty) return null;
  next.updatedAt = at;
  next.version = (existing.version ?? 1) + 1;
  return next;
}
