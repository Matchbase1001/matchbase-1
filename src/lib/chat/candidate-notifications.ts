export type CandidateNotificationSection = "job_search" | "my_job";

const JOB_SEARCH_KINDS = new Set<string>([
  "clarification_request",
  "clarification_answered",
  "interview",
  "invitation",
  "match_update",
]);

const MY_JOB_KINDS = new Set<string>(["shift", "roster", "payroll", "employment"]);

/** Resolve which candidate section a notification belongs to. */
export function candidateNotificationSection(
  n: { kind: string; href?: string; section?: string },
): CandidateNotificationSection {
  if (n.section === "job_search" || n.section === "my_job") return n.section;
  if (MY_JOB_KINDS.has(n.kind)) return "my_job";
  if (JOB_SEARCH_KINDS.has(n.kind)) return "job_search";

  const href = n.href ?? "";
  if (
    href.includes("/candidate/employee") ||
    href.includes("/employer/messages/team") ||
    href.includes("view=team") ||
    href.includes("view=schedule") ||
    href.includes("view=timesheets") ||
    href.includes("view=pay") ||
    href.includes("view=more") ||
    href.includes("view=employment")
  ) {
    // Offers live under My Job routes but are recruitment — callers should set section.
    // Without an explicit section, treat generic /candidate/employee links as My Job.
    return "my_job";
  }
  if (n.kind === "message" && (href.includes("team") || href.includes("/employer/messages/team"))) return "my_job";
  return "job_search";
}

export function sectionLabel(section: CandidateNotificationSection): string {
  return section === "job_search" ? "Job Search" : "My Job";
}

/** Short label for the notification kind, shown as a chip. */
export function notificationKindLabel(kind: string): string {
  switch (kind) {
    case "interview":
      return "Interview";
    case "invitation":
      return "Invitation";
    case "status_change":
      return "Update";
    case "clarification_request":
    case "clarification_answered":
      return "Clarification";
    case "match_update":
      return "Match";
    case "message":
      return "Message";
    case "shift":
      return "Shift";
    case "roster":
      return "Roster";
    case "payroll":
      return "Pay";
    case "employment":
      return "Employment";
    case "system":
      return "System";
    default:
      return "Update";
  }
}
