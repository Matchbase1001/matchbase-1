"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import type { WeeklyAvailability } from "@/lib/domain/types";
import {
  chipTone,
  type ScheduleChip,
  type ScheduleEmployeeRow,
  type ScheduleWeekModel,
} from "@/lib/workforce/schedule-week";
import {
  assignmentOverlapMessage,
  isAllDayUnavailable,
  formatUnavailableWindow,
  placementConflict,
  retimedInterval,
  unavailableWindowsOnDate,
  unavailabilityConflict,
} from "@/lib/workforce/schedule-placement";
import { employerScheduleHref } from "@/lib/workforce/workplace-hrefs";
import { useOptionalScheduleSelection } from "@/components/workforce/schedule-selection";
import { moveDraftShift, swapDraftShifts } from "@/server/actions/schedule-draft";
import { readScheduleScroll, rememberCreateTrigger, saveScheduleScroll } from "@/components/workforce/schedule-create-focus";

function shortEmployment(label: string): string {
  const first = label.split(",")[0]?.trim().toLowerCase() ?? "";
  if (first === "part-time") return "PT";
  if (first === "full-time") return "FT";
  if (first === "casual") return "Casual";
  return label.split(",")[0]?.trim() || label;
}

function dayHeading(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d);
}

type PendingPlace = { employeeId: string; day: string; startsAt: string; endsAt: string };

type Hover =
  | { kind: "move"; employeeId: string; day: string; valid: boolean; reason: string | null }
  | { kind: "swap"; assignmentId: string; valid: boolean; reason: string | null };

function UnavailableMarks({ availability, date }: { availability?: WeeklyAvailability; date: string }) {
  const windows = unavailableWindowsOnDate(availability, date);
  if (!windows.length) return null;
  return (
    <div className="space-y-1">
      {windows.map((w) => (
        <div key={`${w.start}-${w.end}`} className="rounded-lg bg-[#fde8ee] px-2 py-1.5 text-[11px] leading-snug text-[#9f1239] dark:bg-[#3a2430] dark:text-[#f9a8b8]">
          <span className="flex items-center gap-1 font-medium">
            <Clock className="size-3 shrink-0" aria-hidden />
            Unavailable
          </span>
          <span className="block pl-4">{formatUnavailableWindow(w)}</span>
        </div>
      ))}
    </div>
  );
}

function placeChips(model: ScheduleWeekModel, pending: Record<string, PendingPlace>) {
  const map = new Map<string, ScheduleChip[]>();
  for (const row of model.employees) {
    for (const day of model.dayColumns) map.set(`${row.id}:${day}`, []);
  }
  for (const row of model.employees) {
    for (const [day, chips] of Object.entries(row.cells)) {
      for (const chip of chips) {
        const placed = chip.assignmentId ? pending[chip.assignmentId] : undefined;
        const employeeId = placed?.employeeId ?? chip.employeeId ?? row.id;
        const destDay = placed?.day ?? chip.day ?? day;
        const next: ScheduleChip = placed
          ? { ...chip, employeeId, day: destDay, startsAt: placed.startsAt, endsAt: placed.endsAt }
          : { ...chip, employeeId, day: destDay };
        const key = `${employeeId}:${destDay}`;
        const list = map.get(key);
        if (list) list.push(next);
      }
    }
  }
  for (const list of map.values()) list.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return map;
}

