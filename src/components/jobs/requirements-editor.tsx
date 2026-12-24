"use client";

import { useState } from "react";
import { PRIORITY_LEVELS, priorityOf } from "@/lib/jobs/priority";
import { ArrowDown, ArrowUp, CircleAlert, Plus, ShieldAlert, Trash2 } from "lucide-react";
import type { AvailabilitySlot, Requirement, RequirementSpec, Weekday } from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { DAY_LABELS, inputToMinutes, minutesToInput } from "@/lib/domain/time";
import { CRITERION_TYPE_LABELS } from "@/lib/domain/labels";
import { checkCriterionText } from "@/lib/fairness/guard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Slider, Switch } from "@/components/ui/primitives";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";
import { searchSkills } from "@/lib/domain/skill-match";
import { REQUIREMENT_TEMPLATES, newRequirement, type JobContext } from "./requirement-templates";

export interface RequirementIssueLike {
  requirementId: string;
  message: string;
}

export function RequirementsEditor({
  value,
  onChange,
  ctx,
  issues = [],
  disabled,
}: {
  value: Requirement[];
  onChange: (next: Requirement[]) => void;
  ctx: JobContext;
  issues?: RequirementIssueLike[];
  disabled?: boolean;
}) {
  const update = (id: string, patch: Partial<Requirement>) => onChange(value.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (idx: number, dir: -1 | 1) => {
    const next = [...value];
    const [item] = next.splice(idx, 1);
    next.splice(idx + dir, 0, item);
    onChange(next.map((r, i) => ({ ...r, order: i })));
  };
  const remove = (id: string) => onChange(value.filter((r) => r.id !== id).map((r, i) => ({ ...r, order: i })));
  const essentials = value.filter((r) => r.kind === "essential");
  const preferred = value.filter((r) => r.kind === "preferred");
  const totalWeight = preferred.reduce((s, r) => s + r.weight, 0);
  const general = issues.filter((i) => !i.requirementId || !value.some((r) => r.id === i.requirementId));

  const section = (title: string, description: string, items: Requirement[], tone: "essential" | "preferred") => (
    <section aria-label={title} className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            {title} <Badge tone={tone === "essential" ? "navy" : "intelligence"}>{items.length}</Badge>
          </h3>
          <p className="text-[13px] text-muted-foreground">{description}</p>
        </div>
        {tone === "preferred" && items.length ? <p className="text-xs text-muted-foreground">Weights are relative (total {totalWeight})</p> : null}
      </div>
      {items.length === 0 ? <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-[13px] text-muted-foreground">None yet.</p> : null}
      {items.map((r) => {
        const idx = value.findIndex((x) => x.id === r.id);
        return (
          <RequirementCard
            key={r.id}
            req={r}
            ctx={ctx}
            share={tone === "preferred" && totalWeight ? Math.round((r.weight / totalWeight) * 100) : null}
            issues={issues.filter((i) => i.requirementId === r.id).map((i) => i.message)}
            disabled={disabled}
            onChange={(patch) => update(r.id, patch)}
            onRemove={() => remove(r.id)}
            onMoveUp={idx > 0 ? () => move(idx, -1) : undefined}
            onMoveDown={idx < value.length - 1 ? () => move(idx, 1) : undefined}
          />
        );
      })}
    </section>
  );

  return (
    <div className="space-y-6">
      {general.length ? (
        <ul role="alert" className="space-y-1 rounded-lg bg-danger-bg px-4 py-3 text-sm text-danger-fg">
          {general.map((g, i) => (
            <li key={i} className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {g.message}
            </li>
          ))}
        </ul>
      ) : null}
      {section("Must haves", "The minimum to be considered. An unknown answer gets a question to the applicant — never an automatic rejection.", essentials, "essential")}
      {section("Priorities", "What matters most to you. Each applicant's score out of 100 is the weighted share of these they meet: a top priority counts six times a nice-to-have.", preferred, "preferred")}
      {!disabled ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary">
              <Plus /> Add requirement
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-96 w-80 overflow-y-auto">
            {REQUIREMENT_TEMPLATES.map((t) => {
              const unavailable = t.unavailable?.(ctx);
              return (
                <DropdownMenuItem key={t.key} disabled={!!unavailable} onSelect={() => onChange([...value, newRequirement(t, ctx, value.length)])}>
                  <span>
                    <span className="block font-medium">{t.label}</span>
                    <span className="block text-xs text-muted-foreground">{unavailable ?? t.description}</span>
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}

function RequirementCard({
  req,
  ctx,
  share,
  issues,
  disabled,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
}: {
  req: Requirement;
  ctx: JobContext;
  share: number | null;
  issues: string[];
  disabled?: boolean;
  onChange: (patch: Partial<Requirement>) => void;
  onRemove: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const fairness = checkCriterionText(req.label);
  const setSpec = (spec: RequirementSpec) => onChange({ spec });
  const id = req.id;
  return (
    <div className={cn("rounded-xl border bg-surface p-4", issues.length || fairness.length ? "border-danger-fg/50" : "border-border")}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="outline">{CRITERION_TYPE_LABELS[req.spec.type]}</Badge>
            <div role="radiogroup" aria-label="How much it matters" className="inline-flex flex-wrap rounded-md border border-border p-0.5">
              {PRIORITY_LEVELS.map((l) => {
                const on = priorityOf(req) === l.value;
                return (
                  <button
                    key={l.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={disabled}
                    onClick={() => onChange(l.value === "must" ? { kind: "essential", weight: 0 } : { kind: "preferred", weight: l.weight })}
                    className={cn(
                      "rounded px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                      on ? (l.value === "must" ? "bg-navy text-navy-foreground" : "bg-intelligence-solid text-white dark:text-background") : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>
          </div>
          <Field label="Requirement" htmlFor={`${id}-label`}>
            <Input id={`${id}-label`} value={req.label} disabled={disabled} onChange={(e) => onChange({ label: e.target.value })} />
          </Field>
          <SpecEditor id={id} spec={req.spec} ctx={ctx} disabled={disabled} skillVocabulary={req.attribute === "skills"} onChange={setSpec} />
          {req.kind === "preferred" ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[13px]">
                <label htmlFor={`${id}-weight`} className="font-medium">
                  Fine-tune weight
                </label>
                <span className="text-muted-foreground tabular-nums">
                  {req.weight}
                  {share !== null ? ` · ${share}% of preference score` : ""}
                </span>
              </div>
              <Slider
                id={`${id}-weight`}
                min={5}
                max={100}
                step={5}
                value={[req.weight]}
                disabled={disabled}
                onValueChange={(v) => onChange({ weight: v[0] })}
                aria-label={`Weight for ${req.label}`}
              />
            </div>
          ) : null}
          {[...fairness.map((f) => f.message), ...issues].map((m, i) => (
            <p key={i} role="alert" className="flex items-start gap-1.5 text-[13px] text-danger-fg">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {m}
            </p>
          ))}
        </div>
        {!disabled ? (
          <div className="flex gap-1 sm:flex-col">
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Move up" disabled={!onMoveUp} onClick={onMoveUp}>
              <ArrowUp />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Move down" disabled={!onMoveDown} onClick={onMoveDown}>
              <ArrowDown />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${req.label}`} onClick={onRemove}>
              <Trash2 />
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ListInput({
  id,
  label,
  value,
  onChange,
  disabled,
  hint,
  suggestions,
}: {
  id: string;
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
  hint?: string;
  suggestions?: (query: string, exclude: string[]) => string[];
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const matches = suggestions && query.trim().length >= 2 ? suggestions(query, value) : [];
  return (
    <Field label={label} htmlFor={id} hint={hint ?? "Separate with commas"}>
      <Input
        id={id}
        value={draft ?? value.join(", ")}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft === null) return;
          onChange(
            Array.from(
              new Set(
                draft
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              ),
            ),
          );
          setDraft(null);
        }}
      />
      {suggestions ? (
        <div className="relative mt-2">
          <Input aria-label="Find a shared skill" value={query} disabled={disabled} placeholder="Find a skill, such as inventory" onChange={(e) => setQuery(e.target.value)} />
          {matches.length ? (
            <ul className="absolute z-10 mt-1 max-h-40 w-full overflow-auto rounded-md border border-border bg-surface py-1 shadow-md">
              {matches.map((option) => (
                <li key={option}>
                  <button
                    type="button"
                    className="w-full px-3 py-1.5 text-left text-sm hover:bg-surface-subtle"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange([...value, option]);
                      setDraft(null);
                      setQuery("");
                    }}
                  >
                    {option}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Field>
  );
}

function SlotEditor({ id, slot, onChange, disabled }: { id: string; slot: AvailabilitySlot; onChange: (s: AvailabilitySlot) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <Field label="Day" htmlFor={`${id}-day`}>
        <Select id={`${id}-day`} value={slot.day} disabled={disabled} onChange={(e) => onChange({ ...slot, day: e.target.value as Weekday })}>
          {WEEKDAYS.map((d) => (
            <option key={d} value={d}>
              {DAY_LABELS[d].long}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="From" htmlFor={`${id}-start`}>
        <Input
          id={`${id}-start`}
          type="time"
          step={900}
          value={minutesToInput(slot.start)}
          disabled={disabled}
          onChange={(e) => onChange({ ...slot, start: inputToMinutes(e.target.value) ?? slot.start })}
        />
      </Field>
      <Field label="Until" htmlFor={`${id}-end`}>
        <Input id={`${id}-end`} type="time" step={900} value={minutesToInput(slot.end)} disabled={disabled} onChange={(e) => onChange({ ...slot, end: inputToMinutes(e.target.value) ?? slot.end })} />
      </Field>
    </div>
  );
}

function num(v: string): number | undefined {
  if (v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function SpecEditor({
  id,
  spec,
  ctx,
  onChange,
  disabled,
  skillVocabulary = false,
}: {
  id: string;
  spec: RequirementSpec;
  ctx: JobContext;
  onChange: (s: RequirementSpec) => void;
  disabled?: boolean;
  skillVocabulary?: boolean;
}) {
  switch (spec.type) {
    case "yes_no":
      return (
        <Field label="Required answer" htmlFor={`${id}-expected`}>
          <Select id={`${id}-expected`} value={spec.expected ? "yes" : "no"} disabled={disabled} onChange={(e) => onChange({ ...spec, expected: e.target.value === "yes" })}>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </Select>
        </Field>
      );
    case "single_choice":
    case "multi_choice":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <ListInput
            id={`${id}-options`}
            label="Options"
            value={spec.options}
            disabled={disabled}
            hint={skillVocabulary ? "Related wording still counts, such as stock inventory for stock control" : undefined}
            suggestions={skillVocabulary ? searchSkills : undefined}
            onChange={(options) => {
              const added = options.filter((option) => !spec.options.includes(option));
              onChange({ ...spec, options, accepted: [...spec.accepted.filter((option) => options.includes(option)), ...added] });
            }}
          />
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium">Accepted</legend>
            <div className="flex flex-wrap gap-1.5">
              {spec.options.map((o) => {
                const on = spec.accepted.includes(o);
                return (
                  <button
                    key={o}
                    type="button"
                    disabled={disabled}
                    aria-pressed={on}
                    onClick={() => onChange({ ...spec, accepted: on ? spec.accepted.filter((a) => a !== o) : [...spec.accepted, o] })}
                    className={cn("rounded-full border px-2.5 py-0.5 text-xs", on ? "border-primary bg-primary-soft text-primary" : "border-border text-muted-foreground")}
                  >
                    {o}
                  </button>
                );
              })}
            </div>
            {spec.type === "multi_choice" ? (
              <label className="mt-2 flex items-center gap-2 text-[13px]">
                At least
                <Input
                  type="number"
                  min={1}
                  max={Math.max(1, spec.accepted.length)}
                  className="h-8 w-16"
                  value={spec.minMatches}
                  disabled={disabled}
                  onChange={(e) => onChange({ ...spec, minMatches: Math.max(1, Number(e.target.value) || 1) })}
                />
                of the accepted options
              </label>
            ) : null}
          </fieldset>
        </div>
      );
    case "numeric":
      return (
        <div className="grid grid-cols-3 gap-2">
          <Field label="Minimum" htmlFor={`${id}-min`}>
            <Input id={`${id}-min`} type="number" min={0} value={spec.min ?? ""} disabled={disabled} onChange={(e) => onChange({ ...spec, min: num(e.target.value) })} />
          </Field>
          <Field label="Maximum" htmlFor={`${id}-max`}>
            <Input id={`${id}-max`} type="number" min={0} value={spec.max ?? ""} disabled={disabled} onChange={(e) => onChange({ ...spec, max: num(e.target.value) })} />
          </Field>
          <Field label="Unit" htmlFor={`${id}-unit`}>
            <Input id={`${id}-unit`} value={spec.unit ?? ""} disabled={disabled} onChange={(e) => onChange({ ...spec, unit: e.target.value || undefined })} />
          </Field>
        </div>
      );
    case "date":
      return (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Can start no earlier than" htmlFor={`${id}-earliest`}>
            <Input id={`${id}-earliest`} type="date" value={spec.earliest ?? ""} disabled={disabled} onChange={(e) => onChange({ ...spec, earliest: e.target.value || undefined })} />
          </Field>
          <Field label="Can start by" htmlFor={`${id}-latest`}>
            <Input id={`${id}-latest`} type="date" value={spec.latest ?? ""} disabled={disabled} onChange={(e) => onChange({ ...spec, latest: e.target.value || undefined })} />
          </Field>
        </div>
      );
    case "time_range":
      return <SlotEditor id={id} slot={spec.slot} disabled={disabled} onChange={(slot) => onChange({ ...spec, slot })} />;
    case "weekly_availability":
      return (
        <div className="space-y-2">
          {spec.slots.map((s, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="flex-1">
                <SlotEditor id={`${id}-s${i}`} slot={s} disabled={disabled} onChange={(slot) => onChange({ ...spec, slots: spec.slots.map((x, j) => (j === i ? slot : x)) })} />
              </div>
              {!disabled && spec.slots.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove shift"
                  onClick={() => onChange({ ...spec, slots: spec.slots.filter((_, j) => j !== i), minSlots: Math.min(spec.minSlots, spec.slots.length - 1) })}
                >
                  <Trash2 />
                </Button>
              ) : null}
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {!disabled ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...spec, slots: [...spec.slots, { day: "sun", start: 600, end: 1080 }] })}>
                <Plus /> Add shift
              </Button>
            ) : null}
            <label className="flex items-center gap-2 text-[13px]">
              Must cover at least
              <Input
                type="number"
                min={1}
                max={spec.slots.length}
                className="h-8 w-16"
                value={spec.minSlots}
                disabled={disabled}
                onChange={(e) => onChange({ ...spec, minSlots: Math.min(spec.slots.length, Math.max(1, Number(e.target.value) || 1)) })}
              />
              of {spec.slots.length} shifts
            </label>
          </div>
        </div>
      );
    case "location_radius":
      return (
        <div className="grid grid-cols-[1fr_120px] gap-2">
          <Field label="From" htmlFor={`${id}-center`} hint="The job location">
            <Input id={`${id}-center`} value={spec.center.label} disabled />
          </Field>
          <Field label="Radius (km)" htmlFor={`${id}-radius`}>
            <Input
              id={`${id}-radius`}
              type="number"
              min={1}
              max={500}
              value={spec.radiusKm}
              disabled={disabled}
              onChange={(e) => onChange({ ...spec, center: spec.center.label ? spec.center : ctx.location, radiusKm: Math.max(1, Number(e.target.value) || 1) })}
            />
          </Field>
        </div>
      );
    case "text":
      return (
        <ListInput
          id={`${id}-keywords`}
          label="Keywords to highlight (optional)"
          hint="Free-text answers are always reviewed by a person."
          value={spec.keywords}
          disabled={disabled}
          onChange={(keywords) => onChange({ ...spec, keywords })}
        />
      );
    case "qualification":
      return (
        <div className="space-y-2">
          <ListInput
            id={`${id}-names`}
            label="Accepted qualifications"
            hint="Any of these satisfies the requirement"
            value={spec.names}
            disabled={disabled}
            onChange={(names) => onChange({ ...spec, names })}
          />
          <div className="flex flex-wrap gap-4 text-[13px]">
            <label className="flex items-center gap-2">
              <Switch checked={spec.mustBeCurrent} disabled={disabled} onCheckedChange={(v) => onChange({ ...spec, mustBeCurrent: v })} /> Must be current (not expired)
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={spec.requireEvidence} disabled={disabled} onCheckedChange={(v) => onChange({ ...spec, requireEvidence: v })} /> Evidence required
            </label>
          </div>
        </div>
      );
    case "document":
      return (
        <Field label="Document type" htmlFor={`${id}-doc`}>
          <Input id={`${id}-doc`} value={spec.documentType} disabled={disabled} onChange={(e) => onChange({ ...spec, documentType: e.target.value })} />
        </Field>
      );
    case "salary_range":
      return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Field label="Minimum" htmlFor={`${id}-smin`}>
            <Input id={`${id}-smin`} type="number" min={0} value={spec.min} disabled={disabled} onChange={(e) => onChange({ ...spec, min: Number(e.target.value) || 0 })} />
          </Field>
          <Field label="Maximum" htmlFor={`${id}-smax`}>
            <Input id={`${id}-smax`} type="number" min={0} value={spec.max} disabled={disabled} onChange={(e) => onChange({ ...spec, max: Number(e.target.value) || 0 })} />
          </Field>
          <Field label="Currency" htmlFor={`${id}-cur`}>
            <Input id={`${id}-cur`} value={spec.currency} maxLength={3} disabled={disabled} onChange={(e) => onChange({ ...spec, currency: e.target.value.toUpperCase() })} />
          </Field>
          <Field label="Period" htmlFor={`${id}-per`}>
            <Select id={`${id}-per`} value={spec.period} disabled={disabled} onChange={(e) => onChange({ ...spec, period: e.target.value as typeof spec.period })}>
              <option value="hour">per hour</option>
              <option value="week">per week</option>
              <option value="month">per month</option>
              <option value="year">per year</option>
            </Select>
          </Field>
        </div>
      );
  }
}
