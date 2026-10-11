"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { SUPPORTED_CURRENCIES } from "@/lib/domain/currencies";
import type { PipelineStageDef } from "@/lib/domain/types";
import { resetDemoData, updateOrgSettings, type OrgSettingsInput } from "@/server/actions/settings";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ConfirmDialog } from "@/components/ui/overlay";
import { Checkbox, Switch } from "@/components/ui/primitives";

const LOCKED_SENSITIVE = new Set(["offer", "hired"]);

export function SettingsForm({ initial, stages, timezones, autopilotAvailable }: { initial: OrgSettingsInput; stages: PipelineStageDef[]; timezones: string[]; autopilotAvailable: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState(initial);
  const set = <K extends keyof OrgSettingsInput>(k: K, value: OrgSettingsInput[K]) => setV((prev) => ({ ...prev, [k]: value }));
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);

  const save = () =>
    start(async () => {
      const res = await updateOrgSettings(v);
      if (!res.ok) return void toast.error(res.error);
      toast.success("Settings saved");
      router.refresh();
    });

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>Organisation</CardTitle>
          <CardDescription>Time zone is used for interview times and analytics periods. Currency is the default for new jobs and staffing plans.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field label="Name" htmlFor="org-name" className="sm:col-span-3">
            <Input id="org-name" value={v.name} maxLength={80} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field label="Time zone" htmlFor="org-tz" className="sm:col-span-2">
            <Select id="org-tz" value={v.timezone} onChange={(e) => set("timezone", e.target.value)}>
              {timezones.map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replaceAll("_", " ")}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Default currency" htmlFor="org-currency">
            <Select id="org-currency" value={v.defaultCurrency} onChange={(e) => set("defaultCurrency", e.target.value as OrgSettingsInput["defaultCurrency"])}>
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Missing Information Autopilot</CardTitle>
          <CardDescription>
            When an application is missing information for an essential requirement, Autopilot asks the candidate the specific question. It never rejects anyone — unknown information stays unknown
            until answered.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex items-start gap-3">
            <Switch checked={v.clarificationAutopilot} onCheckedChange={(c) => set("clarificationAutopilot", c)} disabled={!autopilotAvailable} aria-describedby="autopilot-hint" />
            <span>
              <span className="block text-sm font-medium">Send clarification questions automatically</span>
              <span id="autopilot-hint" className="block text-[13px] text-muted-foreground">
                {autopilotAvailable
                  ? "Questions go out as soon as an application arrives. Recruiters can always send them manually."
                  : "Not included in your current plan. Recruiters can still send questions manually."}
              </span>
            </span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Response window (days)" htmlFor="org-days" hint="Shown to candidates as the date to reply by.">
              <Input
                id="org-days"
                type="number"
                min={1}
                max={14}
                value={v.clarificationResponseDays}
                onChange={(e) => set("clarificationResponseDays", Math.max(1, Math.min(14, Number(e.target.value) || 1)))}
              />
            </Field>
            <Field label="Automatic reminders" hint="Requires a scheduled job, which isn't configured in this environment. No reminders are sent automatically.">
              <Input value="Not running" disabled />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pipeline permissions</CardTitle>
          <CardDescription>
            Moving an application into a protected stage needs recruiter-level permission. Hiring managers can recommend, but can&apos;t move candidates into these stages. Offer and Hired are always
            protected.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 sm:grid-cols-3">
            {stages.map((s) => {
              const locked = LOCKED_SENSITIVE.has(s.id);
              const checked = locked || v.sensitiveStages.includes(s.id);
              return (
                <li key={s.id}>
                  <label className="flex items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-sm">
                    <Checkbox checked={checked} disabled={locked} onCheckedChange={(c) => set("sensitiveStages", c ? [...v.sensitiveStages, s.id] : v.sensitiveStages.filter((x) => x !== s.id))} />
                    {s.label}
                  </label>
                </li>
              );
            })}
          </ul>
        </CardContent>
        <CardFooter className="justify-end gap-2">
          <Button type="button" variant="ghost" disabled={!dirty || pending} onClick={() => setV(initial)}>
            Discard
          </Button>
          <Button type="submit" disabled={!dirty || pending}>
            {pending ? "Saving…" : "Save settings"}
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

export function ResetDemoButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ConfirmDialog
      trigger={
        <Button variant="secondary" disabled={pending}>
          <RotateCcw aria-hidden /> Reset demo data
        </Button>
      }
      title="Reset all demo data?"
      description="Every organisation, job, application and change made in this demo is restored to the original seed data. This can't be undone."
      confirmLabel="Reset demo"
      destructive
      onConfirm={() =>
        start(async () => {
          const res = await resetDemoData();
          if (!res.ok) return void toast.error(res.error);
          toast.success("Demo data restored");
          router.push("/employer/dashboard");
          router.refresh();
        })
      }
    />
  );
}
