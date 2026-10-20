import type { ApplicationSource, CriterionStatus, CriterionType, EmploymentType, EssentialOutcome, OrgRole, PayPeriod, PipelineStage, PipelineStageDef, SearchStatus, WorkArrangement } from "./types";

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  casual: "Casual",
  contract: "Contract",
  temporary: "Temporary",
  internship: "Internship",
  other: "Other",
};

export function formatEmploymentTypes(types: EmploymentType[] | undefined | null): string {
  if (!types?.length) return "";
  return types.map((t) => EMPLOYMENT_TYPE_LABELS[t] ?? t).join(", ");
}

export const ARRANGEMENT_LABELS: Record<WorkArrangement, string> = {
  onsite: "Onsite",
  hybrid: "Hybrid",
  remote: "Remote",
};

export const PAY_PERIOD_LABELS: Record<PayPeriod, string> = {
  hour: "per hour",
  week: "per week",
  month: "per month",
  year: "per year",
};

export const DEFAULT_PIPELINE: PipelineStageDef[] = [
  { id: "applied", label: "Applied", sensitive: false },
  { id: "screening", label: "Screening", sensitive: false },
  { id: "clarification", label: "Clarification requested", sensitive: false },
  { id: "ready_for_review", label: "Ready for review", sensitive: false },
  { id: "shortlisted", label: "Shortlisted", sensitive: false },
  { id: "interview", label: "Interview", sensitive: false },
  { id: "offer", label: "Offer", sensitive: true },
  { id: "hired", label: "Hired", sensitive: true },
  { id: "closed", label: "Closed / not progressing", sensitive: true },
];

export const STAGE_LABELS: Record<PipelineStage, string> = Object.fromEntries(DEFAULT_PIPELINE.map((s) => [s.id, s.label])) as Record<PipelineStage, string>;

/**
 * What candidates see. Internal screening detail (e.g. "shortlisted" vs
 * "ready for review") is not exposed; candidates see an honest, coarser state.
 */
export const CANDIDATE_STAGE: Record<PipelineStage, { label: string; tone: "neutral" | "primary" | "warning" | "positive" | "danger"; hint: string }> = {
  applied: { label: "Received", tone: "neutral", hint: "Your application has been received." },
  screening: { label: "Under review", tone: "primary", hint: "The employer is reviewing applications." },
  clarification: { label: "Action needed", tone: "warning", hint: "The employer has a question for you." },
  ready_for_review: { label: "Under review", tone: "primary", hint: "The employer is reviewing applications." },
  shortlisted: { label: "Under review", tone: "primary", hint: "The employer is reviewing applications." },
  interview: { label: "Interview", tone: "positive", hint: "You've been invited to interview." },
  offer: { label: "Offer", tone: "positive", hint: "The employer has made you an offer." },
  hired: { label: "Hired", tone: "positive", hint: "Congratulations on your new role." },
  closed: { label: "Not progressing", tone: "neutral", hint: "The employer isn't progressing this application." },
};

export const ESSENTIAL_LABELS: Record<EssentialOutcome, string> = {
  meets: "Meets essentials",
  does_not_meet: "Essential not met",
  insufficient_info: "Missing information",
  needs_review: "Needs review",
};

export const CRITERION_STATUS_LABELS: Record<CriterionStatus, string> = {
  met: "Met",
  partial: "Partly met",
  not_met: "Not met",
  unknown: "Unknown",
  needs_review: "Needs review",
};

export const CRITERION_TYPE_LABELS: Record<CriterionType, string> = {
  yes_no: "Yes / no",
  single_choice: "Single choice",
  multi_choice: "Multiple choice",
  numeric: "Numeric",
  date: "Date",
  time_range: "Time range",
  weekly_availability: "Weekly availability",
  location_radius: "Location radius",
  text: "Text",
  qualification: "Qualification",
  document: "Document evidence",
  salary_range: "Salary range",
};

export const SEARCH_STATUS_LABELS: Record<SearchStatus, string> = {
  actively_looking: "Actively looking",
  open_to_opportunities: "Open to opportunities",
  not_looking: "Not currently looking",
  temporarily_unavailable: "Temporarily unavailable",
};

export const SOURCE_CHANNEL_LABELS: Record<ApplicationSource, string> = {
  hosted_form: "Hosted form",
  csv_import: "CSV import",
  marketplace_invite: "Marketplace invite",
  seek: "SEEK",
  indeed: "Indeed",
  linkedin: "LinkedIn",
  referral: "Referral",
  website: "Careers site",
  qr_code: "QR code",
  auto_apply_policy: "Application assistant (candidate policy)",
};

export const ORG_ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Organisation owner",
  admin: "Administrator",
  recruiter: "Recruiter",
  hiring_manager: "Hiring manager",
};
