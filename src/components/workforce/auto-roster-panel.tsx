"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarCog, Copy, Plus, Sparkles, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Switch } from "@/components/ui/primitives";
import { ConfirmDialog, Sheet, SheetContent } from "@/components/ui/overlay";
import { AUTO_ROSTER_WEEKDAYS, dayName, emptyStaffingPlan, type AutoRosterResult, type StaffingPlan } from "@/lib/workforce/auto-roster";
import type { OpenShiftFill, OpenShiftGap } from "@/lib/workforce/fill-open-shifts";
import type { Weekday } from "@/lib/domain/types";
import { hoursLabel } from "@/lib/workforce/break-totals";
import { applyAutoRoster, clearDraftRosterWeek, previewAutoRoster, publishRosterWeek, saveStaffingPlan } from "@/server/actions/workforce";

const toTime = (m: number | null | undefined) => (m == null ? "" : `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
const fromTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const toTimeEnd = (m: number | null | undefined) => (m === 1440 ? "23:59" : toTime(m));
const fromTimeEnd = (t: string) => (t === "23:59" ? 1440 : fromTime(t));

function clock(m: number) {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

function dateLabel(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

type Preview = AutoRosterResult & { workplaceLabel: string; planReady: boolean; fills: OpenShiftFill[]; gaps: OpenShiftGap[] };

export function AutoRosterPanel({
  weekMonday,
  workplaceId,
  workplaceLabel,
  initialPlan,
  draftCount,
  openPlaces = 0,
  canEdit,
  canPublish,
}: {
  weekMonday: string;
  workplaceId?: string;
  workplaceLabel: string;
  initialPlan: StaffingPlan | null;
  draftCount: number;
  /** Places still open on shifts already in this week. */
  openPlaces?: number;
  canEdit: boolean;
  canPublish: boolean;
}) {
  const router = useRouter();
  const [plan, setPlan] = useState<StaffingPlan>(initialPlan ?? emptyStaffingPlan());
  const [needsOpen, setNeedsOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, start] = useTransition();
  const openDays = AUTO_ROSTER_WEEKDAYS.filter((d) => plan.days[d].open != null);
  // An open day with no times added still needs one person for its opening hours.
  const planReady = openDays.length > 0;

  function build() {
    start(async () => {
      const res = await previewAutoRoster({ weekMonday, workplaceId });
      if (!res.ok) toast.error(res.error);
      else if (res.data) setPreview(res.data);
    });
  }

  return (
    <section className="mb-4 rounded-lg border border-border bg-surface p-4" data-testid="auto-roster-panel">
      <div className="flex flex-wrap items-center gap-3">
        <Sparkles className="size-5 text-intelligence-solid" aria-hidden />
        <div className="min-w-[14rem] flex-1">
          <h2 className="text-base font-semibold">Auto-roster</h2>
          <p className="text-sm text-muted-foreground">
            {[
              openPlaces ? `${openPlaces} open place${openPlaces === 1 ? "" : "s"} on this week's shifts to fill` : null,
              planReady
                ? `staff needed is set for ${openDays.length} day${openDays.length === 1 ? "" : "s"} · shifts ${hoursLabel(plan.minShiftMinutes)}–${hoursLabel(plan.maxShiftMinutes)}`
                : openPlaces
                  ? null
                  : "Add shifts, or set your opening hours and how many people you need, then build the week automatically",
            ]
              .filter(Boolean)
              .join(" · ")}
            .
          </p>
        </div>
        {canEdit ? (
          <Button size="sm" variant="secondary" onClick={() => setNeedsOpen(true)}>
            <CalendarCog className="size-4" aria-hidden />
            Staff needed
          </Button>
        ) : null}
        {canEdit ? (
          <Button size="sm" variant="intelligence" disabled={pending || (!planReady && !openPlaces)} onClick={build}>
            <Sparkles className="size-4" aria-hidden />
            {pending && !preview ? "Building…" : !planReady && openPlaces ? `Fill ${openPlaces} open place${openPlaces === 1 ? "" : "s"}` : "Build this week"}
          </Button>
        ) : null}
        {canPublish && draftCount > 0 ? (
          <PublishWeekButton weekMonday={weekMonday} workplaceId={workplaceId} draftCount={draftCount} onDone={() => router.refresh()} />
        ) : null}
        {canEdit && draftCount > 0 ? (
          <ConfirmDialog
            trigger={
              <Button size="sm" variant="ghost">
                <Trash2 className="size-4" aria-hidden />
                Clear drafts
              </Button>
            }
            title="Remove this week's unpublished shifts?"
            description={`All ${draftCount} draft shift${draftCount === 1 ? "" : "s"} at ${workplaceLabel} this week will be removed, including ones you added by hand. Published shifts stay. Staff haven't been told about drafts, so nobody is notified.`}
            confirmLabel="Remove drafts"
            destructive
            onConfirm={async () => {
              const res = await clearDraftRosterWeek({ weekMonday, workplaceId });
              if (res.ok) {
                toast.success(`Removed ${(res.data?.removed ?? 0)} draft shift${(res.data?.removed ?? 0) === 1 ? "" : "s"}`);
                setPreview(null);
                router.refresh();
              } else toast.error(res.error);
            }}
          />
        ) : null}
      </div>

      {preview ? (
        <PreviewView
          preview={preview}
          pending={pending}
          onCancel={() => setPreview(null)}
          onApply={() =>
            start(async () => {
              const res = await applyAutoRoster({ weekMonday, workplaceId });
              if (res.ok) {
                const filled = res.data?.filled ?? 0;
                const created = res.data?.created ?? 0;
                toast.success(
                  [filled ? `Put ${filled} ${filled === 1 ? "person" : "people"} on your open shifts` : null, created ? `added ${created} draft shifts` : null].filter(Boolean).join(" and ") +
                    ". Check them, then publish.",
                );
                setPreview(null);
                router.refresh();
              } else toast.error(res.error);
            })
          }
        />
      ) : null}

      <Sheet open={needsOpen} onOpenChange={setNeedsOpen}>
        <SheetContent
          title="Staff needed"
          description={`${workplaceLabel}: opening hours and how many people you need. Where two times overlap, the higher number is used.`}
          side="right"
          className="sm:max-w-2xl"
        >
          <NeedsEditor
            plan={plan}
            onSave={(next) =>
              new Promise<void>((resolve) =>
                start(async () => {
                  const res = await saveStaffingPlan({ workplaceId, plan: next });
                  if (res.ok) {
                    setPlan({ ...next, updatedAt: (res.data?.savedAt ?? new Date().toISOString()) });
                    toast.success("Staff needed saved");
                    setNeedsOpen(false);
                    router.refresh();
                  } else toast.error(res.error);
                  resolve();
                }),
              )
            }
            pending={pending}
          />
        </SheetContent>
      </Sheet>
    </section>
  );
}

