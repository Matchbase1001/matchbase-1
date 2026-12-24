"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarX2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Switch } from "@/components/ui/primitives";
import { saveUnavailableDates } from "@/server/actions/workplace-availability";

export interface UnavailableEntry {
  date: string;
  startMinutes?: number | null;
  endMinutes?: number | null;
  note?: string;
}

const fromTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

function dateLabel(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  return d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function clock(m: number) {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(mm).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}

/** Staff block whole days or particular hours. The auto-roster never rosters them then. */
export function UnavailableDatesEditor({ employmentId, initial, today }: { employmentId: string; initial: UnavailableEntry[]; today: string }) {
  const router = useRouter();
  const [entries, setEntries] = useState<UnavailableEntry[]>(() => initial.filter((e) => e.date >= today));
  const [date, setDate] = useState("");
  const [allDay, setAllDay] = useState(true);
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("13:00");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const sorted = useMemo(() => [...entries].sort((a, b) => a.date.localeCompare(b.date) || (a.startMinutes ?? 0) - (b.startMinutes ?? 0)), [entries]);
  const timeError = !allDay && fromTime(to) <= fromTime(from) ? "The end time must be after the start time." : null;

  function save(next: UnavailableEntry[], message: string) {
    start(async () => {
      const res = await saveUnavailableDates({ employmentId, entries: next });
      if (res.ok) {
        setEntries(next);
        toast.success(message);
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <section className="space-y-4 rounded-lg border border-border bg-surface p-4" data-testid="unavailable-dates">
      <div className="flex items-start gap-3">
        <CalendarX2 className="mt-0.5 size-5 text-muted-foreground" aria-hidden />
        <div>
          <h2 className="text-base font-semibold">Dates you can&apos;t work</h2>
          <p className="text-sm text-muted-foreground">Block a whole day or just some hours. You won&apos;t be rostered then.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Date</span>
          <Input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="w-[11rem]" />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <Switch checked={allDay} onCheckedChange={setAllDay} aria-label="Whole day" />
          Whole day
        </label>
        {!allDay ? (
          <>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">From</span>
              <Input type="time" value={from} onChange={(e) => setFrom(e.target.value)} className="w-[8.5rem]" />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">To</span>
              <Input type="time" value={to} onChange={(e) => setTo(e.target.value)} className="w-[8.5rem]" />
            </label>
          </>
        ) : null}
        <label className="min-w-[10rem] flex-1 space-y-1.5 text-sm">
          <span className="font-medium">Note (optional)</span>
          <Input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Uni exam" />
        </label>
        <Button
          type="button"
          size="sm"
          disabled={pending || !date || date < today || Boolean(timeError)}
          onClick={() => {
            const entry: UnavailableEntry = allDay
              ? { date, note }
              : { date, startMinutes: fromTime(from), endMinutes: fromTime(to), note };
            save([...entries, entry], "Unavailable date saved");
            setDate("");
            setNote("");
          }}
        >
          {pending ? "Saving…" : "Add"}
        </Button>
      </div>
      {timeError ? <p className="text-sm text-danger">{timeError}</p> : null}

      {sorted.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {sorted.map((e, i) => (
            <li key={`${e.date}-${e.startMinutes ?? "day"}-${i}`} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-40 shrink-0 font-medium">{dateLabel(e.date)}</span>
              <span className="tabular-nums text-muted-foreground">
                {e.startMinutes == null ? "Whole day" : `${clock(e.startMinutes)} – ${clock(e.endMinutes ?? 0)}`}
              </span>
              {e.note ? <span className="truncate text-muted-foreground">· {e.note}</span> : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="ml-auto"
                aria-label={`Remove ${dateLabel(e.date)}`}
                disabled={pending}
                onClick={() => save(sorted.filter((_, j) => j !== i), "Removed")}
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No dates blocked.</p>
      )}
    </section>
  );
}

