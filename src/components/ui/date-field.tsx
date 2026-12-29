"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { dayLabel, formatAuDate, monthCells, parseFlexibleDate, shiftMonth, todayIso } from "@/lib/dates/flexible-date";

type DateFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "defaultValue" | "onChange"> & {
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function asIso(value: string | number | readonly string[] | undefined): string {
  if (typeof value !== "string") return "";
  return parseFlexibleDate(value) ?? "";
}

function emitChange(onChange: DateFieldProps["onChange"], name: string | undefined, value: string) {
  if (!onChange) return;
  const target = { value, name: name ?? "" };
  onChange({ target, currentTarget: target } as React.ChangeEvent<HTMLInputElement>);
}

export function DateField({
  id,
  name,
  value,
  defaultValue,
  onChange,
  onBlur,
  required,
  disabled,
  readOnly,
  min,
  max,
  className,
  style,
  placeholder = "DD/MM/YYYY",
  ...rest
}: DateFieldProps) {
  const autoId = useId();
  const fieldId = id || autoId;
  const controlled = value !== undefined;
  const [internal, setInternal] = useState(() => asIso(defaultValue));
  const iso = controlled ? asIso(value) : internal;
  const [text, setText] = useState(() => formatAuDate(iso));
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => (iso || todayIso()).slice(0, 7) + "-01");
  const [hint, setHint] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipOpen = useRef(false);
  const popRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
  const minIso = typeof min === "string" ? asIso(min) : "";
  const maxIso = typeof max === "string" ? asIso(max) : "";

  const parsedText = text.trim() ? parseFlexibleDate(text) : "";
  const editing = typeof document !== "undefined" && document.activeElement === inputRef.current;
  if (!editing && parsedText !== iso) {
    setText(formatAuDate(iso));
  }

  function commit(next: string) {
    if (minIso && next && next < minIso) {
      setHint(`Choose a date on or after ${formatAuDate(minIso)}.`);
      return;
    }
    if (maxIso && next && next > maxIso) {
      setHint(`Choose a date on or before ${formatAuDate(maxIso)}.`);
      return;
    }
    setHint(null);
    if (!controlled) setInternal(next);
    emitChange(onChange, name, next);
    setText(formatAuDate(next));
    if (next) setView(`${next.slice(0, 7)}-01`);
  }

  function onText(next: string) {
    setText(next);
    setHint(null);
    if (!next.trim()) {
      if (!controlled) setInternal("");
      emitChange(onChange, name, "");
      return;
    }
    const parsed = parseFlexibleDate(next);
    if (parsed) commit(parsed);
  }

  useLayoutEffect(() => {
    if (!open || !rootRef.current) return;
    function place() {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 292;
      const height = 340;
      let top = rect.bottom + 6;
      let left = rect.left;
      if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
      if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
      setBox({ top, left: Math.max(8, left), width });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const cells = monthCells(view);
  const today = todayIso();
  // Jump straight to a month and year: work and study dates are often years back.
  const thisYear = Number(today.slice(0, 4));
  const viewYear = Number(view.slice(0, 4));
  const firstYear = Math.min(minIso ? Number(minIso.slice(0, 4)) : thisYear - 70, viewYear);
  const lastYear = Math.max(maxIso ? Number(maxIso.slice(0, 4)) : thisYear + 10, viewYear);
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => lastYear - i);

  const popup =
    open && box
      ? createPortal(
          <div
            ref={popRef}
            id={`${fieldId}-calendar`}
            role="dialog"
            aria-label="Choose a date"
            style={{ top: box.top, left: box.left, width: box.width }}
            className="fixed z-[80] rounded-lg border border-border bg-surface p-3 text-foreground shadow-xl"
          >
            <div className="mb-2 flex items-center justify-between">
              <button type="button" className="inline-flex size-8 items-center justify-center rounded-md hover:bg-neutral-bg" aria-label="Previous month" onClick={() => setView((current) => shiftMonth(current, -1))}>
                <ChevronLeft className="size-4" />
              </button>
              <div className="flex items-center gap-1">
                <label className="sr-only" htmlFor={`${fieldId}-month`}>
                  Month
                </label>
                <select
                  id={`${fieldId}-month`}
                  value={Number(view.slice(5, 7))}
                  onChange={(event) => setView(`${view.slice(0, 4)}-${String(event.target.value).padStart(2, "0")}-01`)}
                  className="h-8 rounded-md border border-border bg-surface px-1.5 text-[13px] font-semibold hover:bg-neutral-bg"
                >
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
                <label className="sr-only" htmlFor={`${fieldId}-year`}>
                  Year
                </label>
                <select
                  id={`${fieldId}-year`}
                  value={Number(view.slice(0, 4))}
                  onChange={(event) => setView(`${event.target.value}-${view.slice(5, 7)}-01`)}
                  className="h-8 rounded-md border border-border bg-surface px-1.5 text-[13px] font-semibold tabular-nums hover:bg-neutral-bg"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" className="inline-flex size-8 items-center justify-center rounded-md hover:bg-neutral-bg" aria-label="Next month" onClick={() => setView((current) => shiftMonth(current, 1))}>
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
                <span key={day} className="py-1">
                  {day}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {cells.map((day, index) => {
                if (!day) return <span key={`empty-${index}`} />;
                const blocked = Boolean((minIso && day < minIso) || (maxIso && day > maxIso));
                const selected = day === iso;
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={blocked}
                    aria-label={dayLabel(day)}
                    aria-pressed={selected}
                    onClick={() => {
                      commit(day);
                      skipOpen.current = true;
                      setOpen(false);
                      inputRef.current?.focus();
                    }}
                    className={cn(
                      "h-8 rounded-md text-[13px] tabular-nums",
                      selected ? "bg-primary font-semibold text-primary-foreground" : "hover:bg-neutral-bg",
                      day === today && !selected ? "ring-1 ring-primary" : "",
                      blocked ? "cursor-not-allowed opacity-30 hover:bg-transparent" : "",
                    )}
                  >
                    {Number(day.slice(8))}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="mt-2 w-full rounded-md py-1.5 text-[13px] font-medium text-primary hover:bg-neutral-bg"
              onClick={() => {
                commit(today);
                skipOpen.current = true;
                setOpen(false);
                inputRef.current?.focus();
              }}
            >
              Today
            </button>
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={rootRef} className="relative w-full" style={style}>
      <input
        {...rest}
        ref={inputRef}
        id={fieldId}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? `${fieldId}-calendar` : undefined}
        value={text}
        onChange={(event) => onText(event.target.value)}
        onFocus={() => {
          if (skipOpen.current) {
            skipOpen.current = false;
            return;
          }
          if (!disabled && !readOnly) setOpen(true);
        }}
        onClick={() => {
          if (!disabled && !readOnly) setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !disabled && !readOnly) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        onBlur={(event) => {
          const parsed = parseFlexibleDate(text);
          // Leaving the box without changing it keeps the calendar on the month and year being browsed.
          if (!text.trim()) {
            if (iso) commit("");
          } else if (parsed && parsed !== iso) commit(parsed);
          else if (parsed) setHint(null);
          else {
            setText(formatAuDate(iso));
            setHint("Enter the date as DD/MM/YYYY, or choose it from the calendar.");
          }
          onBlur?.(event);
        }}
        className={cn(className, "pr-10")}
      />
      <button
        type="button"
        disabled={disabled || readOnly}
        aria-label="Open calendar"
        className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-neutral-bg hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((current) => !current)}
      >
        <Calendar className="size-4" />
      </button>
      {name ? <input type="hidden" name={name} value={iso} /> : null}
      {hint ? <p className="mt-1 text-[12px] text-[#de350b]">{hint}</p> : null}
      {popup}
    </div>
  );
}
