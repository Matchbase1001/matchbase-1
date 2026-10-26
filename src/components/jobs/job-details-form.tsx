"use client";

import type { EmploymentType } from "@/lib/domain/types";
import type { JobDetailsInput } from "@/lib/jobs/schema";
import { INDUSTRIES, LOCATION_PRESETS, locationLabelFrom } from "@/lib/jobs/details";
import { localityLabel, searchLocalities, type AuLocality } from "@/lib/geo/au-localities";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Checkbox } from "@/components/ui/primitives";
import { ARRANGEMENT_LABELS, EMPLOYMENT_TYPE_LABELS } from "@/lib/domain/labels";
import { LocalitySuggestions } from "./locality-suggestions";

const payText = (v: unknown) => (v === "" || v === null || v === undefined ? "" : String(v));
const payValue = (raw: string) => (raw === "" ? "" : Number(raw));

function toggleType(list: EmploymentType[], type: EmploymentType, on: boolean): EmploymentType[] {
  if (on) return list.includes(type) ? list : [...list, type];
  return list.filter((t) => t !== type);
}

/** Free-text shown in the suburb/postcode field (from a stored "Suburb 2010" or city-only label). */
function locationDetail(value: JobDetailsInput, presetIndex: number): string {
  if (presetIndex < 0) return value.locationLabel;
  const preset = LOCATION_PRESETS[presetIndex];
  if (!preset || value.locationLabel === preset.label) return "";
  if (/^\d{4}$/.test(value.locationLabel.trim())) return value.locationLabel.trim();
  // "Sydney 2010" is a typed postcode against the city preset, not a suburb: show just the postcode so locality suggestions stay visible.
  const cityPrefix = `${preset.city} `;
  if (value.locationLabel.startsWith(cityPrefix) && /^\d{4}$/.test(value.locationLabel.slice(cityPrefix.length))) {
    return value.locationLabel.slice(cityPrefix.length);
  }
  if (/^.+\s\d{4}$/.test(value.locationLabel.trim())) return value.locationLabel.trim();
  const stateSuffix = `, ${preset.state}`;
  if (value.locationLabel.endsWith(stateSuffix)) return value.locationLabel.slice(0, -stateSuffix.length);
  return value.locationLabel === preset.label ? "" : value.locationLabel;
}

