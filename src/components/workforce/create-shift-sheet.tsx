"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  CalendarDays,
  CircleHelp,
  Coffee,
  Globe,
  Paperclip,
  Pencil,
  Plus,
  Repeat2,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import { formatAwardBreakSummary, planAwardBreaks } from "@/lib/workforce/award-breaks";
import { breakConfirmationOnDate, type BreakPlanningChange, type BreakPlanningConfirmation } from "@/lib/workforce/break-planning-view";
import { Checkbox, Switch } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { createShift, setShiftStatus } from "@/server/actions/workforce";
import type { Weekday } from "@/lib/domain/types";
import { addDaysToDate, zonedTimeToUtc } from "@/lib/workforce/intervals";
import { peopleForDraftShift, type DraftCoverageAssignment, type DraftCoveragePerson, type DraftPersonGroup } from "@/lib/workforce/draft-people";

const ROLE_OPTIONS = [
  "Store Manager",
  "Retail Team Member",
  "Shift Supervisor",
  "Café Attendant",
  "Warehouse Associate",
] as const;

const TAG_OPTIONS = ["Opening", "Closing", "Training", "Busy period", "Cover"] as const;

const ROLE_COLORS = [
  { label: "Rose", hex: "#e11d48" },
  { label: "Blue", hex: "#2563eb" },
  { label: "Green", hex: "#059669" },
  { label: "Amber", hex: "#d97706" },
  { label: "Violet", hex: "#7c3aed" },
  { label: "Cyan", hex: "#0891b2" },
] as const;

type TabId = "details" | "tasks" | "activity";

