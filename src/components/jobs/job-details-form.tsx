"use client";

import type { JobDetailsInput } from "@/lib/jobs/schema";
import { INDUSTRIES, LOCATION_PRESETS } from "@/lib/jobs/details";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ARRANGEMENT_LABELS, EMPLOYMENT_TYPE_LABELS } from "@/lib/domain/labels";

const payText = (v: unknown) => (v === "" || v === null || v === undefined ? "" : String(v));
const payValue = (raw: string) => (raw === "" ? "" : Number(raw));

export function JobDetailsForm({ value, onChange, disabled }: { value: JobDetailsInput; onChange: (v: JobDetailsInput) => void; disabled?: boolean }) {
  const set = <K extends keyof JobDetailsInput>(k: K, v: JobDetailsInput[K]) => onChange({ ...value, [k]: v });
  const presetIndex = LOCATION_PRESETS.findIndex((p) => p.label === value.locationLabel);
  const hasPay = payText(value.salaryMin) !== "" || payText(value.salaryMax) !== "";
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Job title" htmlFor="title" required className="md:col-span-2">
        <Input id="title" value={value.title} disabled={disabled} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Retail Team Member" />
      </Field>
      <Field label="Department or team" htmlFor="department">
        <Input id="department" value={value.department ?? ""} disabled={disabled} onChange={(e) => set("department", e.target.value)} />
      </Field>
      <Field label="Industry" htmlFor="industry" required>
        <Select id="industry" value={value.industry} disabled={disabled} onChange={(e) => set("industry", e.target.value)}>
          {INDUSTRIES.map((i) => (
            <option key={i}>{i}</option>
          ))}
        </Select>
      </Field>
      <Field label="Employment type" htmlFor="etype" required>
        <Select id="etype" value={value.employmentType} disabled={disabled} onChange={(e) => set("employmentType", e.target.value as JobDetailsInput["employmentType"])}>
          {Object.entries(EMPLOYMENT_TYPE_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Number of positions" htmlFor="positions" required>
        <Input id="positions" type="number" min={1} max={500} value={String(value.positions)} disabled={disabled} onChange={(e) => set("positions", Number(e.target.value))} />
      </Field>
      <Field label="Location" htmlFor="location" required hint="Preset locations are used because geocoding isn't connected.">
        <Select
          id="location"
          value={presetIndex >= 0 ? String(presetIndex) : "custom"}
          disabled={disabled}
          onChange={(e) => {
            const p = LOCATION_PRESETS[Number(e.target.value)];
            if (p) onChange({ ...value, locationLabel: p.label, city: p.city, country: p.country, lat: p.lat, lng: p.lng, currency: p.currency });
          }}
        >
          {presetIndex < 0 ? <option value="custom">{value.locationLabel}</option> : null}
          {LOCATION_PRESETS.map((p, i) => (
            <option key={p.label} value={i}>
              {p.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Work arrangement" htmlFor="arrangement" required>
        <Select id="arrangement" value={value.arrangement} disabled={disabled} onChange={(e) => set("arrangement", e.target.value as JobDetailsInput["arrangement"])}>
          {Object.entries(ARRANGEMENT_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3 md:col-span-2 md:grid-cols-4">
        <p id="pay-hint" className="col-span-2 text-xs text-muted-foreground md:col-span-4">
          Pay is optional. Leave both pay fields blank to keep pay off the advertisement, or enter one amount for a fixed rate.
        </p>
        <Field label={`Pay from (${value.currency})`} htmlFor="smin">
          <Input id="smin" type="number" min={0} aria-describedby="pay-hint" value={payText(value.salaryMin)} disabled={disabled} onChange={(e) => set("salaryMin", payValue(e.target.value))} />
        </Field>
        <Field label={`Pay to (${value.currency})`} htmlFor="smax">
          <Input id="smax" type="number" min={0} aria-describedby="pay-hint" value={payText(value.salaryMax)} disabled={disabled} onChange={(e) => set("salaryMax", payValue(e.target.value))} />
        </Field>
        <Field label="Pay period" htmlFor="period">
          <Select id="period" value={value.period} disabled={disabled || !hasPay} onChange={(e) => set("period", e.target.value as JobDetailsInput["period"])}>
            <option value="hour">per hour</option>
            <option value="week">per week</option>
            <option value="month">per month</option>
            <option value="year">per year</option>
          </Select>
        </Field>
        <Field label="Reference" htmlFor="reference">
          <Input id="reference" value={value.reference ?? ""} disabled={disabled} onChange={(e) => set("reference", e.target.value)} />
        </Field>
        <Field label="Min hours / week" htmlFor="hmin" required>
          <Input id="hmin" type="number" min={0} max={80} value={String(value.hoursMin)} disabled={disabled} onChange={(e) => set("hoursMin", Number(e.target.value))} />
        </Field>
        <Field label="Max hours / week" htmlFor="hmax" required>
          <Input id="hmax" type="number" min={0} max={80} value={String(value.hoursMax)} disabled={disabled} onChange={(e) => set("hoursMax", Number(e.target.value))} />
        </Field>
        <Field label="Start date" htmlFor="start">
          <Input id="start" type="date" value={value.startDate ?? ""} disabled={disabled} onChange={(e) => set("startDate", e.target.value)} />
        </Field>
        <Field label="Application deadline" htmlFor="deadline">
          <Input id="deadline" type="date" value={value.deadline ?? ""} disabled={disabled} onChange={(e) => set("deadline", e.target.value)} />
        </Field>
      </div>
      <Field label="Description" htmlFor="description" required className="md:col-span-2" hint="Describe the role, team and what a typical shift looks like.">
        <Textarea id="description" rows={5} value={value.description} disabled={disabled} onChange={(e) => set("description", e.target.value)} />
      </Field>
      <Field label="Key responsibilities" htmlFor="resp" className="md:col-span-2" hint="One per line">
        <Textarea
          id="resp"
          rows={4}
          value={(value.responsibilities ?? []).join("\n")}
          disabled={disabled}
          onChange={(e) =>
            set(
              "responsibilities",
              e.target.value.split("\n").filter((l, i, arr) => l.trim() || i === arr.length - 1),
            )
          }
        />
      </Field>
    </div>
  );
}