export function JobDetailsForm({ value, onChange, disabled }: { value: JobDetailsInput; onChange: (v: JobDetailsInput) => void; disabled?: boolean }) {
  const set = <K extends keyof JobDetailsInput>(k: K, v: JobDetailsInput[K]) => onChange({ ...value, [k]: v });
  const matchedPreset = LOCATION_PRESETS.findIndex((p) => p.city === value.city || p.label === value.locationLabel);
  const presetIndex = matchedPreset >= 0 ? matchedPreset : 0;
  const detail = locationDetail(value, matchedPreset);
  const types = value.employmentTypes ?? [];

  const applyLocation = (index: number, suburbOrPostcode: string) => {
    const p = LOCATION_PRESETS[index] ?? LOCATION_PRESETS[0];
    onChange({
      ...value,
      locationLabel: locationLabelFrom(p.label, suburbOrPostcode),
      city: p.city,
      country: "Australia",
      lat: p.lat,
      lng: p.lng,
      currency: "AUD",
    });
  };

  const applyLocality = (loc: AuLocality) => {
    const presetIdx = LOCATION_PRESETS.findIndex((p) => p.city === loc.city);
    const p = LOCATION_PRESETS[presetIdx >= 0 ? presetIdx : 0] ?? LOCATION_PRESETS[0];
    onChange({
      ...value,
      locationLabel: localityLabel(loc),
      city: loc.city,
      country: "Australia",
      lat: loc.lat,
      lng: loc.lng,
      currency: p.currency,
    });
  };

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
      <fieldset className="space-y-2 md:col-span-2">
        <legend className="text-[13px] font-medium">
          Employment type <span className="text-danger-fg">*</span>
        </legend>
        <p className="text-xs text-muted-foreground">Select every type this role can be hired under.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {(Object.keys(EMPLOYMENT_TYPE_LABELS) as EmploymentType[]).map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={types.includes(t)}
                disabled={disabled}
                onCheckedChange={(c) => set("employmentTypes", toggleType(types, t, c === true))}
              />
              {EMPLOYMENT_TYPE_LABELS[t]}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="City" htmlFor="location" required>
        <Select id="location" value={String(presetIndex)} disabled={disabled} onChange={(e) => applyLocation(Number(e.target.value), detail)}>
          {LOCATION_PRESETS.map((p, i) => (
            <option key={p.label} value={i}>
              {p.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Suburb or postcode" htmlFor="suburb" required className="md:col-span-1">
        <Input
          id="suburb"
          value={detail}
          disabled={disabled}
          required
          placeholder="e.g. Surry Hills or 2010"
          maxLength={80}
          autoComplete="off"
          aria-autocomplete="list"
          aria-controls="suburb-suggestions"
          onChange={(e) => {
            const raw = e.target.value;
            if (/^\d{4}$/.test(raw.trim())) {
              const matches = searchLocalities(raw.trim(), 1);
              if (matches[0]) {
                const idx = LOCATION_PRESETS.findIndex((p) => p.city === matches[0]!.city);
                applyLocation(idx >= 0 ? idx : presetIndex, raw.trim());
                return;
              }
            }
            applyLocation(presetIndex, raw);
          }}
        />
        <LocalitySuggestions query={detail} disabled={disabled} onSelect={applyLocality} />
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
      <div className="space-y-3 md:col-span-2">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={!!value.includeStartDate}
            disabled={disabled}
            onCheckedChange={(c) => {
              const on = c === true;
              onChange({ ...value, includeStartDate: on, startDate: on ? (value.startDate ?? "") : "" });
            }}
          />
          <span>
            <span className="font-medium">Include start date</span>
            <span className="block text-xs text-muted-foreground">Optional. Tick if you want candidates to see when the role starts.</span>
          </span>
        </label>
        {value.includeStartDate ? (
          <Field label="Start date" htmlFor="start" required className="max-w-xs">
            <Input id="start" type="date" value={value.startDate ?? ""} disabled={disabled} onChange={(e) => set("startDate", e.target.value)} />
          </Field>
        ) : null}

        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={!!value.includeDeadline}
            disabled={disabled}
            onCheckedChange={(c) => {
              const on = c === true;
              onChange({ ...value, includeDeadline: on, deadline: on ? (value.deadline ?? "") : "" });
            }}
          />
          <span>
            <span className="font-medium">Include application deadline</span>
            <span className="block text-xs text-muted-foreground">Optional. Tick if applications close on a specific date.</span>
          </span>
        </label>
        {value.includeDeadline ? (
          <Field label="Application deadline" htmlFor="deadline" required className="max-w-xs">
            <Input id="deadline" type="date" value={value.deadline ?? ""} disabled={disabled} onChange={(e) => set("deadline", e.target.value)} />
          </Field>
        ) : null}

        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={!!value.includePay}
            disabled={disabled}
            onCheckedChange={(c) => {
              const on = c === true;
              onChange({
                ...value,
                includePay: on,
                salaryMin: on ? value.salaryMin : "",
                salaryMax: on ? value.salaryMax : "",
              });
            }}
          />
          <span>
            <span className="font-medium">Include pay</span>
            <span className="block text-xs text-muted-foreground">Optional. Leave unticked to keep pay off the job listing.</span>
          </span>
        </label>
        {value.includePay ? (
          <div className="grid grid-cols-2 gap-3 sm:max-w-md">
            <p id="pay-hint" className="col-span-2 text-xs text-muted-foreground">
              Enter a range, or one amount for a fixed rate. Pay appears on the advertisement once you save.
            </p>
            <Field label={`Pay from (${value.currency})`} htmlFor="smin" required>
              <Input id="smin" type="number" min={0} aria-describedby="pay-hint" value={payText(value.salaryMin)} disabled={disabled} onChange={(e) => set("salaryMin", payValue(e.target.value))} />
            </Field>
            <Field label={`Pay to (${value.currency})`} htmlFor="smax">
              <Input id="smax" type="number" min={0} aria-describedby="pay-hint" value={payText(value.salaryMax)} disabled={disabled} onChange={(e) => set("salaryMax", payValue(e.target.value))} />
            </Field>
          </div>
        ) : null}

        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={!!value.includeHours}
            disabled={disabled}
            onCheckedChange={(c) => {
              const on = c === true;
              onChange({
                ...value,
                includeHours: on,
                hoursMin: on ? value.hoursMin : "",
                hoursMax: on ? value.hoursMax : "",
              });
            }}
          />
          <span>
            <span className="font-medium">Include hours per week</span>
            <span className="block text-xs text-muted-foreground">Optional. Tick to show min and max hours on the listing.</span>
          </span>
        </label>
        {value.includeHours ? (
          <div className="grid grid-cols-2 gap-3 sm:max-w-md">
            <Field label="Min hours / week" htmlFor="hmin" required>
              <Input id="hmin" type="number" min={0} max={80} value={payText(value.hoursMin)} disabled={disabled} onChange={(e) => set("hoursMin", payValue(e.target.value))} />
            </Field>
            <Field label="Max hours / week" htmlFor="hmax" required>
              <Input id="hmax" type="number" min={0} max={80} value={payText(value.hoursMax)} disabled={disabled} onChange={(e) => set("hoursMax", payValue(e.target.value))} />
            </Field>
          </div>
        ) : null}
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
