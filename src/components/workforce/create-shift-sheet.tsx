"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  CircleHelp,
  Coffee,
  EyeOff,
  Globe,
  Paperclip,
  Pencil,
  Plus,
  Repeat2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Sheet, SheetContent } from "@/components/ui/overlay";
import { Checkbox, Switch } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { createShift, setShiftStatus } from "@/server/actions/workforce";

const ROLE_OPTIONS = [
  "Store Manager",
  "Retail Team Member",
  "Shift Supervisor",
  "Café Attendant",
  "Warehouse Associate",
] as const;

const TAG_OPTIONS = ["Opening", "Closing", "Training", "Busy period", "Cover"] as const;

const ROLE_COLORS = ["#e11d48", "#2563eb", "#059669", "#d97706", "#7c3aed", "#0891b2"] as const;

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
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
}

function formatBreakLabel(minutes: number) {
  if (minutes <= 0) return "No breaks";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  return `1 Unpaid break ${time}`;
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
  teamMembers = [],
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
  teamMembers?: { id: string; fullName: string; roleTitle: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [tab, setTab] = useState<TabId>("details");
  const [date, setDate] = useState(defaultDate || weekMonday);
  const [allDay, setAllDay] = useState(false);
  const [from, setFrom] = useState(defaultStart);
  const [to, setTo] = useState(defaultEnd);
  const [breakMinutes, setBreakMinutes] = useState(30);
  const [editingBreaks, setEditingBreaks] = useState(false);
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
  const qualifiedCount = teamMembers.length || (assignees.length ? 1 : 0);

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
    const endMinutes = allDay ? 24 * 60 - 1 : toMin(to);
    if (!allDay && endMinutes <= startMinutes) {
      toast.error("End time must be after start time.");
      return;
    }
    start(async () => {
      const primary = assignees[0];
      const res = await createShift({
        workplaceId: wp,
        workplaceLabel: workplaces.find((w) => w.id === wp)?.label ?? "",
        roleTitle: role,
        date,
        startMinutes,
        endMinutes,
        requiredHeadcount: Math.max(1, assignees.length || 1),
        requiredSkills: ["Customer service"],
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
      router.replace(`/employer/roster?${params.toString()}`);
      router.refresh();
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent title={formatHeaderDate(date)} className="max-w-xl">
        <div className="flex min-h-full flex-col">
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

          <div className="flex-1 px-5 py-4">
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
                      <Input type="time" value={from} onChange={(e) => setFrom(e.target.value)} className="w-[7.5rem]" />
                    </label>
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">End</span>
                      <Input type="time" value={to} onChange={(e) => setTo(e.target.value)} className="w-[7.5rem]" />
                    </label>
                    <p className="pb-2 text-sm font-semibold tabular-nums text-foreground">{durationLabel}</p>
                  </div>
                ) : (
                  <p className="text-sm font-semibold tabular-nums text-foreground">{durationLabel}</p>
                )}

                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-subtle px-3 py-2.5 text-sm">
                  <Coffee className="size-4 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 text-foreground">{formatBreakLabel(breakMinutes)}</span>
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => setEditingBreaks((v) => !v)}>
                    Edit breaks
                  </button>
                </div>
                {editingBreaks ? (
                  <label className="flex items-center gap-2 text-sm">
                    <span className="text-muted-foreground">Unpaid break (minutes)</span>
                    <Input
                      type="number"
                      min={0}
                      max={180}
                      value={breakMinutes}
                      onChange={(e) => setBreakMinutes(Math.max(0, Number(e.target.value) || 0))}
                      className="w-24"
                    />
                  </label>
                ) : null}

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
                    <button
                      type="button"
                      className="mt-6 size-8 shrink-0 rounded-full border border-border"
                      style={{ backgroundColor: ROLE_COLORS[roleColor % ROLE_COLORS.length] }}
                      aria-label="Change job colour"
                      onClick={() => setRoleColor((c) => (c + 1) % ROLE_COLORS.length)}
                    />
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
                  <p className="text-sm font-medium">Users</p>
                  <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-2 py-1.5">
                    {assignees.map((a) => (
                      <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-surface-subtle px-2.5 py-1 text-sm">
                        {a.fullName}
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-foreground"
                          aria-label={`Remove ${a.fullName}`}
                          onClick={() => setAssignees((prev) => prev.filter((x) => x.id !== a.id))}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-primary hover:bg-primary-soft/40" onClick={() => setAddOpen((v) => !v)}>
                      <Plus className="size-3.5" aria-hidden />
                      Add users
                    </button>
                    <button
                      type="button"
                      className="ml-auto rounded-md p-1.5 text-muted-foreground hover:bg-surface-subtle hover:text-danger-fg"
                      aria-label="Clear users"
                      onClick={() => setAssignees([])}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  {addOpen ? (
                    <ul className="max-h-40 overflow-y-auto rounded-md border border-border bg-surface text-sm">
                      {availableToAdd.length ? (
                        availableToAdd.map((m) => (
                          <li key={m.id}>
                            <button
                              type="button"
                              className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-surface-subtle"
                              onClick={() => {
                                setAssignees((prev) => [...prev, { id: m.id, fullName: m.fullName }]);
                                setAddOpen(false);
                              }}
                            >
                              <span>{m.fullName}</span>
                              <span className="text-muted-foreground">{m.roleTitle}</span>
                            </button>
                          </li>
                        ))
                      ) : (
                        <li className="px-3 py-2 text-muted-foreground">No more team members to add for this location.</li>
                      )}
                    </ul>
                  ) : null}
                  <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                    <EyeOff className="size-3.5" aria-hidden />
                    <span>
                      <span className="font-semibold text-foreground">{qualifiedCount} users</span> are qualified for this shift
                    </span>
                    <button type="button" className="font-medium text-primary hover:underline" onClick={() => toast.message("Qualification filters open from My Team → Availability.")}>
                      Edit
                    </button>
                  </p>
                  {availabilitySummary ? <p className="text-xs text-muted-foreground">Submitted availability: {availabilitySummary}</p> : null}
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
            <Button
              type="button"
              variant="secondary"
              className="ml-auto gap-1.5"
              onClick={() => toast.message("Use Templates on the schedule toolbar to save a week pattern after publishing.")}
            >
              <CheckCircle2 className="size-4" aria-hidden />
              Save as template
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
