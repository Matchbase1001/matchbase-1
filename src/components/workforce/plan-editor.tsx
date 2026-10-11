"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Settings2, X } from "lucide-react";
import { WEEKDAYS, type StaffingShift, type Weekday } from "@/lib/domain/types";
import { DAY_LABELS, hm, inputToMinutes, minutesToInput } from "@/lib/domain/time";
import { saveStaffingPlan, type StaffingPlanInput } from "@/server/actions/workforce";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";

export interface PlanFormValue {
  name: string;
  shifts: StaffingShift[];
  hiresTarget: number;
  weeklyBudget: number;
  defaultHourlyRate: number;
  maxHoursPerWeek: number;
  minRestHours: number;
  currency: string;
}

export function PlanEditor({ planId, initial, disabled }: { planId: string; initial: PlanFormValue; disabled?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const setShift = (i: number, patch: Partial<StaffingShift>) => setV({ ...v, shifts: v.shifts.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const num = (s: string) => (s === "" ? NaN : Number(s));

  const save = () =>
    start(async () => {
      const { currency: _currency, ...rest } = v;
      const input: StaffingPlanInput = rest;
      const res = await saveStaffingPlan(planId, input);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setError(null);
      setOpen(false);
      toast.success("Plan saved. Options recalculated.");
      router.refresh();
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setV(initial);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" disabled={disabled}>
          <Settings2 /> Edit plan
        </Button>
      </DialogTrigger>
      <DialogContent title="Edit staffing plan" description="Shifts, hires and budget used by the Workforce Puzzle." className="max-w-3xl">
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Plan name" htmlFor="wp-name">
              <Input id="wp-name" value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} />
            </Field>
            <Field label="Hires" htmlFor="wp-hires" hint="How many people you plan to hire.">
              <Input id="wp-hires" type="number" min={1} max={100} value={Number.isNaN(v.hiresTarget) ? "" : v.hiresTarget} onChange={(e) => setV({ ...v, hiresTarget: num(e.target.value) })} />
            </Field>
            <Field label={`Weekly labour budget (${v.currency})`} htmlFor="wp-budget">
              <Input id="wp-budget" type="number" min={0} value={Number.isNaN(v.weeklyBudget) ? "" : v.weeklyBudget} onChange={(e) => setV({ ...v, weeklyBudget: num(e.target.value) })} />
            </Field>
            <Field label={`Default hourly rate (${v.currency})`} htmlFor="wp-rate" hint="Used when a candidate hasn't stated a pay expectation.">
              <Input
                id="wp-rate"
                type="number"
                min={0}
                step="0.01"
                value={Number.isNaN(v.defaultHourlyRate) ? "" : v.defaultHourlyRate}
                onChange={(e) => setV({ ...v, defaultHourlyRate: num(e.target.value) })}
              />
            </Field>
            <Field label="Maximum hours per person per week" htmlFor="wp-max">
              <Input
                id="wp-max"
                type="number"
                min={1}
                max={80}
                value={Number.isNaN(v.maxHoursPerWeek) ? "" : v.maxHoursPerWeek}
                onChange={(e) => setV({ ...v, maxHoursPerWeek: num(e.target.value) })}
              />
            </Field>
            <Field label="Minimum rest between shifts (hours)" htmlFor="wp-rest">
              <Input id="wp-rest" type="number" min={0} max={24} value={Number.isNaN(v.minRestHours) ? "" : v.minRestHours} onChange={(e) => setV({ ...v, minRestHours: num(e.target.value) })} />
            </Field>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Shifts</legend>
            <div className="space-y-2">
              {v.shifts.map((s, i) => (
                <div key={s.id} className="grid grid-cols-2 gap-2 rounded-lg border border-border p-2.5 sm:grid-cols-[1.4fr_1fr_0.9fr_0.9fr_0.6fr_1.2fr_auto] sm:items-end">
                  <Field label="Label" htmlFor={`sh-${i}-label`}>
                    <Input id={`sh-${i}-label`} value={s.label} maxLength={60} placeholder="Optional" onChange={(e) => setShift(i, { label: e.target.value })} />
                  </Field>
                  <Field label="Day" htmlFor={`sh-${i}-day`}>
                    <Select id={`sh-${i}-day`} value={s.day} onChange={(e) => setShift(i, { day: e.target.value as Weekday })}>
                      {WEEKDAYS.map((d) => (
                        <option key={d} value={d}>
                          {DAY_LABELS[d].long}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Start" htmlFor={`sh-${i}-start`}>
                    <Input id={`sh-${i}-start`} type="time" value={minutesToInput(s.start)} onChange={(e) => setShift(i, { start: inputToMinutes(e.target.value) ?? s.start })} />
                  </Field>
                  <Field label="Finish" htmlFor={`sh-${i}-end`}>
                    <Input id={`sh-${i}-end`} type="time" value={minutesToInput(s.end === 1440 ? 1439 : s.end)} onChange={(e) => setShift(i, { end: inputToMinutes(e.target.value) ?? s.end })} />
                  </Field>
                  <Field label="People" htmlFor={`sh-${i}-req`}>
                    <Input id={`sh-${i}-req`} type="number" min={1} max={50} value={Number.isNaN(s.required) ? "" : s.required} onChange={(e) => setShift(i, { required: num(e.target.value) })} />
                  </Field>
                  <Field label="Required skills" htmlFor={`sh-${i}-skills`}>
                    <Input
                      id={`sh-${i}-skills`}
                      value={s.skills.join(", ")}
                      placeholder="Comma-separated"
                      onChange={(e) =>
                        setShift(i, {
                          skills: e.target.value
                            .split(",")
                            .map((x) => x.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </Field>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove shift ${i + 1}`} onClick={() => setV({ ...v, shifts: v.shifts.filter((_, j) => j !== i) })}>
                    <X />
                  </Button>
                </div>
              ))}
            </div>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="mt-2"
              onClick={() => setV({ ...v, shifts: [...v.shifts, { id: `sh_${Date.now().toString(36)}`, label: "", day: "mon", start: hm(9), end: hm(17), required: 1, skills: [] }] })}
            >
              <Plus /> Add shift
            </Button>
          </fieldset>
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger-fg">
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={save} disabled={pending}>
            {pending ? "Saving…" : "Save & recalculate"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
