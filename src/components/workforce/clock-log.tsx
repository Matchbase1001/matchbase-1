import { Coffee, LogIn, LogOut, MapPin, QrCode, Smartphone, TriangleAlert, UserCog } from "lucide-react";
import { Avatar } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

export type ClockLogEntry = {
  employeeId: string;
  name: string;
  state: string;
  punches: { kind: string; at: string; method: "qr" | "gps" | "manager" | "app"; flagged: boolean }[];
};

const KIND: Record<string, { label: string; icon: typeof LogIn }> = {
  clock_in: { label: "In", icon: LogIn },
  clock_out: { label: "Out", icon: LogOut },
  break_start: { label: "Break", icon: Coffee },
  break_end: { label: "Back", icon: Coffee },
};
const METHOD: Record<string, { label: string; icon: typeof QrCode }> = {
  qr: { label: "QR code", icon: QrCode },
  gps: { label: "GPS", icon: MapPin },
  manager: { label: "Manager", icon: UserCog },
  app: { label: "App", icon: Smartphone },
};
const STATE: Record<string, { label: string; tone: string }> = {
  clocked_in: { label: "Working", tone: "bg-positive-bg text-positive-fg" },
  on_break: { label: "On break", tone: "bg-warning-bg text-warning-fg" },
  clocked_out: { label: "Finished", tone: "bg-surface-subtle text-muted-foreground" },
  not_started: { label: "Not in", tone: "bg-surface-subtle text-muted-foreground" },
};

/** Today's clock ins and outs at one workplace: who, when, and how (QR code, GPS or a manager). */
export function ClockLog({ entries, timeZone, photos = {} }: { entries: ClockLogEntry[]; timeZone: string; photos?: Record<string, string | undefined> }) {
  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone });
  return (
    <section className="mb-6 overflow-hidden rounded-3xl border border-card-border bg-surface shadow-card" aria-labelledby="clock-log-title">
      <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-2">
        <h2 id="clock-log-title" className="text-[15px] font-semibold">
          Clock-ins today
        </h2>
        <span className="text-[13px] text-muted-foreground">{entries.filter((e) => e.state === "clocked_in" || e.state === "on_break").length} here now</span>
      </div>
      {entries.length ? (
        <ul className="divide-y divide-border">
          {entries.map((e) => {
            const st = STATE[e.state] ?? STATE.not_started!;
            return (
              <li key={e.employeeId} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <Avatar name={e.name} src={photos[e.employeeId]} className="size-9" />
                <span className="min-w-[8rem] flex-1 font-semibold">{e.name}</span>
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", st.tone)}>{st.label}</span>
                <span className="flex w-full flex-wrap gap-1.5 sm:w-auto">
                  {e.punches.map((p, i) => {
                    const k = KIND[p.kind] ?? KIND.clock_in!;
                    const m = METHOD[p.method] ?? METHOD.app!;
                    return (
                      <span
                        key={`${p.at}-${i}`}
                        title={`${k.label} at ${time(p.at)} · ${m.label}${p.flagged ? " · phone location didn't match" : ""}`}
                        className={cn("inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs tabular-nums", p.flagged ? "border-danger-fg/40 bg-danger-bg text-danger-fg" : "border-border text-foreground")}
                      >
                        <k.icon className="size-3.5" aria-hidden />
                        {k.label} {time(p.at)}
                        <m.icon className="size-3 text-muted-foreground" aria-label={m.label} />
                        {p.flagged ? <TriangleAlert className="size-3" aria-label="Location didn't match" /> : null}
                      </span>
                    );
                  })}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-5 pb-4 text-sm text-muted-foreground">Nobody has clocked in here today yet.</p>
      )}
    </section>
  );
}
