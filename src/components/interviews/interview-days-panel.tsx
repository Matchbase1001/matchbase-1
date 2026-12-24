"use client";

import { useEffect, useState, useTransition } from "react";
import { CalendarPlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { addInterviewDay, interviewDaysForJob, removeInterviewDay } from "@/server/actions/interview-booking";

type Day = { id: string; date: string; start: number; end: number; slotMinutes: number; capacity: number; format: string; locationOrLink: string; slots: number; seats: number; booked: number };
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Interview days applicants book themselves. Invite people from the applicant list ("Invite to book interview"). */
export function InterviewDaysPanel({ jobId, canManage }: { jobId: string; canManage: boolean }) {
  const [days, setDays] = useState<Day[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [f, setF] = useState({ date: "", start: "10:00", end: "17:00", slotMinutes: 15, capacity: 1, format: "onsite", locationOrLink: "" });
  const load = () => interviewDaysForJob(jobId).then((r) => (r.ok ? setDays(r.data!.days as Day[]) : setError(r.error)));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once for this job
  }, [jobId]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Interview days (applicants book themselves)</CardTitle>
        <CardDescription>
          Open times here, then select applicants in the list and choose “Invite to book interview”. Each gets a private link (and a notification and email where possible) to pick a time. Full slots disappear automatically.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {days?.length ? (
          <ul className="space-y-2">
            {days.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                <span>
                  <span className="font-medium">{new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</span> {hm(d.start)}–{hm(d.end)} · {d.slotMinutes} min slots × {d.capacity} ·{" "}
                  <span className="text-muted-foreground">
                    {d.booked}/{d.seats} booked · {d.locationOrLink}
                  </span>
                </span>
                {canManage ? (
                  <Button type="button" variant="ghost" size="sm" aria-label="Remove this day" disabled={pending} onClick={() => start(async () => void (await removeInterviewDay({ jobId, dayId: d.id }), await load()))}>
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : days ? (
          <p className="text-muted-foreground">No interview days yet.</p>
        ) : null}
        {canManage ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="ivd-date">
              <Input id="ivd-date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
            </Field>
            <Field label="From" htmlFor="ivd-start">
              <Input id="ivd-start" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
            </Field>
            <Field label="Until" htmlFor="ivd-end">
              <Input id="ivd-end" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
            </Field>
            <Field label="Minutes per slot" htmlFor="ivd-len">
              <Input id="ivd-len" type="number" min={5} max={240} value={f.slotMinutes} onChange={(e) => setF({ ...f, slotMinutes: Number(e.target.value) })} />
            </Field>
            <Field label="People per slot" htmlFor="ivd-cap">
              <Input id="ivd-cap" type="number" min={1} max={50} value={f.capacity} onChange={(e) => setF({ ...f, capacity: Number(e.target.value) })} />
            </Field>
            <Field label="Format" htmlFor="ivd-fmt">
              <Select id="ivd-fmt" value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })}>
                <option value="onsite">In person</option>
                <option value="video">Video</option>
                <option value="phone">Phone</option>
              </Select>
            </Field>
            <div className="sm:col-span-3">
              <Field label="Address, meeting link or phone" htmlFor="ivd-loc">
                <Input id="ivd-loc" value={f.locationOrLink} placeholder="e.g. Royal Exhibition Building, 9 Nicholson St, Carlton" onChange={(e) => setF({ ...f, locationOrLink: e.target.value })} />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    setError(null);
                    const r = await addInterviewDay({ jobId, date: f.date, start: toMin(f.start), end: toMin(f.end), slotMinutes: f.slotMinutes, capacity: f.capacity, format: f.format as "onsite", locationOrLink: f.locationOrLink });
                    if (!r.ok) setError(r.error);
                    else await load();
                  })
                }
              >
                <CalendarPlus className="size-4" aria-hidden /> Add interview day
              </Button>
            </div>
          </div>
        ) : null}
        {error ? <p className="text-danger-fg">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
