"use client";

import Link from "next/link";
import { useSyncExternalStore, useTransition } from "react";
import { Bell, BriefcaseBusiness, Building, Check, ChevronDown, KeyRound, LogOut, Repeat, UserRound, UsersRound } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { demoLogin, logout, switchOrganisation } from "@/server/actions/auth";
import { markAllNotificationsRead, markNotificationRead } from "@/server/actions/notifications";
import { clearAttendanceQueueForUser } from "@/components/workforce/attendance-offline";
import { formatDate, relativeTime, cn } from "@/lib/utils";
import { rememberTeamsResponsibility } from "@/components/shell/product-switcher";

/** Stable on the server; relative after hydrate (avoids clock-skew hydration warnings). */
function NotificationTime({ iso }: { iso: string }) {
  const label = useSyncExternalStore(
    () => () => {},
    () => relativeTime(iso),
    () => formatDate(iso),
  );
  return <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  href?: string;
  createdAt: string;
  read: boolean;
}

export function NotificationsBell({ items, inboxHref }: { items: NotificationItem[]; /** Full inbox page when provided (candidates). */ inboxHref?: string }) {
  const unread = items.filter((i) => !i.read).length;
  const [pending, start] = useTransition();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className="relative">
          <Bell />
          {unread ? (
            <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-sm font-semibold">Notifications</p>
          <div className="flex items-center gap-2">
            {unread ? (
              <Button variant="link" size="sm" className="h-auto p-0 text-xs" disabled={pending} onClick={() => start(() => markAllNotificationsRead())}>
                Mark all as read
              </Button>
            ) : null}
            {inboxHref ? (
              <Button asChild variant="link" size="sm" className="h-auto p-0 text-xs">
                <Link href={inboxHref}>View all</Link>
              </Button>
            ) : null}
          </div>
        </div>
        <ul className="max-h-96 divide-y divide-border overflow-y-auto">
          {items.length === 0 ? <li className="px-4 py-8 text-center text-sm text-muted-foreground">You’re all caught up.</li> : null}
          {items.map((n) => {
            const content = (
              <div className="flex gap-3 px-4 py-3">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium">{n.title}</p>
                  <p className="line-clamp-2 text-[13px] text-muted-foreground">{n.body}</p>
                  <NotificationTime iso={n.createdAt} />
                </div>
              </div>
            );
            return (
              <li key={n.id}>
                {n.href ? (
                  <Link href={n.href} className="block hover:bg-surface-subtle" onClick={() => void markNotificationRead(n.id)}>
                    {content}
                  </Link>
                ) : (
                  content
                )}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

const ACCOUNTS = [
  { id: "owner", label: "Maya — Owner" },
  { id: "recruiter", label: "Daniel — Recruiter" },
  { id: "hiring_manager", label: "Priya — Hiring manager" },
  { id: "hybe_owner", label: "Andy — Hybe Owner" },
  { id: "candidate", label: "Jonah — Candidate" },
  { id: "portal_admin", label: "Matchbase Admin — Portal" },
];

export function UserMenu({
  name,
  email,
  subtitle,
  showAccounts,
  currentAccount,
  profileHref,
  accountHref,
  avatarSrc,
  userId,
  jobSearchHref,
  jobSearchSetupHref,
  teamsMyWorkHref,
  hiringHref,
  teamsManageHref,
}: {
  name: string;
  email: string;
  subtitle?: string;
  /** Sample employer and candidate accounts. No walkthrough copy. */
  showAccounts?: boolean;
  currentAccount?: string;
  profileHref?: string;
  accountHref?: string;
  /** Profile photo for the account chip. Initials show when this is absent. */
  avatarSrc?: string;
  /** Clears user-scoped offline attendance queues on shared devices. */
  userId?: string;
  /** Personal Job Search — only when this account already has a candidate profile. */
  jobSearchHref?: string;
  /** Explains how to add a job-search profile. Does not open My work. */
  jobSearchSetupHref?: string;
  /** Teams → My work for employed people. */
  teamsMyWorkHref?: string;
  hiringHref?: string;
  teamsManageHref?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`Account menu for ${name}`} className="flex shrink-0 items-center gap-2 rounded-md px-1.5 py-1 hover:bg-neutral-bg focus-visible:outline-2 focus-visible:outline-ring">
          <Avatar name={name} tone="primary" src={avatarSrc} />
          <span className="hidden text-left sm:block">
            <span className="block text-[13px] leading-tight font-medium">{name}</span>
            {subtitle ? <span className="block text-[11px] leading-tight text-muted-foreground">{subtitle}</span> : null}
          </span>
          <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <DropdownMenuLabel>
          <span className="block text-sm font-medium text-foreground">{name}</span>
          <span className="block truncate">{email}</span>
        </DropdownMenuLabel>
        {showAccounts ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="flex items-center gap-1.5">
              <Repeat className="size-3.5" aria-hidden /> Switch account
            </DropdownMenuLabel>
            {ACCOUNTS.map((account) => (
              <DropdownMenuItem
                key={account.id}
                onSelect={(event) => {
                  event.preventDefault();
                  void demoLogin({ persona: account.id });
                }}
              >
                <UserRound /> <span className="flex-1">{account.label}</span>
                {currentAccount === account.id ? <Check className="text-primary!" /> : null}
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
        <DropdownMenuSeparator />
        {hiringHref ? (
          <DropdownMenuItem asChild>
            <Link href={hiringHref}>
              <BriefcaseBusiness /> Matchbase Hiring
            </Link>
          </DropdownMenuItem>
        ) : null}
        {teamsManageHref ? (
          <DropdownMenuItem asChild>
            <Link href={teamsManageHref} onClick={() => rememberTeamsResponsibility("manage")}>
              <UsersRound /> Matchbase Teams · Manage
            </Link>
          </DropdownMenuItem>
        ) : null}
        {teamsMyWorkHref ? (
          <DropdownMenuItem asChild>
            <Link href={teamsMyWorkHref} onClick={() => rememberTeamsResponsibility("my_work")}>
              <UsersRound /> Teams · My work
            </Link>
          </DropdownMenuItem>
        ) : null}
        {jobSearchHref ? (
          <DropdownMenuItem asChild>
            <Link href={jobSearchHref}>
              <BriefcaseBusiness /> Personal Job Search
            </Link>
          </DropdownMenuItem>
        ) : jobSearchSetupHref ? (
          <DropdownMenuItem asChild>
            <Link href={jobSearchSetupHref}>
              <BriefcaseBusiness /> Set up Job Search
            </Link>
          </DropdownMenuItem>
        ) : null}
        {profileHref ? (
          <DropdownMenuItem asChild>
            <Link href={profileHref}>
              <UserRound /> My Dashboard
            </Link>
          </DropdownMenuItem>
        ) : null}
        {accountHref ? (
          <DropdownMenuItem asChild>
            <Link href={accountHref}>
              <KeyRound /> My account and passcode
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          onSelect={() => {
            // Shared-device logout: drop synced ops only; keep pending punches for the same userId.
            if (userId) clearAttendanceQueueForUser(userId);
            void logout();
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function OrgSwitcher({ current, orgs }: { current: { id: string; name: string }; orgs: { id: string; name: string; role: string }[] }) {
  if (orgs.length < 2) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" size="sm" className="max-w-56">
          <Building />
          <span className="truncate">{current.name}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Switch organisation</DropdownMenuLabel>
        {orgs.map((o) => (
          <DropdownMenuItem
            key={o.id}
            onSelect={() => {
              const fd = new FormData();
              fd.set("orgId", o.id);
              void switchOrganisation(fd);
            }}
          >
            <span className="flex-1">
              <span className="block">{o.name}</span>
              <span className="block text-xs text-muted-foreground">{o.role}</span>
            </span>
            {o.id === current.id ? <Check className="text-primary!" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
