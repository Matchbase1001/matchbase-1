"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, MapPin, Phone, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { bookInterview } from "@/server/actions/interview-booking";

type View = {
  orgName: string;
  jobTitle: string;
  closed: boolean;
  booked: { startsAt: string; format: string; place: string; timezone: string } | null;
  slots: { startsAt: string; endsAt: string; dayId: string; left: number; format: string; place: string; timezone: string }[];
};

const when = (iso: string, tz: string) => new Date(iso).toLocaleString("en-AU", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: tz });
const time = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz });
const day = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: tz });
const FormatIcon = ({ f }: { f: string }) => (f === "video" ? <Video className="size-4" aria-hidden /> : f === "phone" ? <Phone className="size-4" aria-hidden /> : <MapPin className="size-4" aria-hidden />);

export function BookingPicker({ token, view, checkinQr }: { token: string; view: View; checkinQr?: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const byDay = useMemo(() => {
    const m = new Map<string, View["slots"]>();
    for (const s of view.slots) {
      const k = day(s.startsAt, s.timezone);
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return [...m.entries()];
  }, [view.slots]);
  const pick = (startsAt: string) =>
    start(async () => {
      setError(null);
      const res = await bookInterview({ token, startsAt });
      if (!res.ok) setError(res.error);
      setChanging(false);
      router.refresh();
    });
  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm text-muted-foreground">{view.orgName}</p>
        <h1 className="text-2xl font-semibold">Interview: {view.jobTitle}</h1>
      </header>
      {view.closed ? <p className="rounded-lg border border-border p-4">This application is closed, so there&apos;s nothing to book.</p> : null}
      {view.booked && !changing ? (
        <div className="space-y-3 rounded-lg border border-border p-4">
          <p className="flex items-center gap-2 font-medium">
            <CalendarCheck className="size-5 text-positive-fg" aria-hidden /> You&apos;re booked
          </p>
          <p className="text-lg">{when(view.booked.startsAt, view.booked.timezone)}</p>
          <p className="flex items-center gap-2 text-muted-foreground">
            <FormatIcon f={view.booked.format} /> {view.booked.place}
          </p>
          {checkinQr ? (
            <div className="space-y-1">
              <p className="text-sm font-medium">Your check-in code</p>
              <p className="text-[13px] text-muted-foreground">Show this on the day. The interviewer scans it to check you in. Keep this page or screenshot it.</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL QR */}
              <img src={checkinQr} alt="Check-in QR code for your interview" width={200} height={200} className="rounded-lg border border-border bg-white" />
            </div>
          ) : null}
          <Button type="button" variant="secondary" size="sm" onClick={() => setChanging(true)}>
            Change time
          </Button>
        </div>
      ) : null}
      {!view.closed && (!view.booked || changing) ? (
        view.slots.length ? (
          <div className="space-y-5">
            <p className="text-muted-foreground">Pick a time that suits you. You can change it later from this link.</p>
            {byDay.map(([label, slots]) => (
              <section key={label}>
                <h2 className="mb-2 font-medium">{label}</h2>
                <p className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
                  <FormatIcon f={slots[0]!.format} /> {slots[0]!.place}
                </p>
                <div className="flex flex-wrap gap-2">
                  {slots.map((s) => (
                    <Button key={s.startsAt} type="button" variant={view.booked?.startsAt === s.startsAt ? "primary" : "secondary"} size="sm" disabled={pending || s.left === 0} onClick={() => pick(s.startsAt)}>
                      {time(s.startsAt, s.timezone)}
                    </Button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-border p-4">All interview times are taken right now. The employer may add more, so check this link again soon.</p>
        )
      ) : null}
      {error ? <p className="text-danger-fg">{error}</p> : null}
    </div>
  );
}
