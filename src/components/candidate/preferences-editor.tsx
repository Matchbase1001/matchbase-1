"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save } from "lucide-react";
import type { EmploymentType, WorkArrangement } from "@/lib/domain/types";
import { ARRANGEMENT_LABELS, EMPLOYMENT_TYPE_LABELS } from "@/lib/domain/labels";
import { INDUSTRIES } from "@/lib/jobs/details";
import { updatePreferences, type PreferencesInput } from "@/server/actions/candidate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Checkbox, Switch } from "@/components/ui/primitives";

const list = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 10);

export function PreferencesEditor({ initial, defaultCurrency }: { initial: PreferencesInput; defaultCurrency: string }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [titles, setTitles] = useState(initial.desiredTitles.join(", "));
  const [places, setPlaces] = useState(initial.preferredLocations.join(", "));
  const [pending, start] = useTransition();
  const set = <K extends keyof PreferencesInput>(k: K, val: PreferencesInput[K]) => setV({ ...v, [k]: val });
  const toggle = <T extends string>(arr: T[], item: T, on: boolean) => (on ? Array.from(new Set([...arr, item])) : arr.filter((x) => x !== item));

  const save = () =>
    start(async () => {
      const res = await updatePreferences({ ...v, desiredTitles: list(titles), preferredLocations: list(places) });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Preferences saved");
      router.refresh();
    });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>What you&apos;re looking for</CardTitle>
          <CardDescription>Used for the &ldquo;what you&apos;re looking for&rdquo; side of two-way fit. Employers can&apos;t filter you out on these.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 md:grid-cols-2">
          <Field label="Roles you want" htmlFor="pf-titles" hint="Separate with commas" className="md:col-span-2">
            <Input id="pf-titles" value={titles} onChange={(e) => setTitles(e.target.value)} placeholder="e.g. Barista, Retail Assistant" />
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium">Employment type</legend>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(EMPLOYMENT_TYPE_LABELS) as EmploymentType[]).map((t) => (
                <label key={t} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={v.employmentTypes.includes(t)} onCheckedChange={(c) => set("employmentTypes", toggle(v.employmentTypes, t, c === true))} />
                  {EMPLOYMENT_TYPE_LABELS[t]}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium">Work arrangement</legend>
            <div className="flex flex-wrap gap-4">
              {(Object.keys(ARRANGEMENT_LABELS) as WorkArrangement[]).map((a) => (
                <label key={a} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={v.arrangements.includes(a)} onCheckedChange={(c) => set("arrangements", toggle(v.arrangements, a, c === true))} />
                  {ARRANGEMENT_LABELS[a]}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2 md:col-span-2">
            <legend className="text-[13px] font-medium">Industries</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {INDUSTRIES.map((i) => (
                <label key={i} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={v.industries.includes(i)} onCheckedChange={(c) => set("industries", toggle(v.industries, i, c === true))} />
                  {i}
                </label>
              ))}
            </div>
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pay, hours and location</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5 md:grid-cols-2">
          <div className="grid grid-cols-[1fr_90px_130px] gap-2 md:col-span-2 md:max-w-xl">
            <Field label="Pay expectation" htmlFor="pf-pay" hint="Leave blank to skip">
              <Input
                id="pf-pay"
                type="number"
                min={0}
                step="any"
                value={v.salary?.amount ?? ""}
                onChange={(e) =>
                  set("salary", e.target.value === "" ? undefined : { amount: Number(e.target.value), currency: v.salary?.currency ?? defaultCurrency, period: v.salary?.period ?? "hour" })
                }
              />
            </Field>
            <Field label="Currency" htmlFor="pf-cur">
              <Select id="pf-cur" value={v.salary?.currency ?? defaultCurrency} disabled={!v.salary} onChange={(e) => v.salary && set("salary", { ...v.salary, currency: e.target.value })}>
                {["AUD", "GBP", "CAD", "USD", "NZD", "EUR"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Field label="Per" htmlFor="pf-per">
              <Select id="pf-per" value={v.salary?.period ?? "hour"} disabled={!v.salary} onChange={(e) => v.salary && set("salary", { ...v.salary, period: e.target.value as "hour" })}>
                <option value="hour">hour</option>
                <option value="week">week</option>
                <option value="month">month</option>
                <option value="year">year</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Min hours / week" htmlFor="pf-hmin">
              <Input
                id="pf-hmin"
                type="number"
                min={0}
                max={80}
                value={v.weeklyHours?.min ?? ""}
                onChange={(e) => set("weeklyHours", e.target.value === "" ? undefined : { min: Number(e.target.value), max: v.weeklyHours?.max ?? 38 })}
              />
            </Field>
            <Field label="Max hours / week" htmlFor="pf-hmax">
              <Input
                id="pf-hmax"
                type="number"
                min={0}
                max={80}
                value={v.weeklyHours?.max ?? ""}
                onChange={(e) => set("weeklyHours", e.target.value === "" ? undefined : { min: v.weeklyHours?.min ?? 0, max: Number(e.target.value) })}
              />
            </Field>
          </div>
          <Field label="Earliest start date" htmlFor="pf-start">
            <Input id="pf-start" type="date" value={v.startDate ?? ""} onChange={(e) => set("startDate", e.target.value)} className="max-w-48" />
          </Field>
          <Field label="Preferred areas" htmlFor="pf-places" hint="Separate with commas">
            <Input id="pf-places" value={places} onChange={(e) => setPlaces(e.target.value)} />
          </Field>
          <Field label="Maximum commute (km)" htmlFor="pf-km">
            <Input
              id="pf-km"
              type="number"
              min={0}
              max={500}
              value={v.maxCommuteKm ?? ""}
              onChange={(e) => set("maxCommuteKm", e.target.value === "" ? undefined : Number(e.target.value))}
              className="max-w-32"
            />
          </Field>
          <label className="flex items-center gap-3 text-sm md:col-span-2">
            <Switch checked={v.willingToRelocate} onCheckedChange={(c) => set("willingToRelocate", c)} /> Open to relocating for the right role
          </label>
        </CardContent>
      </Card>

      <div className="sticky bottom-4 flex justify-end">
        <Button size="lg" onClick={save} disabled={pending} className="shadow-lg">
          <Save /> {pending ? "Saving…" : "Save preferences"}
        </Button>
      </div>
    </div>
  );
}
