"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Save, Trash2, X } from "lucide-react";
import type { EvidenceSource } from "@/lib/domain/types";
import { LOCATION_PRESETS } from "@/lib/jobs/details";
import { SEARCH_STATUS_LABELS } from "@/lib/domain/labels";
import { updateProfile, type ProfileInput } from "@/server/actions/candidate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ResumeAssist, type AcceptedSuggestions } from "./resume-assist";

type Experience = ProfileInput["experience"][number] & { source?: EvidenceSource };
type Qualification = ProfileInput["qualifications"][number] & { source?: EvidenceSource };
export type ProfileFormValue = Omit<ProfileInput, "experience" | "qualifications"> & { experience: Experience[]; qualifications: Qualification[] };

const SOURCE_LABEL: Partial<Record<EvidenceSource, string>> = {
  resume_extracted: "From resume",
  evidence_uploaded: "Evidence uploaded",
  self_reported: "Self-reported",
  clarification: "Confirmed in an answer",
};

export function ProfileEditor({ initial }: { initial: ProfileFormValue }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [skill, setSkill] = useState("");
  const [pending, start] = useTransition();
  const set = <K extends keyof ProfileFormValue>(k: K, val: ProfileFormValue[K]) => setV({ ...v, [k]: val });

  const addSkill = () => {
    const s = skill.trim();
    if (s && !v.skills.some((x) => x.toLowerCase() === s.toLowerCase())) set("skills", [...v.skills, s].slice(0, 40));
    setSkill("");
  };

  const save = () =>
    start(async () => {
      const res = await updateProfile({ ...v, experience: v.experience.map(({ source: _s, ...e }) => e), qualifications: v.qualifications.map(({ source: _s, ...q }) => q) });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Profile saved");
      router.refresh();
    });

  const applySuggestions = (a: AcceptedSuggestions) =>
    setV((prev) => ({
      ...prev,
      skills: Array.from(new Set([...prev.skills, ...a.skills])).slice(0, 40),
      qualifications: [...prev.qualifications, ...a.qualifications.map((name) => ({ name, issuer: "", expiresAt: "" }))].slice(0, 20),
      experience: [
        ...prev.experience,
        ...a.experience.map((e) => ({ title: e.title, employer: e.employer, industry: "", startDate: e.startDate, endDate: e.endDate ?? "", responsibilities: "" })),
      ].slice(0, 20),
      yearsExperience: a.yearsExperience ?? prev.yearsExperience,
    }));

  return (
    <div className="space-y-6">
      <ResumeAssist known={{ skills: v.skills, qualifications: v.qualifications.map((q) => q.name) }} onApply={applySuggestions} />
      <Card>
        <CardHeader>
          <CardTitle>Basics</CardTitle>
          <CardDescription>Shared with an employer only when you apply, or — if you opt in — as a privacy-preserving preview on the marketplace.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field label="Full name" htmlFor="p-name" required>
            <Input id="p-name" autoComplete="name" value={v.fullName} onChange={(e) => set("fullName", e.target.value)} />
          </Field>
          <Field label="Preferred name" htmlFor="p-pref" required>
            <Input id="p-pref" value={v.preferredName} onChange={(e) => set("preferredName", e.target.value)} />
          </Field>
          <Field label="Phone" htmlFor="p-phone" hint="Only shared with employers you apply to.">
            <Input id="p-phone" type="tel" autoComplete="tel" value={v.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
          </Field>
          <Field label="Job search status" htmlFor="p-status">
            <Select id="p-status" value={v.searchStatus} onChange={(e) => set("searchStatus", e.target.value as ProfileFormValue["searchStatus"])}>
              {Object.entries(SEARCH_STATUS_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Headline" htmlFor="p-headline" className="md:col-span-2">
            <Input id="p-headline" maxLength={160} value={v.headline} onChange={(e) => set("headline", e.target.value)} placeholder="e.g. Retail & café all-rounder" />
          </Field>
          <Field label="About you" htmlFor="p-summary" className="md:col-span-2">
            <Textarea id="p-summary" rows={3} maxLength={2000} value={v.summary} onChange={(e) => set("summary", e.target.value)} />
          </Field>
          <Field label="Region" htmlFor="p-region" hint="Used to estimate commute distance.">
            <Select id="p-region" value={String(v.locationPreset)} onChange={(e) => set("locationPreset", Number(e.target.value))}>
              {LOCATION_PRESETS.map((p, i) => (
                <option key={p.label} value={i}>
                  {p.city}, {p.country}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Suburb or area" htmlFor="p-suburb" required>
            <Input id="p-suburb" value={v.locationLabel} onChange={(e) => set("locationLabel", e.target.value)} />
          </Field>
          <Field label="Work rights" htmlFor="p-rights" hint="Only asked because some roles legally require it. You can leave this unanswered.">
            <Select id="p-rights" value={v.workRights === null ? "" : v.workRights ? "yes" : "no"} onChange={(e) => set("workRights", e.target.value === "" ? null : e.target.value === "yes")}>
              <option value="">Prefer to answer per job</option>
              <option value="yes">I have work rights in my region</option>
              <option value="no">I don&apos;t currently have work rights</option>
            </Select>
          </Field>
          <Field label="Years of relevant experience" htmlFor="p-years">
            <Input id="p-years" type="number" min={0} max={60} value={String(v.yearsExperience)} onChange={(e) => set("yearsExperience", Number(e.target.value))} className="max-w-32" />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Skills</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="flex flex-wrap gap-1.5" aria-label="Your skills">
            {v.skills.map((s) => (
              <li key={s}>
                <Badge tone="neutral" className="gap-1 py-1 pr-1">
                  {s}
                  <button
                    type="button"
                    aria-label={`Remove ${s}`}
                    className="rounded p-0.5 hover:bg-border"
                    onClick={() =>
                      set(
                        "skills",
                        v.skills.filter((x) => x !== s),
                      )
                    }
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              </li>
            ))}
            {v.skills.length === 0 ? <li className="text-sm text-muted-foreground">No skills added yet.</li> : null}
          </ul>
          <div className="flex gap-2">
            <label htmlFor="p-skill" className="sr-only">
              Add a skill
            </label>
            <Input
              id="p-skill"
              value={skill}
              maxLength={60}
              placeholder="Add a skill and press Enter"
              onChange={(e) => setSkill(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addSkill();
                }
              }}
              className="max-w-sm"
            />
            <Button type="button" variant="secondary" onClick={addSkill}>
              Add
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>Experience</CardTitle>
            <CardDescription>Edited entries are marked as self-reported.</CardDescription>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={v.experience.length >= 20}
            onClick={() => set("experience", [...v.experience, { title: "", employer: "", industry: "", startDate: "", endDate: "", responsibilities: "" }])}
          >
            <Plus /> Add role
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {v.experience.map((e, i) => {
            const upd = (patch: Partial<Experience>) =>
              set(
                "experience",
                v.experience.map((x, j) => (j === i ? { ...x, ...patch, source: undefined } : x)),
              );
            return (
              <div key={e.id ?? `new-${i}`} className="grid gap-3 rounded-lg border border-border p-4 md:grid-cols-2">
                <div className="flex items-center justify-between md:col-span-2">
                  {e.source ? <Badge tone="outline">{SOURCE_LABEL[e.source] ?? e.source}</Badge> : <Badge tone="outline">Self-reported</Badge>}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove role ${e.title || i + 1}`}
                    onClick={() =>
                      set(
                        "experience",
                        v.experience.filter((_, j) => j !== i),
                      )
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
                <Field label="Job title" htmlFor={`e-${i}-t`} required>
                  <Input id={`e-${i}-t`} value={e.title} onChange={(ev) => upd({ title: ev.target.value })} />
                </Field>
                <Field label="Employer" htmlFor={`e-${i}-e`} required>
                  <Input id={`e-${i}-e`} value={e.employer} onChange={(ev) => upd({ employer: ev.target.value })} />
                </Field>
                <Field label="Industry" htmlFor={`e-${i}-i`} required>
                  <Input id={`e-${i}-i`} value={e.industry} onChange={(ev) => upd({ industry: ev.target.value })} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Start" htmlFor={`e-${i}-s`} required>
                    <Input id={`e-${i}-s`} type="date" value={e.startDate} onChange={(ev) => upd({ startDate: ev.target.value })} />
                  </Field>
                  <Field label="End" htmlFor={`e-${i}-n`} hint="Blank if current">
                    <Input id={`e-${i}-n`} type="date" value={e.endDate ?? ""} onChange={(ev) => upd({ endDate: ev.target.value })} />
                  </Field>
                </div>
                <Field label="What you did" htmlFor={`e-${i}-r`} className="md:col-span-2">
                  <Textarea id={`e-${i}-r`} rows={2} maxLength={1000} value={e.responsibilities} onChange={(ev) => upd({ responsibilities: ev.target.value })} />
                </Field>
              </div>
            );
          })}
          {v.experience.length === 0 ? <p className="text-sm text-muted-foreground">No roles added yet.</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>Qualifications & licences</CardTitle>
            <CardDescription>Nothing is shown as verified unless it has actually been verified.</CardDescription>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={v.qualifications.length >= 20}
            onClick={() => set("qualifications", [...v.qualifications, { name: "", issuer: "", expiresAt: "" }])}
          >
            <Plus /> Add
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {v.qualifications.map((q, i) => {
            const upd = (patch: Partial<Qualification>) =>
              set(
                "qualifications",
                v.qualifications.map((x, j) => (j === i ? { ...x, ...patch, source: undefined } : x)),
              );
            return (
              <div key={i} className="grid items-end gap-3 rounded-lg border border-border p-3 md:grid-cols-[1fr_1fr_160px_auto]">
                <Field label="Name" htmlFor={`q-${i}-n`} required>
                  <Input id={`q-${i}-n`} value={q.name} onChange={(ev) => upd({ name: ev.target.value })} />
                </Field>
                <Field label="Issuer" htmlFor={`q-${i}-i`}>
                  <Input id={`q-${i}-i`} value={q.issuer ?? ""} onChange={(ev) => upd({ issuer: ev.target.value })} />
                </Field>
                <Field label="Expires" htmlFor={`q-${i}-x`}>
                  <Input id={`q-${i}-x`} type="date" value={q.expiresAt ?? ""} onChange={(ev) => upd({ expiresAt: ev.target.value })} />
                </Field>
                <div className="flex items-center gap-2 pb-1">
                  {q.source ? <Badge tone="outline">{SOURCE_LABEL[q.source] ?? q.source}</Badge> : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${q.name || "qualification"}`}
                    onClick={() =>
                      set(
                        "qualifications",
                        v.qualifications.filter((_, j) => j !== i),
                      )
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            );
          })}
          {v.qualifications.length === 0 ? <p className="text-sm text-muted-foreground">No qualifications added yet.</p> : null}
        </CardContent>
      </Card>

      <div className="sticky bottom-4 flex justify-end">
        <Button size="lg" onClick={save} disabled={pending} className="shadow-lg">
          <Save /> {pending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </div>
  );
}
