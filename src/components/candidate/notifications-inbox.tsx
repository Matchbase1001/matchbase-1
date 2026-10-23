"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BriefcaseBusiness, Building2, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import {
  candidateNotificationSection,
  notificationKindLabel,
  sectionLabel,
  type CandidateNotificationSection,
} from "@/lib/chat/candidate-notifications";
import { markAllNotificationsRead, markNotificationRead } from "@/server/actions/notifications";
import { Button } from "@/components/ui/button";
import { cn, relativeTime } from "@/lib/utils";

export interface CandidateNotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  href?: string;
  section?: CandidateNotificationSection;
  createdAt: string;
  read: boolean;
}

export function NotificationsInbox({
  items,
  initialSection = "job_search",
}: {
  items: CandidateNotificationItem[];
  initialSection?: CandidateNotificationSection;
}) {
  const router = useRouter();
  const [section, setSection] = useState<CandidateNotificationSection>(initialSection);
  const [pending, start] = useTransition();

  const enriched = useMemo(
    () =>
      items.map((n) => ({
        ...n,
        resolvedSection: candidateNotificationSection(n),
      })),
    [items],
  );

  const counts = useMemo(() => {
    const job = enriched.filter((n) => n.resolvedSection === "job_search");
    const jobUnread = job.filter((n) => !n.read).length;
    const my = enriched.filter((n) => n.resolvedSection === "my_job");
    const myUnread = my.filter((n) => !n.read).length;
    return {
      job_search: { total: job.length, unread: jobUnread },
      my_job: { total: my.length, unread: myUnread },
    };
  }, [enriched]);

  const visible = enriched.filter((n) => n.resolvedSection === section);

  const markOne = (id: string) => {
    start(async () => {
      await markNotificationRead(id);
      router.refresh();
    });
  };

  const markSection = () => {
    start(async () => {
      await markAllNotificationsRead(section);
      toast.success(`Marked ${sectionLabel(section)} notifications as read`);
      router.refresh();
    });
  };

  return (
    <section className="space-y-4" aria-labelledby="notifications-h" data-testid="candidate-notifications">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="notifications-h" className="text-base font-semibold">
            Your updates
          </h2>
          <p className="text-sm text-muted-foreground">Job Search and My Job each keep their own inbox.</p>
        </div>
        {counts[section].unread ? (
          <Button variant="secondary" size="sm" disabled={pending} onClick={markSection}>
            <CheckCheck /> Mark {sectionLabel(section)} as read
          </Button>
        ) : null}
      </div>

      <div className="flex gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Notification section">
        <SectionTab
          active={section === "job_search"}
          label="Job Search"
          icon={<BriefcaseBusiness className="size-3.5" />}
          unread={counts.job_search.unread}
          onClick={() => setSection("job_search")}
        />
        <SectionTab
          active={section === "my_job"}
          label="My Job"
          icon={<Building2 className="size-3.5" />}
          unread={counts.my_job.unread}
          onClick={() => setSection("my_job")}
        />
      </div>

      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface" aria-label={`${sectionLabel(section)} notifications`}>
        {visible.length === 0 ? (
          <li className="flex flex-col items-center gap-2 px-5 py-12 text-center">
            <Bell className="size-8 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">No {sectionLabel(section).toLowerCase()} notifications</p>
            <p className="max-w-sm text-[13px] text-muted-foreground">
              {section === "job_search"
                ? "Interview invites, application updates, and hiring messages will show up here."
                : "Shift changes, roster updates, team messages, and pay notices will show up here."}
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
                    <span className="text-xs text-muted-foreground">{relativeTime(n.createdAt)}</span>
                    {!n.read ? <span className="text-[11px] font-semibold text-primary">Unread</span> : null}
                  </div>
                  <p className={cn("mt-1 text-sm", n.read ? "font-medium" : "font-semibold")}>{n.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-[13px] text-muted-foreground">{n.body}</p>
                </div>
              </div>
            );
            return (
              <li key={n.id} className={cn(!n.read && "bg-primary/[0.03]")}>
                {n.href ? (
                  <Link
                    href={n.href}
                    className="block transition-colors hover:bg-surface-subtle"
                    onClick={() => markOne(n.id)}
                  >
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