function ChipCard({
  chip,
  weekMonday,
  workplaceId,
  focused,
  draggable,
  dragging,
  swapHover,
  onArmDrag,
  suppressClickRef,
}: {
  chip: ScheduleChip;
  weekMonday: string;
  workplaceId?: string;
  focused?: boolean;
  draggable: boolean;
  dragging: boolean;
  swapHover: { valid: boolean; reason: string | null } | null;
  onArmDrag: (chip: ScheduleChip, event: ReactPointerEvent<HTMLButtonElement>) => void;
  suppressClickRef: { current: boolean };
}) {
  const router = useRouter();
  const selection = useOptionalScheduleSelection();
  const selected = selection?.isSelected(chip.shiftId) ?? false;
  const selecting = selection?.selectionMode ?? false;

  const className = cn(
    "block w-full rounded-md border px-1.5 py-1 text-left text-[11px] leading-snug transition-colors hover:border-primary",
    focused || selected ? "border-primary bg-primary-soft" : "border-border bg-surface",
    chip.hasGap && !focused && !selected && "border-danger/40",
    dragging && "pointer-events-none opacity-40",
    draggable && "cursor-grab touch-none active:cursor-grabbing",
    swapHover?.valid && "ring-2 ring-amber-500",
    swapHover && !swapHover.valid && "ring-2 ring-rose-500",
  );

  const body = (
    <>
      <span className="font-medium text-foreground">{chip.timeLabel}</span>
      <span className="block tabular-nums text-muted-foreground" data-testid="chip-paid-hours">
        {chip.paidLabel}
        {chip.unpaidBreakMinutes ? ` · ${chip.unpaidBreakMinutes}m unpaid` : ""}
        {chip.paidBreakMinutes ? ` · ${chip.paidBreakMinutes}m paid break` : ""}
      </span>
      <span className="mt-0.5 block truncate text-muted-foreground">
        {chip.roleAbbrev}
        {chip.siteAbbrev ? ` · ${chip.siteAbbrev}` : ""}
      </span>
      <Badge tone={chipTone(chip.status)} className="mt-1 max-w-full truncate px-1 py-0 text-[10px]">
        {chip.status.replaceAll("_", " ")}
      </Badge>
    </>
  );

  const href = employerScheduleHref({
    week: weekMonday,
    workplaceId,
    shiftId: chip.shiftId,
    assignmentId: chip.assignmentId,
    date: chip.day,
  });

  if (selecting && selection) {
    return (
      <button type="button" className={className} aria-pressed={selected} onClick={() => selection.toggle(chip.shiftId)}>
        {body}
      </button>
    );
  }

  if (!draggable) {
    return (
      <Link href={href} scroll={false} className={className} title={`${chip.roleTitle} · ${chip.workplaceLabel} · ${chip.status}`}>
        {body}
      </Link>
    );
  }

  return (
    <button
      type="button"
      data-shift-chip={chip.assignmentId}
      className={className}
      title={swapHover?.reason ?? `${chip.roleTitle} · ${chip.workplaceLabel} · drag to move`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        onArmDrag(chip, e);
      }}
      onClick={() => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        router.replace(href, { scroll: false });
      }}
    >
      {body}
    </button>
  );
}

