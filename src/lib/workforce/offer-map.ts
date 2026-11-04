import type { Contract, ContractSignature, Offer, OnboardingTask, PayrollProfile } from "@/lib/domain/workforce";

function toCamelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

function rowToCamel<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[toCamelKey(k)] = v;
  return out as T;
}

/** Flat offer fields stored inside offers.terms jsonb (SQL has no flat term columns). */
export type OfferTermsPayload = {
  roleTitle: string;
  workplaceLabel: string;
  workplaceIds?: string[];
  employmentTypes: Offer["employmentTypes"];
  startDate: string;
  hoursPerWeek: number;
  payArrangement?: Offer["payArrangement"];
  payRateCents?: number;
  salaryCentsWeekly?: number;
};

export function offerTermsFromOffer(offer: Offer): OfferTermsPayload {
  return {
    roleTitle: offer.roleTitle,
    workplaceLabel: offer.workplaceLabel,
    workplaceIds: offer.workplaceIds,
    employmentTypes: offer.employmentTypes,
    startDate: offer.startDate,
    hoursPerWeek: offer.hoursPerWeek,
    payArrangement: offer.payArrangement,
    payRateCents: offer.payRateCents,
    salaryCentsWeekly: offer.salaryCentsWeekly,
  };
}

export function mapOfferRow(row: Record<string, unknown>): Offer {
  const camel = rowToCamel<Offer & { terms?: OfferTermsPayload | Record<string, unknown> }>(row);
  const terms = (camel.terms ?? {}) as OfferTermsPayload;
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    applicationId: String(camel.applicationId),
    jobId: String(camel.jobId),
    requestId: camel.requestId,
    revision: Number(camel.revision ?? 1),
    status: camel.status,
    roleTitle: String(terms.roleTitle ?? ""),
    workplaceLabel: String(terms.workplaceLabel ?? ""),
    workplaceIds: Array.isArray(terms.workplaceIds) ? terms.workplaceIds.map(String) : undefined,
    employmentTypes: Array.isArray(terms.employmentTypes) ? terms.employmentTypes : [],
    startDate: String(terms.startDate ?? ""),
    hoursPerWeek: Number(terms.hoursPerWeek ?? 0),
    payArrangement: terms.payArrangement,
    payRateCents: terms.payRateCents,
    salaryCentsWeekly: terms.salaryCentsWeekly,
    expiresAt: String(camel.expiresAt),
    issuedBy: String(camel.issuedBy ?? ""),
    respondedAt: camel.respondedAt,
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
    updatedAt: String(camel.updatedAt ?? new Date(0).toISOString()),
  };
}

export function offerToRow(offer: Offer): Record<string, unknown> {
  return {
    id: offer.id,
    org_id: offer.orgId,
    application_id: offer.applicationId,
    job_id: offer.jobId,
    request_id: offer.requestId ?? null,
    revision: offer.revision,
    status: offer.status,
    terms: offerTermsFromOffer(offer),
    expires_at: offer.expiresAt,
    issued_by: offer.issuedBy || null,
    responded_at: offer.respondedAt ?? null,
    created_at: offer.createdAt,
    updated_at: offer.updatedAt,
  };
}

export function mapContractRow(row: Record<string, unknown>): Contract {
  const camel = rowToCamel<Contract>(row);
  const signatures = Array.isArray(camel.signatures)
    ? (camel.signatures as ContractSignature[]).map((s) => ({
        ...s,
        // Synthetic flag must stay explicit — never invent live signing.
        synthetic: Boolean(s.synthetic),
      }))
    : [];
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    offerId: String(camel.offerId),
    offerRevision: Number(camel.offerRevision),
    employeeId: camel.employeeId,
    templateId: String(camel.templateId ?? ""),
    templateVersion: Number(camel.templateVersion ?? 1),
    templateStatus: camel.templateStatus ?? "drafted",
    legalEntity: String(camel.legalEntity ?? ""),
    content: String(camel.content ?? ""),
    contentHash: String(camel.contentHash ?? ""),
    status: camel.status,
    signatures,
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
    updatedAt: String(camel.updatedAt ?? new Date(0).toISOString()),
  };
}

export function contractToRow(c: Contract): Record<string, unknown> {
  return {
    id: c.id,
    org_id: c.orgId,
    offer_id: c.offerId,
    offer_revision: c.offerRevision,
    employee_id: c.employeeId ?? null,
    template_id: c.templateId,
    template_version: c.templateVersion,
    template_status: c.templateStatus,
    legal_entity: c.legalEntity,
    content: c.content,
    content_hash: c.contentHash,
    status: c.status,
    signatures: c.signatures,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  };
}

export function mapOnboardingTaskRow(row: Record<string, unknown>): OnboardingTask {
  const camel = rowToCamel<OnboardingTask>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    employeeId: String(camel.employeeId),
    kind: camel.kind,
    label: String(camel.label ?? ""),
    status: camel.status,
    provenance: String(camel.provenance ?? ""),
    updatedAt: String(camel.updatedAt ?? new Date(0).toISOString()),
  };
}

export function onboardingTaskToRow(t: OnboardingTask): Record<string, unknown> {
  return {
    id: t.id,
    org_id: t.orgId,
    employee_id: t.employeeId,
    kind: t.kind,
    label: t.label,
    status: t.status,
    provenance: t.provenance,
    updated_at: t.updatedAt,
  };
}

export function mapPayrollProfileRow(row: Record<string, unknown>): PayrollProfile {
  const camel = rowToCamel<PayrollProfile>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    employeeId: String(camel.employeeId),
    taxDeclarationStatus: camel.taxDeclarationStatus ?? "missing",
    bankStatus: camel.bankStatus ?? "missing",
    superStatus: camel.superStatus ?? "missing",
    classification: camel.classification,
    payScheduleId: camel.payScheduleId,
    bankMasked: camel.bankMasked,
    incomeType: camel.incomeType,
    employmentBasis: camel.employmentBasis,
    ordinaryEarningsRate: camel.ordinaryEarningsRate,
    residencyStatus: camel.residencyStatus,
    taxScaleType: camel.taxScaleType,
    superFundLabel: camel.superFundLabel,
    bankStatementText: camel.bankStatementText,
    bankAccountName: camel.bankAccountName,
    updatedAt: String(camel.updatedAt ?? new Date(0).toISOString()),
    version: Number(camel.version ?? 1),
  };
}

export function payrollProfileToRow(p: PayrollProfile): Record<string, unknown> {
  return {
    id: p.id,
    org_id: p.orgId,
    employee_id: p.employeeId,
    tax_declaration_status: p.taxDeclarationStatus,
    bank_status: p.bankStatus,
    super_status: p.superStatus,
    classification: p.classification ?? null,
    pay_schedule_id: p.payScheduleId ?? null,
    bank_masked: p.bankMasked ?? null,
    version: p.version,
    updated_at: p.updatedAt,
  };
}
