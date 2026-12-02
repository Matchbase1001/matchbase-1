import type { AuthorityPathway, BusinessVerificationApplication, EmployerRelationship, OrgRole } from "@/lib/domain/types";

export const RELATIONSHIP_LABEL: Record<EmployerRelationship, string> = {
  owner: "Business owner",
  director: "Director",
  sole_trader: "Sole trader",
  manager: "Business manager",
  hr: "HR / recruitment",
  authorised_representative: "Authorised representative",
  other: "Other",
};

const COMPANY = /company|proprietary|pty|limited|ltd|incorporated/i;
const SOLE = /sole trader|individual\/sole/i;

export function entityKind(entityType: string | undefined): "company" | "sole_trader" | "other" {
  const value = entityType?.trim() ?? "";
  if (SOLE.test(value)) return "sole_trader";
  if (COMPANY.test(value)) return "company";
  return "other";
}

/** Options follow the entity the ABR returned. A company is not offered "sole trader". */
export function relationshipOptions(entityType: string | undefined): EmployerRelationship[] {
  const kind = entityKind(entityType);
  if (kind === "sole_trader") return ["sole_trader", "authorised_representative", "other"];
  if (kind === "company") return ["owner", "director", "manager", "hr", "authorised_representative", "other"];
  return ["owner", "sole_trader", "manager", "hr", "authorised_representative", "other"];
}

/**
 * A verified organisation that already holds the ABN always wins.
 * Otherwise the pathway follows the entity and the claimed relationship.
 * None of these pathways is a pass by itself.
 */
export function authorityPathway(input: {
  entityType?: string;
  relationship: EmployerRelationship;
  existingVerifiedOrgId?: string;
}): AuthorityPathway {
  if (input.existingVerifiedOrgId) return "existing_org";
  const kind = entityKind(input.entityType);
  if (kind === "sole_trader" || input.relationship === "sole_trader") return "sole_trader";
  if ((input.relationship === "owner" || input.relationship === "director") && kind === "company") return "owner_director";
  if (input.relationship === "owner" && kind === "other") return "owner_director";
  return "staff";
}

export const ASIC_NOT_CONFIGURED =
  "ASIC company-officeholder data is not connected. Matchbase cannot compare this person with the company register, so this claim is not approved. It can be sent for manual review.";

export const ABN_IS_NOT_AUTHORITY = "An active ABN shows the business exists. It does not show that this person may represent it.";

export function authorityNote(pathway: AuthorityPathway, existingOrgName?: string): string {
  if (pathway === "existing_org") {
    return `${existingOrgName ?? "This organisation"} is already verified on Matchbase for this ABN. You can request access. Matching the ABN does not take over that organisation.`;
  }
  if (pathway === "owner_director") return `${ABN_IS_NOT_AUTHORITY} ${ASIC_NOT_CONFIGURED}`;
  if (pathway === "sole_trader") {
    return `${ABN_IS_NOT_AUTHORITY} A personal email is fine for a sole trader. Identity and the ABN association still need a reviewer before the business is verified.`;
  }
  return `${ABN_IS_NOT_AUTHORITY} A company email can support a request, but it is not proof of authority. An administrator of a verified organisation must approve access, or Matchbase reviews the evidence.`;
}

export type SubmitCheck = { ok: true; pathway: AuthorityPathway } | { ok: false; error: string };

/** A submission is queued. It is never `business_verified`. */
export const SUBMISSION_STATUS = "pending_review" as const;

/** Submission queues a review or an access request. It never returns a verified organisation. */
export function canSubmitApplication(application: BusinessVerificationApplication | undefined, existingVerifiedOrgId?: string): SubmitCheck {
  const business = application?.business;
  if (!business?.confirmed || business.lookupResult !== "active") {
    return { ok: false, error: "Confirm an active ABN from the Australian Business Register before submitting." };
  }
  const person = application?.person;
  if (!person?.legalName || !person.title || !person.workEmail || !person.phone || !person.relationship) {
    return { ok: false, error: "Add your name, position, work email, phone and relationship to the business." };
  }
  if (!relationshipOptions(business.entityType).includes(person.relationship)) {
    return { ok: false, error: "That relationship does not apply to this type of business. Choose another." };
  }
  const identity = application?.identity;
  if (!identity || identity.status === "not_started") {
    return { ok: false, error: "Start the identity check before submitting. A missing provider is recorded; it is not a pass." };
  }
  const pathway = authorityPathway({
    entityType: business.entityType,
    relationship: person.relationship,
    existingVerifiedOrgId,
  });
  if (pathway !== "existing_org" && !application?.authority?.evidenceNote?.trim()) {
    return { ok: false, error: "Describe how you are connected to this business, or what evidence a reviewer should look at." };
  }
  return { ok: true, pathway };
}

/** The person who asked to join cannot approve themselves, and only an owner or admin of that organisation can decide. */
export function canDecideAccessRequest(input: {
  actorUserId: string;
  actorRole: OrgRole | undefined;
  actorOrgId: string;
  requesterUserId: string;
  targetOrgId: string;
}): { ok: true } | { ok: false; error: string } {
  if (input.actorUserId === input.requesterUserId) return { ok: false, error: "You can't approve your own request to represent this business." };
  if (input.actorOrgId !== input.targetOrgId) return { ok: false, error: "That request belongs to another organisation." };
  if (input.actorRole !== "owner" && input.actorRole !== "admin") return { ok: false, error: "Only an owner or administrator of this organisation can decide access requests." };
  return { ok: true };
}

export const ACCESS_ROLES = ["admin", "recruiter", "hiring_manager"] as const satisfies readonly Exclude<OrgRole, "owner">[];
