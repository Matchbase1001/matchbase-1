"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  Paperclip,
  Plus,
  Repeat2,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import { breakConfirmationOnDate, type BreakPlanningChange, type BreakPlanningConfirmation } from "@/lib/workforce/break-planning-view";
import { planAwardBreaks } from "@/lib/workforce/award-breaks";
import { workplaceIndustryById } from "@/lib/workforce/industry-awards";
import { Switch } from "@/components/ui/primitives";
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

const TAG_OPTIONS = ["Opening", "Closing", "Training", "Busy period", "Cover", "Full day"] as const;

/** Native menus stay light on Windows, so option text cannot inherit a light foreground. */
const menuOptionStyle = { color: "#14213d", backgroundColor: "#ffffff" } as const;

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

const WEEK_INDEX: Record<Weekday, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };

function weekDates(isoDate: string) {
  const monday = addDaysToDate(isoDate, -WEEK_INDEX[weekdayOf(isoDate)]);
  return Array.from({ length: 7 }, (_, index) => addDaysToDate(monday, index));
}

function formatDayButton(isoDate: string) {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = new Intl.DateTimeFormat("en-AU", { weekday: "short", timeZone: "UTC" }).format(dt);
  const day = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" }).format(dt);
  return `${weekday} ${day}`;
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
  teamMembers = [],
  coverageTeam = [],
  coverageAssignments = [],
  canSearchTalent = false,
  breakRules,
  instrumentConfirmation,
  arrangementChanges,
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
  breakRules?: { industryId: string | null; unpaidMealMinutes: number | null };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [tab, setTab] = useState<TabId>("details");
  const [date, setDate] = useState(defaultDate || weekMonday);
  const [allDay, setAllDay] = useState(false);
  const [from, setFrom] = useState(defaultStart);
  const [to, setTo] = useState(defaultEnd);
  const [role, setRole] = useState(employeeRole || ROLE_OPTIONS[0]);
  const [roleColor, setRoleColor] = useState(0);
  const [wp, setWp] = useState(defaultWorkplaceId ?? workplaces[0]?.id ?? "wp_main");
  const [assignees, setAssignees] = useState<{ id: string; fullName: string }[]>(() =>
    employeeId && employeeName ? [{ id: employeeId, fullName: employeeName }] : [],
  );
  const [addOpen, setAddOpen] = useState(false);
  const [note, setNote] = useState("");
  const [tag, setTag] = useState("");
  const [notifyOnPublish, setNotifyOnPublish] = useState(true);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [timeOverrides, setTimeOverrides] = useState<Record<string, { from: string; to: string }>>({});

  const durationLabel = useMemo(() => formatDuration(from, to, allDay), [from, to, allDay]);
  const breakPreview = useMemo(() => {
    if (allDay || !from || !to) return null;
    const startMinutes = toMin(from);
    let endMinutes = toMin(to);
    if (endMinutes <= startMinutes) endMinutes += 24 * 60;
    const industry = workplaceIndustryById(breakRules?.industryId);
    const onlyOne = assignees.length === 1 ? teamMembers.find((m) => m.id === assignees[0]!.id) : undefined;
    const person =
      onlyOne ?? (employeeId && assignees.length === 1 ? { instrumentConfirmation, arrangementChanges } : undefined);
    const confirmation = person ? breakConfirmationOnDate(person.instrumentConfirmation, person.arrangementChanges, date) : null;
    const plan = planAwardBreaks({
      shiftMinutes: endMinutes - startMinutes,
      assigned: assignees.length > 0,
      confirmation,
      onDate: date,
      workplaceIndustry: industry,
      unpaidMealMinutes: breakRules?.unpaidMealMinutes,
    });
    return { plan, startMinutes, industry, multiple: assignees.length > 1, shiftMinutes: endMinutes - startMinutes };
  }, [allDay, arrangementChanges, assignees, breakRules, date, employeeId, from, instrumentConfirmation, teamMembers, to]);
  const repeatWeek = useMemo(() => (date ? weekDates(date) : []), [date]);
  const repeatDays = repeatWeek.filter((day) => selectedDates.includes(day));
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
  const openPeople = draftPeople.filter((person) => person.group !== "unavailable").length;
  const talentHref = useMemo(() => {
    const params = new URLSearchParams({ q: role, day: weekdayOf(date) });
    return `/employer/talent-pool?${params.toString()}`;
  }, [date, role]);

  const availableToAdd = teamMembers.filter((m) => !assignees.some((a) => a.id === m.id));

  function resetAndClose() {
    onOpenChange(false);
  }

  function changeDate(next: string) {
    setDate(next);
    if (!next) return;
    const week = weekDates(next);
    setSelectedDates((current) => {
      const kept = current.filter((day) => week.includes(day));
      return kept.includes(next) ? kept : [next, ...kept];
    });
  }

  function toggleRepeat() {
    if (!repeatOpen && date) {
      setSelectedDates((days) => {
        const inWeek = days.filter((day) => repeatWeek.includes(day));
        return inWeek.length ? inWeek : [date];
      });
    }
    setRepeatOpen((open) => !open);
  }

  function toggleRepeatDay(day: string) {
    setSelectedDates((current) => {
      if (current.includes(day)) {
        if (current.length === 1) return current;
        setTimeOverrides((times) => {
          const next = { ...times };
          delete next[day];
          return next;
        });
        return current.filter((item) => item !== day);
      }
      return [...current, day];
    });
  }

  function persist(mode: "draft" | "publish") {
    const days = repeatOpen ? repeatDays : date ? [date] : [];
    if (!days.length) {
      toast.error("Choose a date for the shift.");
      return;
    }
    const entries = [...days].sort().map((day) => {
      const times = repeatOpen && days.length > 1 ? (timeOverrides[day] ?? { from, to }) : { from, to };
      const startMinutes = allDay ? 0 : toMin(times.from);
      let endMinutes = allDay ? 24 * 60 - 1 : toMin(times.to);
      if (!allDay && endMinutes <= startMinutes) endMinutes += 24 * 60;
      return { date: day, startMinutes, endMinutes };
    });
    start(async () => {
      const primary = assignees[0];
      const created: string[] = [];
      let outsideAvailability = false;
      let failed = false;
      for (const entry of entries) {
        const res = await createShift({
          workplaceId: wp,
          workplaceLabel: workplaces.find((w) => w.id === wp)?.label ?? "",
          roleTitle: role,
          date: entry.date,
          startMinutes: entry.startMinutes,
          endMinutes: entry.endMinutes,
          requiredHeadcount: 1,
          requiredSkills: [],
          employeeId: primary?.id,
        });
        if (!res.ok) {
          failed = true;
          toast.error(created.length ? `${res.error} ${created.length} other shift${created.length === 1 ? "" : "s"} saved.` : res.error);
          if (!created.length) return;
          break;
        }
        if (res.data?.shiftId) created.push(res.data.shiftId);
        if (res.data?.outsideAvailability) outsideAvailability = true;
        if (mode === "publish" && res.data?.shiftId) {
          const pub = await setShiftStatus(res.data.shiftId, "published");
          if (!pub.ok) {
            failed = true;
            toast.error(created.length > 1 ? `${pub.error} ${created.length - 1} other shift${created.length - 1 === 1 ? "" : "s"} saved.` : pub.error);
            break;
          }
        }
      }
      if (!created.length) return;
      const shiftId = created[0];
      if (!failed && created.length > 1) {
        toast.success(mode === "publish" ? `${created.length} shifts published.` : `${created.length} drafts saved.`);
      } else if (!failed && mode === "publish") {
        toast.success(notifyOnPublish ? "Shift published and team notified where applicable." : "Shift published.");
      } else if (!failed && outsideAvailability) {
        toast.success("Draft saved — worker notified to confirm (outside their availability)");
      } else if (!failed && primary) {
        toast.success(`Draft saved and proposed to ${primary.fullName}`);
      } else if (!failed) {
        toast.success("Shift saved as draft");
      }
      resetAndClose();
      const week = weekMonday || entries[0]?.date || date;
      const params = new URLSearchParams();
      if (week) params.set("week", week);
      params.set("date", entries[0]?.date || date);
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
                  {lockedToEmployee ? null : (
                    <DraftPeople
                      locked={false}
                      people={draftPeople}
                      openPeople={openPeople}
                      talentHref={canSearchTalent && openPeople === 0 ? talentHref : undefined}
                      onChoose={(person) => {
                        setAssignees([{ id: person.employeeId, fullName: person.name }]);
                        setAddOpen(false);
                      }}
                    />
                  )}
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
                          <option key={r} value={r} style={menuOptionStyle}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="w-40 space-y-1.5 text-sm">
                      <span className="font-medium">Colour</span>
                      <Select value={String(roleColor)} onChange={(e) => setRoleColor(Number(e.target.value))} aria-label="Job colour">
                        {ROLE_COLORS.map((c, i) => (
                          <option key={c.hex} value={i} style={menuOptionStyle}>
                            {c.label}
                          </option>
                        ))}
                      </Select>
                    </label>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-border bg-surface-subtle px-3 py-2 text-sm">
                    <span className="text-muted-foreground">Job details</span>
                    <label className="sr-only" htmlFor="wf-wp-sheet">
                      Workplace
                    </label>
                    <select
                      id="wf-wp-sheet"
                      className="max-w-[14rem] cursor-pointer truncate rounded border-0 bg-transparent text-sm text-foreground outline-none"
                      value={wp}
                      onChange={(e) => setWp(e.target.value)}
                    >
                      {workplaces.map((w) => (
                        <option key={w.id} value={w.id} style={menuOptionStyle}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-end gap-4">
                  <label className="min-w-[16rem] flex-1 space-y-1.5 text-sm">
                    <span className="font-medium text-foreground">Date</span>
                    <Input type="date" value={date} onChange={(e) => changeDate(e.target.value)} />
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

                {breakPreview ? <BreakPreview {...breakPreview} /> : null}

                <div className="space-y-3 text-sm">
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <button
                    type="button"
                    className={cn("inline-flex items-center gap-1.5 font-medium text-primary hover:underline", repeatOpen && "underline")}
                    aria-expanded={repeatOpen}
                    onClick={toggleRepeat}
                  >
                    <Repeat2 className="size-4" aria-hidden />
                    Repeating shift
                  </button>
                  </div>
                  {repeatOpen ? (
                    <div className="space-y-3 rounded-md border border-border bg-surface-subtle p-3">
                      <div className="flex flex-wrap gap-2" role="group" aria-label="Days for this shift">
                        {repeatWeek.map((day) => {
                          const on = repeatDays.includes(day);
                          return (
                            <button
                              key={day}
                              type="button"
                              aria-pressed={on}
                              onClick={() => toggleRepeatDay(day)}
                              className={cn(
                                "rounded-md border px-2.5 py-1.5 text-sm",
                                on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-foreground hover:border-border-strong",
                              )}
                            >
                              {formatDayButton(day)}
                            </button>
                          );
                        })}
                      </div>
                      {repeatDays.length > 1 && !allDay ? (
                        <div className="space-y-2">
                          <p className="text-xs text-muted-foreground">Each day uses the start and finish above. Change a day here if that day needs a different time.</p>
                          {[...repeatDays].sort().map((day) => {
                            const times = timeOverrides[day] ?? { from, to };
                            return (
                              <div key={day} className="flex flex-wrap items-end gap-3">
                                <span className="w-28 pb-2 text-sm font-medium">{formatDayButton(day)}</span>
                                <label className="space-y-1 text-sm">
                                  <span className="font-medium">Start</span>
                                  <Input
                                    type="time"
                                    aria-label={`Start for ${formatDayButton(day)}`}
                                    value={times.from}
                                    onChange={(e) => setTimeOverrides((current) => ({ ...current, [day]: { from: e.target.value, to: times.to } }))}
                                    className="w-[8.5rem]"
                                  />
                                </label>
                                <label className="space-y-1 text-sm">
                                  <span className="font-medium">End</span>
                                  <Input
                                    type="time"
                                    aria-label={`End for ${formatDayButton(day)}`}
                                    value={times.to}
                                    onChange={(e) => setTimeOverrides((current) => ({ ...current, [day]: { from: times.from, to: e.target.value } }))}
                                    className="w-[8.5rem]"
                                  />
                                </label>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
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
                    <option value="" style={menuOptionStyle}>Select</option>
                    {TAG_OPTIONS.map((t) => (
                      <option key={t} value={t} style={menuOptionStyle}>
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

function clockLabel(totalMinutes: number) {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(mm).padStart(2, "0")}${suffix}`;
}

function hoursLabel(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Live break plan for the hours entered, from the workplace's industry award. */
function BreakPreview({
  plan,
  startMinutes,
  industry,
  multiple,
  shiftMinutes,
}: {
  shiftMinutes: number;
  plan: ReturnType<typeof planAwardBreaks>;
  startMinutes: number;
  industry: ReturnType<typeof workplaceIndustryById>;
  multiple: boolean;
}) {
  if (!plan.awardId) {
    return (
      <div className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground" data-testid="break-preview">
        <p className="font-medium text-foreground">Breaks</p>
        <p>
          {industry && !industry.awardId
            ? "This workspace's industry has no award break table here, so no breaks are added automatically."
            : "Choose this workspace's industry (Retail, Hospitality or Restaurants) in Teams → Workspaces, and breaks will be added automatically from that award."}
        </p>
      </div>
    );
  }
  if (!plan.complete) {
    return (
      <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="break-preview" role="alert">
        <p className="font-medium">Breaks</p>
        <p>{plan.exception}</p>
      </div>
    );
  }
  return (
    <div className="rounded-md border border-border bg-surface-subtle p-3 text-sm" data-testid="break-preview">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium text-foreground">Breaks · added automatically</p>
        <p className="text-xs text-muted-foreground">{plan.awardLabel}</p>
      </div>
      {plan.breaks.length ? (
        <ul className="mt-2 space-y-1">
          {plan.breaks.map((b) => (
            <li key={`${b.kind}-${b.startOffsetMinutes}`} className="flex flex-wrap gap-x-2 tabular-nums">
              <span className="w-36 shrink-0">
                {clockLabel(startMinutes + b.startOffsetMinutes)} – {clockLabel(startMinutes + b.startOffsetMinutes + b.durationMinutes)}
              </span>
              <span>
                {b.durationMinutes} min {b.kind === "meal" ? "meal break" : "rest break"} ·{" "}
                <span className={b.paid ? "text-foreground" : "font-medium text-foreground"}>{b.paid ? "paid" : "unpaid"}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-muted-foreground">No break needed for a shift this short.</p>
      )}
      <p className="mt-2 text-muted-foreground">
        Paid hours: <span className="font-semibold tabular-nums text-foreground">{hoursLabel(shiftMinutes - plan.unpaidMinutes)}</span>
        {plan.unpaidMinutes ? ` (${plan.unpaidMinutes} min unpaid meal taken out)` : ""}
      </p>
      {multiple ? (
        <p className="mt-2 text-xs text-muted-foreground">Anyone with their own confirmed award arrangement gets their own plan when the shift is saved.</p>
      ) : null}
    </div>
  );
}
