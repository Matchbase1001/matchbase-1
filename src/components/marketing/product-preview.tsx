"use client";

import { useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import type { Facts, Requirement, WeeklyAvailability } from "@/lib/domain/types";
import { evaluateApplication } from "@/lib/matching/evaluate";
import { emptyAvailability, hm } from "@/lib/domain/time";
import { EssentialBadge, ScoreMeter } from "@/components/matching/status";
import { Slider, Switch } from "@/components/ui/primitives";
import { Avatar } from "@/components/ui/misc";

/** Illustrative sample applicants. Scores are computed live by the real matching engine. */
function av(sat: [number, number | null] | null, weekdays: boolean): WeeklyAvailability {
  const a = emptyAvailability("Australia/Sydney");
  for (const d of ["mon", "tue", "wed", "thu", "fri"] as const) a.days[d] = weekdays ? { status: "available", blocks: [{ start: hm(9), end: hm(21) }] } : { status: "unavailable", blocks: [] };
  a.days.sat = sat ? { status: "available", blocks: [{ start: hm(sat[0]), end: sat[1] === null ? null : hm(sat[1]) }] } : { status: "unavailable", blocks: [] };
  return a;
}
const at = "2026-01-01T00:00:00Z";
const f = (years: number, pay: number, availability: WeeklyAvailability, skills: string[]): Facts => ({
  work_rights: { value: { kind: "boolean", value: true }, source: "self_reported", updatedAt: at },
  years_experience: { value: { kind: "number", value: years }, source: "self_reported", updatedAt: at },
  salary_expectation: { value: { kind: "money", value: { amount: pay, currency: "AUD", period: "hour" } }, source: "self_reported", updatedAt: at },
  availability: { value: { kind: "availability", value: availability }, source: "self_reported", updatedAt: at },
  skills: { value: { kind: "choices", value: skills }, source: "self_reported", updatedAt: at },
});
const SAMPLE = [
  { id: "1", name: "Amara Okafor", facts: f(3, 31, av([9, 21], true), ["Customer service", "Cash handling", "Stock control"]) },
  { id: "2", name: "Leo Tran", facts: f(1, 29, av([10, null], true), ["Customer service", "Visual merchandising"]) },
  { id: "3", name: "Priya Nair", facts: f(5, 34, av([8, 20], false), ["Customer service", "Cash handling", "Visual merchandising", "Stock control"]) },
  { id: "4", name: "Jonah Park", facts: f(0, 28, av([12, 22], true), ["Cash handling"]) },
  { id: "5", name: "Sofia Reyes", facts: f(2, 30, av([9, 17], true), ["Customer service", "Cash handling"]) },
  { id: "6", name: "Ethan Clarke", facts: f(4, 35, av(null, true), ["Customer service", "Stock control"]) },
];

export function ProductPreview() {
  const [satEssential, setSatEssential] = useState(true);
  const [maxPay, setMaxPay] = useState(32);
  const [minYears, setMinYears] = useState(1);

  const results = useMemo(() => {
    const reqs: Requirement[] = [
      { id: "wr", label: "Right to work", kind: "essential", weight: 0, attribute: "work_rights", spec: { type: "yes_no", expected: true }, order: 0 },
      {
        id: "sat",
        label: "Saturday until 8 PM",
        kind: satEssential ? "essential" : "preferred",
        weight: satEssential ? 0 : 20,
        attribute: "availability",
        spec: { type: "time_range", slot: { day: "sat", start: hm(12), end: hm(20) } },
        order: 1,
      },
      { id: "exp", label: "Retail experience", kind: "preferred", weight: 30, attribute: "years_experience", spec: { type: "numeric", min: minYears, unit: "years" }, order: 2 },
      {
        id: "pay",
        label: "Pay within range",
        kind: "preferred",
        weight: 25,
        attribute: "salary_expectation",
        spec: { type: "salary_range", min: 28, max: maxPay, currency: "AUD", period: "hour" },
        order: 3,
      },
      {
        id: "sk",
        label: "Retail skills",
        kind: "preferred",
        weight: 25,
        attribute: "skills",
        spec: { type: "multi_choice", options: [], accepted: ["Customer service", "Cash handling", "Stock control"], minMatches: 2 },
        order: 4,
      },
    ];
    const order = { meets: 0, needs_review: 1, insufficient_info: 2, does_not_meet: 3 };
    return SAMPLE.map((s) => ({ ...s, r: evaluateApplication({ applicationId: s.id, jobId: "preview", requirementsVersion: 1, requirements: reqs, facts: s.facts }, { now: new Date(at) }) })).sort(
      (a, b) => order[a.r.essential] - order[b.r.essential] || (b.r.preferenceScore ?? 0) - (a.r.preferenceScore ?? 0),
    );
  }, [satEssential, maxPay, minYears]);

  const meets = results.filter((x) => x.r.essential === "meets").length;
  const missing = results.filter((x) => x.r.missing.length > 0).length;

  return (
    <div className="overflow-hidden rounded-3xl border border-card-border bg-surface shadow-card shadow-[0_24px_60px_-24px_rgba(20,33,61,0.35)]">
      <div className="flex items-center justify-between border-b border-border bg-surface-subtle px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="ml-2 text-xs font-medium text-muted-foreground">Retail Team Member · smart shortlist</span>
        </div>
        <span className="text-[11px] text-muted-foreground">Illustrative sample data</span>
      </div>
      <div className="grid md:grid-cols-[220px_1fr]">
        <div className="space-y-5 border-b border-border p-4 md:border-r md:border-b-0">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Try changing requirements</p>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Saturday until 8 PM is essential</span>
            <Switch checked={satEssential} onCheckedChange={setSatEssential} aria-label="Saturday until 8 PM is essential" />
          </label>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span>Max pay</span>
              <span className="font-medium tabular-nums">${maxPay}/hr</span>
            </div>
            <Slider min={29} max={36} step={1} value={[maxPay]} onValueChange={(v) => setMaxPay(v[0])} aria-label="Maximum pay" />
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span>Preferred experience</span>
              <span className="font-medium tabular-nums">{minYears}+ yrs</span>
            </div>
            <Slider min={0} max={5} step={1} value={[minYears]} onValueChange={(v) => setMinYears(v[0])} aria-label="Preferred years of experience" />
          </div>
          <div className="rounded-lg bg-intelligence-soft p-3 text-[13px] text-intelligence-text" aria-live="polite">
            <p className="flex items-center gap-1.5 font-semibold">
              <Sparkles className="size-3.5" aria-hidden /> {meets} of {results.length} meet essentials
            </p>
            <p className="mt-0.5">{missing} need a quick clarification</p>
          </div>
        </div>
        <ul className="@container min-w-0 divide-y divide-border">
          {results.map(({ id, name, r }) => (
            <li key={id} className="flex flex-col gap-2 px-4 py-3 @xl:flex-row @xl:items-center @xl:gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={name} />
                <div className="min-w-0">
                  <p className="text-sm font-medium">{name}</p>
                  <p className="truncate text-xs text-muted-foreground">{r.missing[0] ? `Ask: “${r.missing[0].question}”` : r.criteria.find((c) => c.kind === "preferred")?.explanation}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 pl-11 @xl:w-64 @xl:justify-end @xl:pl-0">
                <EssentialBadge outcome={r.essential} />
                <ScoreMeter score={r.essential === "does_not_meet" ? null : r.preferenceScore} compact />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