export function ScheduleWeekGrid({
  model,
  weekMonday,
  workplaceId,
  focusShiftId,
  selectedDay,
  timeZone,
  canEdit = false,
  missing,
}: {
  /** Per day: times the Staff needed plan isn't covered, and open places on shifts. */
  missing?: import("@/lib/workforce/roster-gaps").DayCover[];
  model: ScheduleWeekModel;
  weekMonday: string;
  workplaceId?: string;
  focusShiftId?: string;
  selectedDay: string;
  timeZone: string;
  canEdit?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<ScheduleChip | null>(null);
  const pendingRef = useRef<Record<string, PendingPlace>>({});
  const savingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const arm = useRef<{ pointerId: number; x: number; y: number; chip: ScheduleChip; active: boolean } | null>(null);
  const hoverLive = useRef<Hover>(null);
  const chipsRef = useRef<ScheduleChip[]>([]);
  const actions = useRef({
    explainMove: (_chip: ScheduleChip, _employeeId: string, _day: string): string | null => null,
    explainSwap: (_source: ScheduleChip, _target: ScheduleChip): string | null => null,
    onMoveDrop: async (_employeeId: string, _day: string) => {},
    onSwapDrop: async (_target: ScheduleChip) => {},
  });
  const [pending, setPending] = useState<Record<string, PendingPlace>>({});
  const [dragId, setDragId] = useState<string | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; label: string } | null>(null);
  const activePending = (() => {
    let changed = false;
    const next = { ...pending };
    for (const [id, place] of Object.entries(pending)) {
      const row = model.employees.find((e) => e.id === place.employeeId);
      const chip = row?.cells[place.day]?.find((c) => c.assignmentId === id);
      if (chip && chip.employeeId === place.employeeId && chip.startsAt === place.startsAt) {
        delete next[id];
        changed = true;
      }
    }
    return changed ? next : pending;
  })();
  const placed = placeChips(model, activePending);

  useEffect(() => {
    const el = scrollerRef.current;
    const save = () => saveScheduleScroll(el?.scrollLeft ?? 0, window.scrollY);
    el?.addEventListener("scroll", save, { passive: true });
    window.addEventListener("scroll", save, { passive: true });
    return () => {
      el?.removeEventListener("scroll", save);
      window.removeEventListener("scroll", save);
    };
  }, []);

  useEffect(() => {
    function hitAt(x: number, y: number, sourceId: string | undefined) {
      for (const node of document.elementsFromPoint(x, y)) {
        if (!(node instanceof Element)) continue;
        const chipEl = node.closest("[data-shift-chip]");
        const chipId = chipEl instanceof HTMLElement ? chipEl.dataset.shiftChip : undefined;
        if (chipId && chipId !== sourceId) return { kind: "chip" as const, id: chipId };
        const cell = node.closest("[data-shift-cell]");
        const raw = cell instanceof HTMLElement ? cell.dataset.shiftCell : undefined;
        if (!raw) continue;
        const split = raw.indexOf("|");
        if (split <= 0) continue;
        return { kind: "cell" as const, employeeId: raw.slice(0, split), day: raw.slice(split + 1) };
      }
      return null;
    }

    function onMove(e: PointerEvent) {
      const session = arm.current;
      if (!session || e.pointerId !== session.pointerId) return;
      if (!session.active && Math.hypot(e.clientX - session.x, e.clientY - session.y) < 6) return;
      if (!session.active) {
        session.active = true;
        suppressClickRef.current = true;
        dragRef.current = session.chip;
        setDragId(session.chip.assignmentId ?? session.chip.shiftId);
      }
      setGhost({ x: e.clientX, y: e.clientY, label: `${session.chip.timeLabel}` });
      const hit = hitAt(e.clientX, e.clientY, session.chip.assignmentId);
      let next: Hover | null = null;
      if (hit?.kind === "chip") {
        const target = chipsRef.current.find((c) => c.assignmentId === hit.id);
        if (target) {
          const reason = actions.current.explainSwap(session.chip, target);
          next = { kind: "swap", assignmentId: hit.id, valid: !reason, reason };
        }
      } else if (hit?.kind === "cell") {
        const reason = actions.current.explainMove(session.chip, hit.employeeId, hit.day);
        const same = session.chip.employeeId === hit.employeeId && session.chip.day === hit.day;
        next = { kind: "move", employeeId: hit.employeeId, day: hit.day, valid: same || !reason, reason: same ? null : reason };
      }
      hoverLive.current = next;
      setHover(next);
      const scroller = scrollerRef.current;
      if (scroller) {
        const rect = scroller.getBoundingClientRect();
        if (e.clientX > rect.right - 56) scroller.scrollLeft += 18;
        else if (e.clientX < rect.left + 56) scroller.scrollLeft -= 18;
      }
      if (e.clientY > window.innerHeight - 28) window.scrollBy(0, 14);
      else if (e.clientY < 28) window.scrollBy(0, -14);
    }

    function onUp(e: PointerEvent) {
      const session = arm.current;
      if (!session || e.pointerId !== session.pointerId) return;
      const active = session.active;
      const landing = hoverLive.current;
      arm.current = null;
      hoverLive.current = null;
      setDragId(null);
      setGhost(null);
      setHover(null);
      if (!active) return;
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
      dragRef.current = session.chip;
      if (landing?.kind === "swap" && landing.valid) {
        const target = chipsRef.current.find((c) => c.assignmentId === landing.assignmentId);
        if (target) void actions.current.onSwapDrop(target);
      } else if (landing?.kind === "move" && landing.valid) {
        void actions.current.onMoveDrop(landing.employeeId, landing.day);
      } else if (landing && !landing.valid && landing.reason) {
        toast.error(landing.reason);
      }
      dragRef.current = null;
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  const spKey = sp.toString();
  useLayoutEffect(() => {
    const saved = readScheduleScroll();
    if (!saved) return;
    if (scrollerRef.current) scrollerRef.current.scrollLeft = saved.x;
    if (Math.abs(window.scrollY - saved.y) > 1) window.scrollTo(0, saved.y);
  }, [spKey]);

  function setDay(day: string) {
    const params = new URLSearchParams(sp.toString());
    params.set("date", day);
    params.set("week", weekMonday);
    saveScheduleScroll(scrollerRef.current?.scrollLeft ?? 0, window.scrollY);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function rowById(id: string) {
    return model.employees.find((e) => e.id === id);
  }

  function othersFor(employeeId: string, ignoreShiftIds: string[]) {
    const out: { startsAt: string; endsAt: string }[] = [];
    const seen = new Set<string>();
    for (const chips of placed.values()) {
      for (const chip of chips) {
        const key = chip.assignmentId ?? chip.shiftId;
        if (seen.has(key)) continue;
        seen.add(key);
        if (chip.employeeId === employeeId && !ignoreShiftIds.includes(chip.shiftId)) out.push(chip);
      }
    }
    return out;
  }

  function explainMove(chip: ScheduleChip, employeeId: string, day: string): string | null {
    if (chip.shiftStatus === "cancelled" || !chip.assignmentId) return "That shift can't be moved.";
    const row = rowById(employeeId);
    if (!row) return "That person isn't on this schedule.";
    if (chip.employeeId === employeeId && chip.day === day) return null;
    const next = retimedInterval(chip.startsAt, chip.endsAt, day, timeZone);
    return placementConflict({
      employeeName: row.fullName,
      availability: row.availability,
      startsAt: next.startsAt,
      endsAt: next.endsAt,
      timeZone,
      others: othersFor(employeeId, [chip.shiftId]),
    });
  }

  function explainSwap(source: ScheduleChip, target: ScheduleChip): string | null {
    if (source.assignmentId === target.assignmentId) return null;
    if (source.shiftStatus === "cancelled" || target.shiftStatus === "cancelled" || !source.assignmentId || !target.assignmentId) {
      return "That shift can't be swapped.";
    }
    const sourceRow = source.employeeId ? rowById(source.employeeId) : undefined;
    const targetRow = target.employeeId ? rowById(target.employeeId) : undefined;
    if (!sourceRow || !targetRow) return "That person isn't on this schedule.";
    const sourceNext = retimedInterval(source.startsAt, source.endsAt, target.day, timeZone);
    const targetNext = retimedInterval(target.startsAt, target.endsAt, source.day, timeZone);
    const sourceMsg = placementConflict({
      employeeName: targetRow.fullName,
      availability: targetRow.availability,
      startsAt: sourceNext.startsAt,
      endsAt: sourceNext.endsAt,
      timeZone,
      others: othersFor(targetRow.id, [source.shiftId, target.shiftId]),
    });
    if (sourceMsg) return sourceMsg;
    const targetMsg =
      unavailabilityConflict({
        employeeName: sourceRow.fullName,
        availability: sourceRow.availability,
        startsAt: targetNext.startsAt,
        endsAt: targetNext.endsAt,
        timeZone,
      }) ?? assignmentOverlapMessage(sourceRow.fullName, targetNext.startsAt, targetNext.endsAt, othersFor(sourceRow.id, [source.shiftId, target.shiftId]));
    if (targetMsg) return targetMsg;
    if (source.employeeId !== target.employeeId) return null;
    return assignmentOverlapMessage(sourceRow.fullName, sourceNext.startsAt, sourceNext.endsAt, [targetNext]);
  }

  function armDrag(chip: ScheduleChip, event: ReactPointerEvent<HTMLButtonElement>) {
    if (!canEdit || !chip.assignmentId || chip.shiftStatus === "cancelled") return;
    arm.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, chip, active: false };
  }

  async function onMoveDrop(employeeId: string, day: string) {
    const source = dragRef.current;
    setHover(null);
    if (!source?.assignmentId || savingRef.current) return;
    if (source.employeeId === employeeId && source.day === day) return;
    const reason = explainMove(source, employeeId, day);
    if (reason) {
      toast.error(reason);
      return;
    }
    const next = retimedInterval(source.startsAt, source.endsAt, day, timeZone);
    const prev = pendingRef.current;
    const updated = {
      ...prev,
      [source.assignmentId]: { employeeId, day, startsAt: next.startsAt, endsAt: next.endsAt },
    };
    pendingRef.current = updated;
    setPending(updated);
    savingRef.current = true;
    const res = await moveDraftShift({ assignmentId: source.assignmentId, toEmployeeId: employeeId, toDate: day });
    savingRef.current = false;
    if (!res.ok) {
      pendingRef.current = prev;
      setPending(prev);
      toast.error(res.error);
      return;
    }
    router.refresh();
  }

  async function onSwapDrop(target: ScheduleChip) {
    const source = dragRef.current;
    setHover(null);
    if (!source?.assignmentId || !target.assignmentId || source.assignmentId === target.assignmentId || savingRef.current) return;
    const reason = explainSwap(source, target);
    if (reason) {
      toast.error(reason);
      return;
    }
    const sourceNext = retimedInterval(source.startsAt, source.endsAt, target.day, timeZone);
    const targetNext = retimedInterval(target.startsAt, target.endsAt, source.day, timeZone);
    const prev = pendingRef.current;
    const updated = {
      ...prev,
      [source.assignmentId]: { employeeId: target.employeeId ?? source.employeeId!, day: target.day, startsAt: sourceNext.startsAt, endsAt: sourceNext.endsAt },
      [target.assignmentId]: { employeeId: source.employeeId ?? target.employeeId!, day: source.day, startsAt: targetNext.startsAt, endsAt: targetNext.endsAt },
    };
    pendingRef.current = updated;
    setPending(updated);
    savingRef.current = true;
    const res = await swapDraftShifts({ assignmentId: source.assignmentId, ontoAssignmentId: target.assignmentId });
    savingRef.current = false;
    if (!res.ok) {
      pendingRef.current = prev;
      setPending(prev);
      toast.error(res.error);
      return;
    }
    router.refresh();
  }

  useEffect(() => {
    pendingRef.current = activePending;
    chipsRef.current = [...placed.values()].flat();
    actions.current = { explainMove, explainSwap, onMoveDrop, onSwapDrop };
  });

  function renderCell(row: ScheduleEmployeeRow, day: string) {
    const chips = placed.get(`${row.id}:${day}`) ?? [];
    const allDay = isAllDayUnavailable(unavailableWindowsOnDate(row.availability, day));
    const moveHover = hover?.kind === "move" && hover.employeeId === row.id && hover.day === day ? hover : null;
    return (
      <div
        key={`${row.id}-${day}`}
        data-shift-cell={`${row.id}|${day}`}
        className={cn(
          "min-h-14 space-y-1 border-r border-border p-1.5 last:border-r-0",
          moveHover?.valid && "bg-primary/5 ring-2 ring-inset ring-primary",
          moveHover && !moveHover.valid && "bg-rose-50 ring-2 ring-inset ring-rose-500",
        )}
        title={moveHover?.reason ?? undefined}
      >
        <UnavailableMarks availability={row.availability} date={day} />
        {chips.map((chip) => {
          const swapHover = hover?.kind === "swap" && hover.assignmentId === (chip.assignmentId ?? chip.shiftId) ? hover : null;
          return (
            <ChipCard
              key={chip.assignmentId ?? `${chip.shiftId}-${row.id}`}
              chip={chip}
              weekMonday={weekMonday}
              workplaceId={workplaceId}
              focused={focusShiftId === chip.shiftId}
              draggable={canEdit && chip.shiftStatus !== "cancelled" && Boolean(chip.assignmentId)}
              dragging={dragId != null && dragId === (chip.assignmentId ?? chip.shiftId)}
              swapHover={swapHover}
              onArmDrag={armDrag}
              suppressClickRef={suppressClickRef}
            />
          );
        })}
        {!chips.length && !allDay ? (
          <AddShiftButton employeeId={row.id} date={day} weekMonday={weekMonday} workplaceId={workplaceId} />
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-1 overflow-x-auto md:hidden">
        {model.dayColumns.map((d) => (
          <Button key={d} type="button" size="sm" variant={d === selectedDay ? "primary" : "secondary"} className="shrink-0" onClick={() => setDay(d)}>
            {dayHeading(d)}
          </Button>
        ))}
      </div>

      <div className="space-y-3 md:hidden">
        {model.employees.length === 0 ? (
          <p className="text-sm text-muted-foreground">No employees match these filters.</p>
        ) : (
          model.employees.map((row) => {
            const chips = placed.get(`${row.id}:${selectedDay}`) ?? [];
            return (
              <section
                key={row.id}
                data-shift-cell={`${row.id}|${selectedDay}`}
                className={cn(
                  "rounded-xl border border-border bg-surface p-3",
                  hover?.kind === "move" && hover.employeeId === row.id && hover.day === selectedDay && hover.valid && "ring-2 ring-primary",
                  hover?.kind === "move" && hover.employeeId === row.id && hover.day === selectedDay && !hover.valid && "ring-2 ring-rose-500",
                )}
              >
                <div className="mb-2">
                  <p className="text-sm font-semibold">{row.fullName}</p>
                  <p className="truncate text-xs text-muted-foreground">{row.roleTitle}</p>
                  {row.employmentLabel ? <p className="truncate text-xs text-muted-foreground">({row.employmentLabel})</p> : null}
                </div>
                <UnavailableMarks availability={row.availability} date={selectedDay} />
                {chips.length ? (
                  <div className="mt-1.5 space-y-1.5">
                    {chips.map((chip) => (
                      <ChipCard
                        key={`m-${chip.assignmentId ?? chip.shiftId}`}
                        chip={chip}
                        weekMonday={weekMonday}
                        workplaceId={workplaceId}
                        focused={focusShiftId === chip.shiftId}
                        draggable={canEdit && chip.shiftStatus !== "cancelled" && Boolean(chip.assignmentId)}
                        dragging={dragId != null && dragId === (chip.assignmentId ?? chip.shiftId)}
                        swapHover={hover?.kind === "swap" && hover.assignmentId === (chip.assignmentId ?? chip.shiftId) ? hover : null}
                        onArmDrag={armDrag}
                        suppressClickRef={suppressClickRef}
                      />
                    ))}
                  </div>
                ) : !isAllDayUnavailable(unavailableWindowsOnDate(row.availability, selectedDay)) ? (
                  <div className="mt-1.5">
                    <AddShiftButton employeeId={row.id} date={selectedDay} weekMonday={weekMonday} workplaceId={workplaceId} />
                  </div>
                ) : null}
              </section>
            );
          })
        )}
      </div>

      <div
        ref={scrollerRef}
        data-schedule-scroller
        className="hidden overflow-x-auto rounded-xl border border-border bg-surface md:block"
      >
        <div className="grid border-b border-border text-center text-xs font-medium text-muted-foreground" style={gridCols(model.dayColumns.length)}>
          <div className="border-r border-border px-3 py-2.5 text-left">Employees ({model.employees.length})</div>
          {model.dayColumns.map((d) => (
            <div key={d} className="border-r border-border px-2 py-2 last:border-r-0">
              {dayHeading(d)}
            </div>
          ))}
        </div>

        {missing && missing.some((d) => d.planned) ? <MissingRow days={model.dayColumns} missing={missing} weekMonday={weekMonday} workplaceId={workplaceId} timeZone={timeZone} /> : null}

        {model.employees.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">No employees match these filters.</p>
        ) : (
          model.employees.map((row) => (
            <div key={row.id} className="grid border-b border-border last:border-b-0" style={gridCols(model.dayColumns.length)}>
              <div className="flex items-center gap-2 border-r border-border px-3 py-2.5 text-left">
                <Avatar name={row.fullName} src={row.photoUrl} className="size-8 text-[11px]" />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">{row.fullName}</span>
                    {row.employmentLabel ? (
                      <span className="shrink-0 rounded-md bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {shortEmployment(row.employmentLabel)}
                      </span>
                    ) : null}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">{row.roleTitle}</span>
                </span>
              </div>
              {model.dayColumns.map((d) => renderCell(row, d))}
            </div>
          ))
        )}
      </div>
      {ghost && typeof document !== "undefined"
        ? createPortal(
            <div
              className="pointer-events-none fixed z-[70] rounded-md border border-primary bg-surface px-2 py-1 text-[11px] font-medium shadow-md"
              style={{ left: ghost.x + 12, top: ghost.y + 12 }}
            >
              {ghost.label}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/** People column plus one column per day shown (7 for a week, 1 for a day). */
const gridCols = (n: number) => ({ gridTemplateColumns: `15rem repeat(${n}, minmax(0, 1fr))`, minWidth: n > 1 ? 960 : undefined });

const shortTime = (iso: string, tz: string) =>
  new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz }).replace(":00", "").replace(/\s/g, "").toLowerCase();
const clockLabel = (m: number) => {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
};

/** One row under the dates: what's still missing that day, or a tick when it's covered. */
function MissingRow({
  days,
  missing,
  weekMonday,
  workplaceId,
  timeZone,
}: {
  timeZone: string;
  days: string[];
  missing: import("@/lib/workforce/roster-gaps").DayCover[];
  weekMonday: string;
  workplaceId?: string;
}) {
  const byDate = new Map(missing.map((d) => [d.date, d]));
  const total = missing.reduce((t, d) => t + d.gaps.length + d.openShifts.length, 0);
  return (
    <div className="grid border-b border-border bg-surface-subtle/60" style={gridCols(days.length)}>
      <div className="flex items-center gap-2 border-r border-border px-3 py-2.5 text-left">
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold", total ? "bg-warning-bg text-warning-fg" : "bg-positive-bg text-positive-fg")}>
          {total ? "!" : "✓"}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-foreground">{total ? "Still missing" : "All covered"}</span>
          <span className="block text-[11px] text-muted-foreground">Against Staff needed and open places</span>
        </span>
      </div>
      {days.map((d) => {
        const day = byDate.get(d);
        if (!day || !day.planned) {
          return (
            <div key={d} className="flex items-center justify-center border-r border-border px-2 py-2 text-xs text-muted-foreground/60 last:border-r-0">
              —
            </div>
          );
        }
        const items = [
          ...day.gaps.map((g) => ({ key: `g-${g.startMinutes}`, text: `${clockLabel(g.startMinutes)}–${clockLabel(g.endMinutes)}`, sub: `${g.missing} more`, href: undefined as string | undefined })),
          ...day.openShifts.map((o) => ({
            key: `o-${o.shiftId}`,
            text: `${shortTime(o.startsAt, timeZone)}–${shortTime(o.endsAt, timeZone)}`,
            sub: `${o.open} open · ${o.roleTitle}`,
            href: employerScheduleHref({ week: weekMonday, workplaceId, shiftId: o.shiftId }),
          })),
        ];
        return (
          <div key={d} className="space-y-1 border-r border-border px-1.5 py-2 last:border-r-0">
            {items.length ? (
              items.map((it) =>
                it.href ? (
                  <a key={it.key} href={it.href} className="block rounded-lg bg-warning-bg px-2 py-1 text-left text-[11px] leading-tight text-warning-fg hover:brightness-95">
                    <span className="block font-semibold">{it.text}</span>
                    <span className="block">{it.sub}</span>
                  </a>
                ) : (
                  <div key={it.key} className="rounded-lg bg-warning-bg px-2 py-1 text-left text-[11px] leading-tight text-warning-fg">
                    <span className="block font-semibold">{it.text}</span>
                    <span className="block">{it.sub}</span>
                  </div>
                ),
              )
            ) : (
              <p className="py-1 text-center text-xs font-medium text-positive-fg">✓ Covered</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function AddShiftButton({
  employeeId,
  date,
  weekMonday,
  workplaceId,
}: {
  employeeId?: string;
  date: string;
  weekMonday: string;
  workplaceId?: string;
}) {
  const router = useRouter();
  const key = `${employeeId ?? "none"}:${date}`;
  return (
    <button
      type="button"
      data-create-trigger={key}
      className="flex min-h-10 w-full items-center justify-center rounded-md border border-dashed border-transparent text-sm text-muted-foreground/40 transition-colors hover:border-border hover:bg-surface-subtle hover:text-muted-foreground"
      aria-label={employeeId ? `Add shift for ${date}` : `Add shift for ${date}`}
      onClick={() => {
        rememberCreateTrigger(key);
        const scroller = document.querySelector("[data-schedule-scroller]");
        saveScheduleScroll(scroller instanceof HTMLElement ? scroller.scrollLeft : 0, window.scrollY);
        router.replace(
          employerScheduleHref({
            week: weekMonday,
            workplaceId,
            employeeId,
            date,
            start: "09:00",
            end: "17:00",
            view: "new",
          }),
          { scroll: false },
        );
      }}
    >
      —
    </button>
  );
}
