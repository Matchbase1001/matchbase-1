export type EmployerNotificationSection = "hiring" | "workplace";

const HIRING_KINDS = new Set<string>([
  "clarification_request",
  "clarification_answered",
  "interview",
  "invitation",
  "match_update",
]);

const WORKPLACE_KINDS = new Set<string>(["shift", "roster", "payroll", "employment"]);

/**
 * Resolve Hiring vs Workplace for an employer notification.
 * Message-kind items are excluded from the Notifications inbox (Messages stays separate).
 */
export function employerNotificationSection(
  n: { kind: string; href?: string; section?: string },
): EmployerNotificationSection {
  if (n.section === "hiring" || n.section === "workplace") return n.section;
  if (WORKPLACE_KINDS.has(n.kind)) return "workplace";
  if (HIRING_KINDS.has(n.kind)) return "hiring";

  const href = n.href ?? "";
  if (
    href.includes("/employer/roster") ||
    href.includes("/employer/employees") ||
    href.includes("/employer/timesheets") ||
    href.includes("/employer/payroll") ||
    href.includes("/employer/messages/team") ||
    href.includes("/employer/dashboard")
  ) {
    return "workplace";
  }
  return "hiring";
}

export function employerSectionLabel(section: EmployerNotificationSection): string {
  return section === "hiring" ? "Hiring" : "Workplace";
}

/** Notifications inbox excludes chat messages — those stay under Messages. */
export function isEmployerInboxNotification(n: { kind: string }): boolean {
  return n.kind !== "message";
}

export { notificationKindLabel } from "@/lib/chat/candidate-notifications";