function PublishWeekButton({ weekMonday, workplaceId, draftCount, onDone }: { weekMonday: string; workplaceId?: string; draftCount: number; onDone: () => void }) {
  return (
    <ConfirmDialog
      trigger={<Button size="sm">Publish week ({draftCount})</Button>}
      title="Publish this week's roster?"
      description={`${draftCount} draft shift${draftCount === 1 ? "" : "s"} will be published. Each person rostered gets one notification and can accept their shifts.`}
      confirmLabel="Publish"
      onConfirm={async () => {
        const res = await publishRosterWeek({ weekMonday, workplaceId });
        if (res.ok) {
          toast.success(`Published ${(res.data?.published ?? 0)} shifts · ${(res.data?.notified ?? 0)} people notified`);
          onDone();
        } else toast.error(res.error);
      }}
    />
  );
}

function PreviewView({ preview, pending, onApply, onCancel }: { preview: Preview; pending: boolean; onApply: () => void; onCancel: () => void }) {
  const byDay = useMemo(() => {
    const map = new Map<string, Preview["shifts"]>();
    for (const s of preview.shifts) map.set(s.date, [...(map.get(s.date) ?? []), s]);
    return [...map.entries()];
  }, [preview.shifts]);
  const short = preview.people.filter((p) => p.shortMinutes > 0);
  const coverPct = preview.totals.neededPersonMinutes ? Math.round((preview.totals.coveredPersonMinutes / preview.totals.neededPersonMinutes) * 100) : 100;
  const paidTotal = preview.shifts.reduce((t, s) => t + s.paidMinutes, 0);

  return (
    <div className="mt-4 space-y-4 border-t border-border pt-4" data-testid="auto-roster-preview">
      {preview.fills.length || preview.gaps.length ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Your open shifts</p>
          {preview.fills.length ? (
            <ul className="divide-y divide-border rounded-xl border border-border text-sm">
              {preview.fills.map((f) => (
                <li key={`${f.shiftId}-${f.employeeId}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 tabular-nums">
                  <span className="w-44 truncate font-medium">{f.name}</span>
                  <span className="w-56">
                    {new Date(f.startsAt).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: f.timezone })} ·{" "}
                    {new Date(f.startsAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: f.timezone })}–
                    {new Date(f.endsAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: f.timezone })}
                  </span>
                  <span className="text-muted-foreground">{f.roleTitle}</span>
                  <span className={f.basis === "available" ? "ml-auto text-xs font-medium text-positive-fg" : "ml-auto text-xs font-medium text-warning-fg"}>
                    {f.basis === "available" ? "Available" : "Availability not set · they can accept or decline"}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {preview.gaps.length ? (
            <div className="rounded-xl border border-warning-fg/30 bg-warning-bg p-3 text-sm text-warning-fg" role="alert">
              <p className="flex items-center gap-2 font-medium">
                <AlertTriangle className="size-4" aria-hidden /> Still open
              </p>
              <ul className="mt-1 space-y-0.5">
                {preview.gaps.slice(0, 10).map((g) => (
                  <li key={g.shiftId} className="tabular-nums">
                    {new Date(g.startsAt).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: g.timezone })} ·{" "}
                    {g.roleTitle} · {g.missing} more needed · {g.why}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {preview.planReady ? (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="New shifts" value={String(preview.shifts.length)} />
        <Stat label="Staff needed covered" value={`${coverPct}%`} tone={coverPct < 100 ? "warning" : undefined} />
        <Stat label="Paid hours added" value={hoursLabel(paidTotal)} />
        <Stat label="Below minimum hours" value={String(short.length)} tone={short.length ? "warning" : undefined} />
      </div>
      ) : null}

      {preview.uncovered.length ? (
        <div className="rounded-md border border-warning-fg/30 bg-warning-bg p-3 text-sm text-warning-fg" role="alert">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4" aria-hidden /> Not enough people free for these times
          </p>
          <ul className="mt-1 space-y-0.5">
            {preview.uncovered.slice(0, 12).map((u, i) => (
              <li key={i} className="tabular-nums">
                {dateLabel(u.date)} · {clock(u.startMinutes)}–{clock(u.endMinutes)} · {u.missing} more {u.missing === 1 ? "person" : "people"}
              </li>
            ))}
            {preview.uncovered.length > 12 ? <li>…and {preview.uncovered.length - 12} more</li> : null}
          </ul>
        </div>
      ) : null}

      {short.length ? (
        <div className="rounded-md border border-warning-fg/30 bg-warning-bg p-3 text-sm text-warning-fg">
          <p className="flex items-center gap-2 font-medium">
            <Users className="size-4" aria-hidden /> Below their minimum weekly hours
          </p>
          <p className="mt-0.5">They aren&apos;t free on enough open days, or shifts can&apos;t be long enough. Check their availability or the longest shift length.</p>
          <ul className="mt-1 space-y-0.5 tabular-nums">
            {short.slice(0, 15).map((p) => (
              <li key={p.id}>
                {p.name}: {hoursLabel(p.existingPaidMinutes + p.addedPaidMinutes)} of {p.minWeeklyHours}h minimum · {hoursLabel(p.shortMinutes)} short
                {p.daysAvailable === 0 ? " · not free any open day" : ""}
              </li>
            ))}
            {short.length > 15 ? <li>…and {short.length - 15} more</li> : null}
          </ul>
        </div>
      ) : null}

      {!preview.planReady ? null : byDay.length ? (
        <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
          {byDay.map(([date, shifts]) => (
            <div key={date}>
              <p className="mb-1 text-sm font-semibold">
                {dateLabel(date)} · {shifts.length} shift{shifts.length === 1 ? "" : "s"}
              </p>
              <ul className="divide-y divide-border rounded-md border border-border text-sm">
                {shifts.map((s, i) => (
                  <li key={`${s.employeeId}-${i}`} className="flex flex-wrap items-center gap-x-3 px-3 py-1.5 tabular-nums">
                    <span className="w-44 truncate font-medium">{s.name}</span>
                    <span className="w-32">
                      {clock(s.startMinutes)} – {clock(s.endMinutes)}
                    </span>
                    <span className="text-muted-foreground">
                      {hoursLabel(s.paidMinutes)} paid{s.unpaidMinutes ? ` · ${s.unpaidMinutes} min unpaid break` : ""}
                    </span>
                    {s.forHours ? <span className="ml-auto text-xs font-medium text-intelligence-text">To reach their minimum hours</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No new shifts: the week is already covered, or nobody is free for the times still needed.</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending || (!preview.shifts.length && !preview.fills.length)} onClick={onApply}>
          {pending
            ? "Adding…"
            : [preview.fills.length ? `Put ${preview.fills.length} ${preview.fills.length === 1 ? "person" : "people"} on shifts` : null, preview.shifts.length ? `add ${preview.shifts.length} shifts` : null]
                .filter(Boolean)
                .join(" and ") || "Nothing to add"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={pending}>
          Close
        </Button>
        <p className="w-full text-xs text-muted-foreground">
          Drafts aren&apos;t sent to staff until you press Publish week. People put on an already published shift get a notification to accept it. Change anyone on the roster. People without a minimum still get hours when the
          week needs them, up to their maximum. <Link className="underline" href="/employer/employees">Set minimum hours on each person</Link>.
        </p>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warning" }) {
  return (
    <div className={tone === "warning" ? "rounded-md bg-warning-bg px-3 py-2 text-warning-fg" : "rounded-md bg-surface-subtle px-3 py-2"}>
      <p className="text-xs">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function NeedsEditor({ plan, onSave, pending }: { plan: StaffingPlan; onSave: (next: StaffingPlan) => Promise<void>; pending: boolean }) {
  const [draft, setDraft] = useState<StaffingPlan>(() => structuredClone(plan));
  const setDay = (d: Weekday, fn: (day: StaffingPlan["days"][Weekday]) => StaffingPlan["days"][Weekday]) =>
    setDraft((p) => ({ ...p, days: { ...p.days, [d]: fn(p.days[d]) } }));

  const problems = useMemo(() => {
    const out: string[] = [];
    if (draft.maxShiftMinutes < draft.minShiftMinutes) out.push("The longest shift must be at least the shortest shift.");
    const cutoff = draft.cancelCutoffHours ?? 24;
    const approval = draft.weeklyApprovalHours ?? 38;
    if (!(cutoff >= 0 && cutoff <= 168)) out.push("Staff can cancel from 0 to 168 hours before a shift.");
    if (!(approval >= 1 && approval <= 80)) out.push("The approval line must be between 1 and 80 hours a week.");
    for (const d of AUTO_ROSTER_WEEKDAYS) {
      const day = draft.days[d];
      if (day.open == null || day.close == null) continue;
      if (day.close <= day.open) out.push(`${dayName(d)}: closing time must be after opening time.`);
      for (const n of day.needs) {
        if (n.end <= n.start) out.push(`${dayName(d)}: each time must finish after it starts.`);
        else if (n.start < day.open || n.end > day.close) out.push(`${dayName(d)}: ${clock(n.start)}–${clock(n.end)} is outside opening hours.`);
        if (!(n.people >= 1)) out.push(`${dayName(d)}: enter at least 1 person.`);
      }
    }
    return [...new Set(out)];
  }, [draft]);

  function copyFrom(d: Weekday, to: Weekday[]) {
    setDraft((p) => {
      const days = { ...p.days };
      for (const t of to) days[t] = structuredClone(p.days[d]);
      return { ...p, days };
    });
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-3">
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Shortest shift (hours)</span>
          <Input
            type="number"
            min={1}
            max={12}
            step={0.5}
            value={draft.minShiftMinutes / 60}
            onChange={(e) => setDraft((p) => ({ ...p, minShiftMinutes: Math.round(Number(e.target.value) * 60) || 0 }))}
          />
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Longest shift (hours)</span>
          <Input
            type="number"
            min={1}
            max={14}
            step={0.5}
            value={draft.maxShiftMinutes / 60}
            onChange={(e) => setDraft((p) => ({ ...p, maxShiftMinutes: Math.round(Number(e.target.value) * 60) || 0 }))}
          />
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Shift title</span>
          <Input value={draft.roleTitle} maxLength={80} onChange={(e) => setDraft((p) => ({ ...p, roleTitle: e.target.value }))} />
        </label>
        <p className="text-xs text-muted-foreground sm:col-span-3">Defaults are 3 to 8 hours. Change them to suit your workplace.</p>
      </div>

      <div className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Staff can cancel up to (hours before the shift)</span>
          <Input
            type="number"
            min={0}
            max={168}
            step={1}
            value={draft.cancelCutoffHours ?? 24}
            onChange={(e) => setDraft((p) => ({ ...p, cancelCutoffHours: Number(e.target.value) }))}
          />
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Needs your approval over (paid hours a week)</span>
          <Input
            type="number"
            min={1}
            max={80}
            step={0.5}
            value={draft.weeklyApprovalHours ?? 38}
            onChange={(e) => setDraft((p) => ({ ...p, weeklyApprovalHours: Number(e.target.value) }))}
          />
        </label>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          Defaults are 24 hours and 38 hours. Picking up a shift that goes past the approval line waits for you to confirm it, and the auto-roster
          stops there unless someone&apos;s maximum is set higher.
        </p>
      </div>

      {AUTO_ROSTER_WEEKDAYS.map((d) => {
        const day = draft.days[d];
        const open = day.open != null;
        return (
          <div key={d} className="space-y-2 rounded-md border border-border p-3" data-testid={`needs-${d}`}>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex w-32 items-center gap-2 text-sm font-semibold">
                <Switch
                  checked={open}
                  aria-label={`${dayName(d)} open`}
                  onCheckedChange={(on) => setDay(d, () => (on ? { open: 9 * 60, close: 17 * 60, needs: [] } : { open: null, close: null, needs: [] }))}
                />
                {dayName(d)}
              </label>
              {open ? (
                <>
                  <span className="text-sm text-muted-foreground">Open</span>
                  <Input type="time" className="w-[8.5rem]" value={toTime(day.open)} onChange={(e) => setDay(d, (x) => ({ ...x, open: fromTime(e.target.value) }))} />
                  <span className="text-sm text-muted-foreground">to</span>
                  <Input type="time" className="w-[8.5rem]" value={toTimeEnd(day.close)} onChange={(e) => setDay(d, (x) => ({ ...x, close: fromTimeEnd(e.target.value) }))} />
                  <Button
                    size="xs"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => copyFrom(d, AUTO_ROSTER_WEEKDAYS.filter((x) => x !== d))}
                    title="Copy this day to every other day"
                  >
                    <Copy aria-hidden /> Copy to all days
                  </Button>
                </>
              ) : (
                <span className="text-sm text-muted-foreground">Closed</span>
              )}
            </div>
            {open ? (
              <div className="space-y-2 pl-1">
                {!day.needs.length ? (
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">People needed all day</span>
                    <Input
                      type="number"
                      min={1}
                      max={200}
                      className="w-20"
                      value={1}
                      onChange={(e) => {
                        const people = Math.max(1, Math.min(200, Number(e.target.value) || 1));
                        if (people !== 1) setDay(d, (x) => ({ ...x, needs: [{ start: x.open ?? 540, end: x.close ?? 1020, people }] }));
                      }}
                    />
                    <span className="text-xs text-muted-foreground">for the whole opening hours. Use Add time for busier periods.</span>
                  </label>
                ) : null}
                {day.needs.map((n, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                    <Input
                      type="time"
                      className="w-[8.5rem]"
                      aria-label="From"
                      value={toTime(n.start)}
                      onChange={(e) => setDay(d, (x) => ({ ...x, needs: x.needs.map((y, j) => (j === i ? { ...y, start: fromTime(e.target.value) } : y)) }))}
                    />
                    <span className="text-muted-foreground">to</span>
                    <Input
                      type="time"
                      className="w-[8.5rem]"
                      aria-label="To"
                      value={toTimeEnd(n.end)}
                      onChange={(e) => setDay(d, (x) => ({ ...x, needs: x.needs.map((y, j) => (j === i ? { ...y, end: fromTimeEnd(e.target.value) } : y)) }))}
                    />
                    <Input
                      type="number"
                      min={1}
                      max={200}
                      className="w-20"
                      aria-label="People needed"
                      value={n.people}
                      onChange={(e) => setDay(d, (x) => ({ ...x, needs: x.needs.map((y, j) => (j === i ? { ...y, people: Math.round(Number(e.target.value)) } : y)) }))}
                    />
                    <span className="text-muted-foreground">{n.people === 1 ? "person" : "people"}</span>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Remove time"
                      onClick={() => setDay(d, (x) => ({ ...x, needs: x.needs.filter((_, j) => j !== i) }))}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </div>
                ))}
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() =>
                    setDay(d, (x) => {
                      const last = x.needs[x.needs.length - 1];
                      const start = last ? last.end : (x.open ?? 540);
                      const end = Math.min(x.close ?? 1020, start + 240);
                      return { ...x, needs: [...x.needs, { start: end > start ? start : (x.open ?? 540), end: end > start ? end : (x.close ?? 1020), people: 1 }] };
                    })
                  }
                >
                  <Plus aria-hidden /> Add time
                </Button>
              </div>
            ) : null}
          </div>
        );
      })}

      {problems.length ? (
        <ul className="space-y-0.5 text-sm text-danger" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      <div className="sticky bottom-0 flex gap-2 bg-surface py-2">
        <Button disabled={pending || problems.length > 0} onClick={() => void onSave(draft)}>
          {pending ? "Saving…" : "Save staff needed"}
        </Button>
      </div>
    </div>
  );
}