function toMin(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatDuration(start: string, end: string, allDay: boolean) {
  if (allDay) return "24:00 Hours";
  let mins = toMin(end) - toMin(start);
  if (mins < 0) mins += 24 * 60;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} Hours`;
}

function formatHeaderDate(isoDate: string) {
  if (!isoDate) return "Select a date";
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function shiftSpanMinutes(start: string, end: string, allDay: boolean) {
  if (allDay) return 24 * 60 - 1;
  let mins = toMin(end) - toMin(start);
  if (mins <= 0) mins += 24 * 60;
  return mins;
}

export function CreateShiftSheet({
  open,
  onOpenChange,
  workplaces,
  timezone = "Australia/Sydney",
  weekMonday,
  defaultDate = "",
  defaultWorkplaceId,
  defaultStart = "09:00",
  defaultEnd = "17:00",
  employeeId,
  employeeName,
  employeeRole,
  availabilitySummary,
  industry = "",
  instrumentConfirmation = null,
  arrangementChanges = [],
  teamMembers = [],
  coverageTeam = [],
  coverageAssignments = [],
  canSearchTalent = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workplaces: { id: string; label: string }[];
  timezone?: string;
  weekMonday: string;
  defaultDate?: string;
  defaultWorkplaceId?: string;
  defaultStart?: string;
  defaultEnd?: string;
  employeeId?: string;
  employeeName?: string;
  employeeRole?: string;
  availabilitySummary?: string;
  /** Kept so callers can pass the organisation sector. It does not select an award. */
  industry?: string;
  instrumentConfirmation?: BreakPlanningConfirmation | null;
  arrangementChanges?: BreakPlanningChange[];
  teamMembers?: {
    id: string;
    fullName: string;
    roleTitle: string;
    instrumentConfirmation?: BreakPlanningConfirmation | null;
    arrangementChanges?: BreakPlanningChange[];
  }[];
  coverageTeam?: DraftCoveragePerson[];
  coverageAssignments?: DraftCoverageAssignment[];
  canSearchTalent?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [tab, setTab] = useState<TabId>("details");
  const [date, setDate] = useState(defaultDate || weekMonday);
  const [allDay, setAllDay] = useState(false);
  const [from, setFrom] = useState(defaultStart);
  const [to, setTo] = useState(defaultEnd);
  const [showBreakRule, setShowBreakRule] = useState(false);
  const [role, setRole] = useState(employeeRole || ROLE_OPTIONS[0]);
  const [roleColor, setRoleColor] = useState(0);
  const [wp, setWp] = useState(defaultWorkplaceId ?? workplaces[0]?.id ?? "wp_main");
  const [assignees, setAssignees] = useState<{ id: string; fullName: string }[]>(() =>
    employeeId && employeeName ? [{ id: employeeId, fullName: employeeName }] : [],
  );
  const [addOpen, setAddOpen] = useState(false);
  const [claimable, setClaimable] = useState(false);
  const [note, setNote] = useState("");
  const [tag, setTag] = useState("");
  const [notifyOnPublish, setNotifyOnPublish] = useState(true);

  const durationLabel = useMemo(() => formatDuration(from, to, allDay), [from, to, allDay]);
  const breakPlan = useMemo(() => {
    const minutes = shiftSpanMinutes(from, to, allDay);
    if (!assignees.length) return planAwardBreaks({ shiftMinutes: minutes, assigned: false, industry, roleTitle: role, onDate: date });
    const plans = assignees.map((person) => {
      const member = teamMembers.find((m) => m.id === person.id);
      const confirmation = breakConfirmationOnDate(
        person.id === employeeId ? instrumentConfirmation : member?.instrumentConfirmation,
        person.id === employeeId ? arrangementChanges : member?.arrangementChanges,
        date,
      );
      return planAwardBreaks({ shiftMinutes: minutes, assigned: true, confirmation, industry, roleTitle: role, onDate: date });
    });
    const first = plans[0]!;
    const different = plans.some(
      (plan) => plan.basis !== first.basis || plan.paidMinutes !== first.paidMinutes || plan.unpaidMinutes !== first.unpaidMinutes,
    );
    if (!different) return first;
    return {
      ...first,
      awardId: null,
      breaks: [],
      paidMinutes: 0,
      unpaidMinutes: 0,
      complete: true,
      provisional: false,
      exception: null,
      basis: "People on this shift have different confirmed arrangements. Breaks are planned per person when the shift is saved, not from the job title.",
    };
  }, [arrangementChanges, assignees, date, employeeId, from, to, allDay, industry, instrumentConfirmation, role, teamMembers]);
  const lockedToEmployee = Boolean(employeeId && employeeName);
  const draftPeople = useMemo(() => {
    if (!date) return [];
    const startMinutes = allDay ? 0 : toMin(from);
    let endMinutes = allDay ? 24 * 60 - 1 : toMin(to);
    if (!allDay && endMinutes <= startMinutes) endMinutes += 24 * 60;
    const endOffset = Math.floor(endMinutes / 1440);
    const startsAt = zonedTimeToUtc(date, startMinutes, timezone).toISOString();
    const endsAt = zonedTimeToUtc(addDaysToDate(date, endOffset), endMinutes % 1440, timezone).toISOString();
    const atWorkplace = coverageTeam.filter((person) => person.workplaceIds.length === 0 || person.workplaceIds.includes(wp));
    return peopleForDraftShift(atWorkplace, coverageAssignments, {
      workplaceId: wp,
      workplaceLabel: workplaces.find((place) => place.id === wp)?.label ?? "",
      roleTitle: role,
      startsAt,
      endsAt,
      timezone,
    });
  }, [allDay, coverageAssignments, coverageTeam, date, from, role, timezone, to, wp, workplaces]);
  const lockedPerson = lockedToEmployee ? draftPeople.find((person) => person.employeeId === employeeId) : undefined;
  const openPeople = draftPeople.filter((person) => person.group !== "unavailable").length;
  const talentHref = useMemo(() => {
    const params = new URLSearchParams({ q: role, day: weekdayOf(date) });
    return `/employer/talent-pool?${params.toString()}`;
  }, [date, role]);

  const availableToAdd = teamMembers.filter((m) => !assignees.some((a) => a.id === m.id));

  function resetAndClose() {
    onOpenChange(false);
  }

  function persist(mode: "draft" | "publish") {
    if (!date) {
      toast.error("Choose a date for the shift.");
      return;
    }
    const startMinutes = allDay ? 0 : toMin(from);
    let endMinutes = allDay ? 24 * 60 - 1 : toMin(to);
    if (!allDay && endMinutes <= startMinutes) endMinutes += 24 * 60;
    start(async () => {
      const primary = assignees[0];
      const res = await createShift({
        workplaceId: wp,
        workplaceLabel: workplaces.find((w) => w.id === wp)?.label ?? "",
        roleTitle: role,
        date,
        startMinutes,
        endMinutes,
        requiredHeadcount: 1,
        requiredSkills: [],
        employeeId: primary?.id,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const shiftId = res.data?.shiftId;
      if (mode === "publish" && shiftId) {
        const pub = await setShiftStatus(shiftId, "published");
        if (!pub.ok) {
          toast.error(pub.error);
          return;
        }
        toast.success(notifyOnPublish ? "Shift published and team notified where applicable." : "Shift published.");
      } else if (res.data?.outsideAvailability) {
        toast.success("Draft saved — worker notified to confirm (outside their availability)");
      } else if (primary) {
        toast.success(`Draft saved and proposed to ${primary.fullName}`);
      } else {
        toast.success("Shift saved as draft");
      }
      resetAndClose();
      const week = weekMonday || date;
      const params = new URLSearchParams();
      if (week) params.set("week", week);
      params.set("date", date);
      if (wp) params.set("workplaceId", wp);
      if (shiftId) params.set("shiftId", shiftId);
      router.replace(`/employer/roster?${params.toString()}`, { scroll: false });
      router.refresh();
    });
  }

  const panelRef = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      setShown(false);
      return;
    }
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    if (open) {
      el.removeAttribute("inert");
      const id = requestAnimationFrame(() => el.focus({ preventScroll: true }));
      const onKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") onOpenChange(false);
      };
      window.addEventListener("keydown", onKey);
      return () => {
        cancelAnimationFrame(id);
        window.removeEventListener("keydown", onKey);
      };
    }
    const timer = window.setTimeout(() => el.setAttribute("inert", ""), 300);
    return () => window.clearTimeout(timer);
  }, [open, onOpenChange]);

  const panel = (
    <aside
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby="create-shift-title"
      aria-hidden={!open}
      inert={!open}
      tabIndex={-1}
      className={cn(
        "fixed inset-y-0 right-0 z-50 flex h-dvh w-full max-w-xl translate-x-full flex-col border-l border-border bg-surface shadow-xl outline-none transition-transform duration-300 ease-out motion-reduce:transition-none",
        shown && open && "translate-x-0",
        !open && "pointer-events-none",
      )}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-4">
        <h2 id="create-shift-title" className="text-base font-semibold">
          {formatHeaderDate(date)}
        </h2>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={() => onOpenChange(false)}>
          <X className="size-4" />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">
          <nav className="flex gap-5 border-b border-border px-5" aria-label="Shift sections">
            {(
              [
                ["details", "Shift details"],
                ["tasks", "Shift tasks"],
                ["activity", "Shift activity"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={cn(
                  "-mb-px border-b-2 px-0.5 py-3 text-sm font-medium",
                  tab === id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {tab === "details" ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-end gap-4">
                  <label className="min-w-[10rem] flex-1 space-y-1.5 text-sm">
                    <span className="font-medium text-foreground">Date</span>
                    <span className="relative block">
                      <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="pr-9" />
                      <CalendarDays className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    </span>
                  </label>
                  <label className="flex items-center gap-2 pb-2 text-sm text-foreground">
                    <Switch checked={allDay} onCheckedChange={setAllDay} aria-label="All day" />
                    All day
                  </label>
                </div>

                {!allDay ? (
                  <div className="flex flex-wrap items-end gap-4">
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Start</span>
                      <Input type="time" value={from} onChange={(e) => setFrom(e.target.value)} className="w-[12.5rem] min-w-[12.5rem] shrink-0" />
                    </label>
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">End</span>
                      <Input type="time" value={to} onChange={(e) => setTo(e.target.value)} className="w-[12.5rem] min-w-[12.5rem] shrink-0" />
                    </label>
                    <p className="pb-2 text-sm font-semibold tabular-nums text-foreground">{durationLabel}</p>
                  </div>
                ) : (
                  <p className="text-sm font-semibold tabular-nums text-foreground">{durationLabel}</p>
                )}

                <div className="space-y-2 rounded-lg bg-surface-subtle px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-start gap-2">
                    <Coffee className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-foreground">{formatAwardBreakSummary(breakPlan)}</p>
                      {breakPlan.awardId ? (
                        <p className="text-xs text-muted-foreground">
                          Paid {breakPlan.paidMinutes} min · Unpaid {breakPlan.unpaidMinutes} min · {breakPlan.basis}
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">{breakPlan.basis}</p>
                      )}
                    </div>
                    <button type="button" className="font-medium text-primary hover:underline" onClick={() => setShowBreakRule((v) => !v)}>
                      {showBreakRule ? "Hide rule" : "Break rule"}
                    </button>
                  </div>
                  {showBreakRule ? (
                    <div className="space-y-1 border-t border-border pt-2 text-xs leading-relaxed text-muted-foreground">
                      {breakPlan.awardId ? (
                        <>
                          <p>
                            {breakPlan.awardLabel}. Changing the start or end time updates these breaks. Paid rest and unpaid meal breaks are kept separate, outside the first and last hour.
                          </p>
                          <ul className="list-disc space-y-0.5 pl-4">
                            <li>Under 4 hours: no break</li>
                            <li>4 hours up to 5: 10 min paid rest</li>
                            <li>More than 5 and under 7: 10 min paid rest and 30 min unpaid meal</li>
                            <li>7 hours up to 10: two 10 min paid rests and 30 min unpaid meal</li>
                            <li>10 hours or more: two 10 min paid rests and two 30 min unpaid meals</li>
                          </ul>
                        </>
                      ) : (
                        <p>{breakPlan.basis}</p>
                      )}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                  <button type="button" className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline" onClick={() => toast.message("Recurring shifts are not enabled yet — create each occurrence for now.")}>
                    <Repeat2 className="size-4" aria-hidden />
                    Does not repeat
                  </button>
                  <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                    <Globe className="size-4" aria-hidden />
                    {timezone}
                    <CircleHelp className="size-3.5 text-muted-foreground" aria-hidden />
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <label className="min-w-0 flex-1 space-y-1.5 text-sm">
                      <span className="font-medium">Job</span>
                      <select
                        className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
                        value={role}
                        onChange={(e) => setRole(e.target.value)}
                      >
                        {[role, ...ROLE_OPTIONS.filter((r) => r !== role)].map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="w-40 space-y-1.5 text-sm">
                      <span className="font-medium">Colour</span>
                      <Select value={String(roleColor)} onChange={(e) => setRoleColor(Number(e.target.value))} aria-label="Job colour">
                        {ROLE_COLORS.map((c, i) => (
                          <option key={c.hex} value={i}>
                            {c.label}
                          </option>
                        ))}
                      </Select>
                    </label>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-border bg-surface-subtle px-3 py-2 text-sm">
                    <span className="text-muted-foreground">Job details</span>
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      <label className="sr-only" htmlFor="wf-wp-sheet">
                        Workplace
                      </label>
                      <select
                        id="wf-wp-sheet"
                        className="max-w-[12rem] truncate rounded border-0 bg-transparent text-sm text-foreground outline-none"
                        value={wp}
                        onChange={(e) => setWp(e.target.value)}
                      >
                        {workplaces.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                      <Pencil className="size-3.5" aria-hidden />
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium">User</p>
                  <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-2 py-1.5">
                    {assignees.map((a) => (
                      <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-surface-subtle px-2.5 py-1 text-sm">
                        {a.fullName}
                        {lockedToEmployee ? null : (
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-foreground"
                            aria-label={`Remove ${a.fullName}`}
                            onClick={() => setAssignees([])}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                    {lockedToEmployee || assignees.length > 0 || coverageTeam.length > 0 ? null : (
                      <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-primary hover:bg-primary-soft/40" onClick={() => setAddOpen((v) => !v)}>
                        <Plus className="size-3.5" aria-hidden />
                        Add user
                      </button>
                    )}
                  </div>
                  {lockedToEmployee ? (
                    <p className="text-xs text-muted-foreground">This shift is only for {employeeName}. It is published on their row.</p>
                  ) : null}
                  {!lockedToEmployee && coverageTeam.length === 0 && addOpen && assignees.length === 0 ? (
                    <ul className="max-h-40 overflow-y-auto rounded-md border border-border bg-surface text-sm">
                      {availableToAdd.length ? (
                        availableToAdd.map((m) => (
                          <li key={m.id}>
                            <button
                              type="button"
                              className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-surface-subtle"
                              onClick={() => {
                                setAssignees([{ id: m.id, fullName: m.fullName }]);
                                setAddOpen(false);
                              }}
                            >
                              <span>{m.fullName}</span>
                              <span className="text-muted-foreground">{m.roleTitle}</span>
                            </button>
                          </li>
                        ))
                      ) : (
                        <li className="px-3 py-2 text-muted-foreground">No team members to add for this location.</li>
                      )}
                    </ul>
                  ) : null}
                  <DraftPeople
                    locked={lockedToEmployee}
                    lockedPerson={lockedPerson}
                    people={draftPeople}
                    openPeople={openPeople}
                    talentHref={canSearchTalent && openPeople === 0 ? talentHref : undefined}
                    onChoose={(person) => {
                      setAssignees([{ id: person.employeeId, fullName: person.name }]);
                      setAddOpen(false);
                    }}
                  />
                  {lockedToEmployee && availabilitySummary && !lockedPerson ? <p className="text-xs text-muted-foreground">Submitted availability: {availabilitySummary}</p> : null}
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={claimable} onCheckedChange={(c) => setClaimable(c === true)} />
                    Enable users to claim this shift
                    <CircleHelp className="size-3.5 text-muted-foreground" aria-hidden />
                  </label>
                </div>

                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium">Note</span>
                  <span className="relative block">
                    <textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Type description"
                      rows={4}
                      className="w-full resize-y rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus-visible:border-primary"
                    />
                    <button type="button" className="absolute bottom-2 left-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline" onClick={() => toast.message("Attachments are not enabled for shifts yet.")}>
                      <Paperclip className="size-3.5" aria-hidden />
                      Attach
                    </button>
                  </span>
                </label>

                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium">Shift tags</span>
                  <select className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm" value={tag} onChange={(e) => setTag(e.target.value)}>
                    <option value="">Select</option>
                    {TAG_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}

            {tab === "tasks" ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                Shift tasks will appear here after the shift is saved. Add checklist items from the published shift drawer.
              </div>
            ) : null}

            {tab === "activity" ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                Activity starts once the shift exists — proposals, claims, and edits show here.
              </div>
            ) : null}
          </div>

          <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-border bg-surface px-5 py-3">
            <Button type="button" disabled={pending} onClick={() => persist("publish")}>
              {pending ? "Saving…" : "Publish"}
            </Button>
            <Button
              type="button"
              size="icon"
              variant={notifyOnPublish ? "primary" : "secondary"}
              aria-label={notifyOnPublish ? "Notifications on publish" : "Notifications off"}
              aria-pressed={notifyOnPublish}
              onClick={() => setNotifyOnPublish((v) => !v)}
            >
              <Bell className="size-4" />
            </Button>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => persist("draft")}>
              Save draft
            </Button>
            <Button type="button" variant="secondary" className="border-danger-fg/40 text-danger-fg hover:bg-danger/10" aria-label="Discard" onClick={resetAndClose}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        </div>
    </aside>
  );
  if (mounted) return createPortal(panel, document.body);
  return panel;
}

const PERSON_GROUPS: { id: DraftPersonGroup; label: string }[] = [
  { id: "available", label: "Available" },
  { id: "partly", label: "Partly available" },
  { id: "unconfirmed", label: "Not confirmed" },
  { id: "unavailable", label: "Unavailable" },
];

function weekdayOf(date: string): Weekday {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return (["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const)[day] ?? "mon";
}

function DraftPeople({
  locked,
  lockedPerson,
  people,
  openPeople,
  talentHref,
  onChoose,
}: {
  locked: boolean;
  lockedPerson?: { name: string; group: DraftPersonGroup; reason: string };
  people: { employeeId: string; name: string; roleTitle: string; group: DraftPersonGroup; reason: string; selectable: boolean }[];
  openPeople: number;
  talentHref?: string;
  onChoose: (person: { employeeId: string; name: string }) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{locked ? "This person’s hours" : "People for these hours"}</p>
      <p className="text-xs text-muted-foreground">Availability is not an agreement to work.</p>
      {locked ? (
        <p className="text-sm">
          {lockedPerson ? (
            <>
              <span className="font-medium">{groupLabel(lockedPerson.group)}</span>
              <span className="text-muted-foreground"> · {lockedPerson.reason}</span>
            </>
          ) : (
            <span className="text-muted-foreground">Availability for these hours is not confirmed.</span>
          )}
        </p>
      ) : (
        <div className="max-h-64 space-y-3 overflow-y-auto rounded-md border border-border bg-surface p-2">
          {people.length === 0 ? <p className="px-1 py-1 text-sm text-muted-foreground">No current employees at this workplace.</p> : null}
          {PERSON_GROUPS.map((group) => {
            const rows = people.filter((person) => person.group === group.id);
            if (!rows.length) return null;
            return (
              <div key={group.id}>
                <p className="px-1 text-xs font-medium text-muted-foreground">{group.label}</p>
                <ul>
                  {rows.map((person) => (
                    <li key={person.employeeId}>
                      {person.selectable ? (
                        <button
                          type="button"
                          className="flex w-full flex-col rounded-md px-2 py-1.5 text-left hover:bg-surface-subtle"
                          onClick={() => onChoose(person)}
                        >
                          <span className="text-sm">
                            {person.name} <span className="text-muted-foreground">{person.roleTitle}</span>
                          </span>
                          <span className="text-xs text-muted-foreground">{person.reason}</span>
                        </button>
                      ) : (
                        <div className="px-2 py-1.5">
                          <span className="text-sm">
                            {person.name} <span className="text-muted-foreground">{person.roleTitle}</span>
                          </span>
                          <span className="block text-xs text-muted-foreground">{person.reason}</span>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      {talentHref && openPeople === 0 ? (
        <p className="text-sm">
          <Link href={talentHref} className="font-medium text-primary hover:underline">
            Open talent search
          </Link>
          <span className="text-muted-foreground"> if you need someone who is not already on this team.</span>
        </p>
      ) : null}
    </div>
  );
}

function groupLabel(group: DraftPersonGroup) {
  return PERSON_GROUPS.find((item) => item.id === group)?.label ?? "Not confirmed";
}
