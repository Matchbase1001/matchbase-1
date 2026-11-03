"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BriefcaseBusiness, Building2, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import {
  employerNotificationSection,
  employerSectionLabel,
  employerStatusFilterLabel,
  groupEmployerNotificationsByRecord,
  isEmployerInboxNotification,
  matchesEmployerStatusFilter,
  notificationKindLabel,
  type EmployerNotificationSection,
  type EmployerNotificationStatusFilter,
} from "@/lib/chat/employer-notifications";
import { markAllNotificationsRead, markNotificationRead } from "@/server/actions/notifications";
import { Button } from "@/components/ui/button";
import { cn, relativeTime } from "@/lib/utils";

export interface EmployerNotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  href?: string;
  section?: EmployerNotificationSection;
  actionRequired?: boolean;
  createdAt: string;
  read: boolean;
}

export function EmployerNotificationsInbox({
  items,
  initialSection = "hiring",
}: {
  items: EmployerNotificationItem[];
  initialSection?: EmployerNotificationSection;
}) {
  const router = useRouter();
  const [section, setSection] = useState<EmployerNotificationSection>(initialSection);
  const [status, setStatus] = useState<EmployerNotificationStatusFilter>("action");
  const [pending, start] = useTransition();

  const enriched = useMemo(
    () =>
      items
        .filter(isEmployerInboxNotification)
        .map((n) => ({
          ...n,
          resolvedSection: employerNotificationSection(n),
        })),
    [items],
  );

  const counts = useMemo(() => {
    const hiring = enriched.filter((n) => n.resolvedSection === "hiring");
    const workplace = enriched.filter((n) => n.resolvedSection === "workplace");
    const inSection = (s: EmployerNotificationSection) => enriched.filter((n) => n.resolvedSection === s);
    const statusCounts = (list: typeof enriched) => ({
      action: list.filter((n) => matchesEmployerStatusFilter(n, "action")).length,
      updates: list.filter((n) => matchesEmployerStatusFilter(n, "updates")).length,
      history: list.filter((n) => matchesEmployerStatusFilter(n, "history")).length,
    });
    return {
      hiring: { total: hiring.length, unread: hiring.filter((n) => !n.read).length, ...statusCounts(hiring) },
      workplace: { total: workplace.length, unread: workplace.filter((n) => !n.read).length, ...statusCounts(workplace) },
      sectionStatus: statusCounts(inSection(section)),
    };
  }, [enriched, section]);

  // Prefer Action required when it has items; else Updates; else History.
  const effectiveStatus: EmployerNotificationStatusFilter = useMemo(() => {
    const sc = counts.sectionStatus;
    if (status === "action" && sc.action === 0 && sc.updates > 0) return "updates";
    if (status === "action" && sc.action === 0 && sc.updates === 0 && sc.history > 0) return "history";
    return status;
  }, [counts.sectionStatus, status]);

  const visible = useMemo(() => {
    const list = enriched.filter(
      (n) => n.resolvedSection === section && matchesEmployerStatusFilter(n, effectiveStatus),
    );
    const grouped = groupEmployerNotificationsByRecord(list);
    return [...grouped].sort((a, b) => {
      const action = Number(!!b.actionRequired && !b.read) - Number(!!a.actionRequired && !a.read);
      if (action) return action;
      const unread = Number(!b.read) - Number(!a.read);
      if (unread) return unread;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [enriched, section, effectiveStatus]);

  const markOne = (id: string) => {
    // Read-only: never approves leave / pay / shift requests.
    start(async () => {
      await markNotificationRead(id);
      router.refresh();
    });
  };

  const markSection = () => {
    start(async () => {
      await markAllNotificationsRead(section);
      toast.success(`Marked ${employerSectionLabel(section)} notifications as read`);
      router.refresh();
    });
  };

  return (
    <section className="space-y-4" aria-labelledby="employer-notifications-h" data-testid="employer-notifications">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="employer-notifications-h" className="text-base font-semibold">
            Your updates
          </h2>
          <p className="text-sm text-muted-foreground">
            Hiring and Workplace each keep their own inbox. Marking read never approves a request. Chat stays under Messages.
          </p>
        </div>
        {counts[section].unread ? (
          <Button variant="secondary" size="sm" disabled={pending} onClick={markSection}>
            <CheckCheck /> Mark {employerSectionLabel(section)} as read
          </Button>
        ) : null}
      </div>

      <div className="flex gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Notification section">
        <SectionTab
          active={section === "hiring"}
          label="Hiring"
          icon={<BriefcaseBusiness className="size-3.5" />}
          unread={counts.hiring.unread}
          onClick={() => setSection("hiring")}
        />
        <SectionTab
          active={section === "workplace"}
          label="Workplace"
          icon={<Building2 className="size-3.5" />}
          unread={counts.workplace.unread}
          onClick={() => setSection("workplace")}
        />
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Notification status">
        {(["action", "updates", "history"] as const).map((f) => {
          const count = counts.sectionStatus[f];
          const active = effectiveStatus === f;
          return (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatus(f)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground",
              )}
            >
              {employerStatusFilterLabel(f)}
              {count ? (
                <span className={cn("tabular-nums", active ? "text-primary" : "")}>{count > 99 ? "99+" : count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <ul
        className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface"
        aria-label={`${employerSectionLabel(section)} · ${employerStatusFilterLabel(effectiveStatus)}`}
      >
        {visible.length === 0 ? (
          <li className="flex flex-col items-center gap-2 px-5 py-12 text-center">
            <Bell className="size-8 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">
              No {employerStatusFilterLabel(effectiveStatus).toLowerCase()} in {employerSectionLabel(section).toLowerCase()}
            </p>
            <p className="max-w-sm text-[13px] text-muted-foreground">
              {section === "hiring"
                ? "New applications, interview replies, offer responses, and hiring updates will show up here."
                : "Leave requests, roster changes, timesheets, payroll, and onboarding updates will show up here."}
            </p>
          </li>
        ) : (
          visible.map((n) => {
            const content = (
              <div className="flex gap-3 px-4 py-3.5 sm:px-5">
                <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-surface-subtle px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {notificationKindLabel(n.kind)}
                    </span>
                    {n.actionRequired && !n.read ? (
                      <span className="rounded-md bg-warning-bg px-1.5 py-0.5 text-[11px] font-semibold text-warning-fg">Needs action</span>
                    ) : null}
                    {n.groupCount > 1 ? (
                      <span className="rounded-md bg-surface-subtle px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {n.groupCount} related
                      </span>
                    ) : null}
                    <span className="text-xs text-muted-foreground">{relativeTime(n.createdAt)}</span>
                    {!n.read ? <span className="text-[11px] font-semibold text-primary">Unread</span> : null}
                  </div>
                  <p className={cn("mt-1 text-sm", n.read ? "font-medium" : "font-semibold")}>{n.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-[13px] text-muted-foreground">{n.body}</p>
                </div>
              </div>
            );
            return (
              <li key={n.id} className={cn(!n.read && "bg-primary/[0.03]", n.actionRequired && !n.read && "bg-warning-bg/40")}>
                {n.href ? (
                  <Link href={n.href} className="block transition-colors hover:bg-surface-subtle" onClick={() => markOne(n.id)}>
                    {content}
                  </Link>
                ) : (
                  <button type="button" className="block w-full text-left hover:bg-surface-subtle" onClick={() => markOne(n.id)}>
                    {content}
                  </button>
                )}
              </li>
            );
          })
        )}
      </ul>
    </section>
  );
}

function SectionTab({
  active,
  label,
  icon,
  unread,
  onClick,
}: {
  active: boolean;
  label: string;
  icon: ReactNode;
  unread: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
        active ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      {label}
      {unread ? (
        <span
          className={cn(
            "rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
            active ? "bg-primary text-primary-foreground" : "bg-warning-bg text-warning-fg",
          )}
        >
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </button>
  );
}
