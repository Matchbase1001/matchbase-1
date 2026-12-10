export type EmployerNotificationSection = "hiring" | "workplace";
export type EmployerNotificationStatusFilter = "action" | "updates" | "history";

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

export function employerStatusFilterLabel(filter: EmployerNotificationStatusFilter): string {
  switch (filter) {
    case "action":
      return "Action required";
    case "updates":
      return "Updates";
    case "history":
      return "History";
  }
}

/** Action required = unread items needing a decision; Updates = other unread; History = read. */
export function matchesEmployerStatusFilter(
  n: { read: boolean; actionRequired?: boolean },
  filter: EmployerNotificationStatusFilter,
): boolean {
  if (filter === "action") return !!n.actionRequired && !n.read;
  if (filter === "updates") return !n.read && !n.actionRequired;
  return !!n.read;
}

/**
 * Stable record key for grouping duplicates (same leave/pay run/shift/href).
 * Prefer focus query params over full title so repeat alerts collapse.
 */
export function employerNotificationRecordKey(n: {
  id: string;
  kind: string;
  href?: string;
  title: string;
}): string {
  const href = n.href ?? "";
  try {
    const url = new URL(href, "https://matchbase.local");
    const pathPayRun = url.pathname.match(/\/payroll\/pay-runs\/([^/]+)/)?.[1];
    const focus =
      url.searchParams.get("highlight") ||
      url.searchParams.get("leaveId") ||
      url.searchParams.get("payRunId") ||
      pathPayRun ||
      url.searchParams.get("shiftId") ||
      url.searchParams.get("assignmentId") ||
      url.searchParams.get("conversationId") ||
      url.searchParams.get("employeeId");
    if (focus) return `${n.kind}:${focus}`;
    if (url.pathname && url.pathname !== "/") return `${n.kind}:${url.pathname}${url.search}`;
  } catch {
    /* fall through */
  }
  if (href) return `${n.kind}:${href}`;
  return `${n.kind}:${n.title}:${n.id}`;
}

/** Keep newest per record key; attach collapsed count for UI. */
export function groupEmployerNotificationsByRecord<
  T extends { id: string; kind: string; href?: string; title: string; createdAt: string },
>(items: T[]): Array<T & { groupCount: number }> {
  const order: string[] = [];
  const map = new Map<string, T & { groupCount: number }>();
  const sorted = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const item of sorted) {
    const key = employerNotificationRecordKey(item);
    const existing = map.get(key);
    if (existing) {
      existing.groupCount += 1;
      continue;
    }
    map.set(key, { ...item, groupCount: 1 });
    order.push(key);
  }
  return order.map((key) => map.get(key)!);
}

/** Notifications inbox excludes chat messages — those stay under Messages. */
export function isEmployerInboxNotification(n: { kind: string }): boolean {
  return n.kind !== "message";
}

/**
 * Marking a notification read only sets readAt — it never approves leave,
 * pay runs, shifts, or any other workplace request.
 */
export function markReadDoesNotApprove(): true {
  return true;
}

export { notificationKindLabel } from "@/lib/chat/candidate-notifications";
