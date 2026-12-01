import type { ConfirmedEmploymentFields, EmploymentVerificationStatus, VerifierAuthority } from "@/lib/domain/types";

export interface ExternalVerificationDecision {
  status: Extract<EmploymentVerificationStatus, "verified" | "partial" | "disputed" | "unable_to_verify">;
  confirmed?: ConfirmedEmploymentFields;
}

const AUTHORITIES = new Set<VerifierAuthority>(["owner", "hr", "manager"]);

/**
 * A link click is not a verification. The person must state their authority and
 * which facts they can confirm. Personal email domains are not rejected here.
 */
export function decideExternalVerification(input: {
  authorised: boolean;
  authority?: VerifierAuthority;
  workedThere: boolean;
  dispute: boolean;
  title: string;
  startDate: string;
  endDate?: string;
  employmentType?: string;
}): ExternalVerificationDecision {
  if (!input.authorised || !input.authority || !AUTHORITIES.has(input.authority)) {
    return { status: "unable_to_verify" };
  }
  if (input.dispute) return { status: "disputed" };
  if (!input.workedThere) return { status: "unable_to_verify" };
  const title = input.title.trim();
  const startDate = input.startDate.trim();
  const endDate = input.endDate?.trim() || undefined;
  const employmentType = input.employmentType?.trim();
  const confirmed: ConfirmedEmploymentFields = {
    workedThere: true,
    title: title || undefined,
    startDate: startDate || undefined,
    endDate,
    employmentType: employmentType && employmentType.length >= 2 ? employmentType.slice(0, 40) : undefined,
  };
  if (title.length >= 2 && startDate.length >= 8) return { status: "verified", confirmed };
  return { status: "partial", confirmed };
}

export function isSelfVerification(sessionUserId: string | undefined, candidateUserId: string | undefined) {
  return Boolean(sessionUserId && candidateUserId && sessionUserId === candidateUserId);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function employerContactError(email: string, consent: boolean) {
  if (!consent) return "Confirm you agree to Matchbase contacting this employer about this role.";
  if (!EMAIL.test(email.trim())) return "Enter the employer's email address.";
  return null;
}
