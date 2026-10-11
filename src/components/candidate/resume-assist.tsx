"use client";

import { useState } from "react";
import { FileSearch } from "lucide-react";
import { suggestFromResumeText, type ExperienceSuggestion, type ResumeSuggestions } from "@/lib/extraction/resume-text";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/form-controls";
import { Checkbox } from "@/components/ui/primitives";

export interface AcceptedSuggestions {
  skills: string[];
  qualifications: string[];
  experience: ExperienceSuggestion[];
  yearsExperience: number | null;
}

type Key = `skill:${number}` | `qual:${number}` | `exp:${number}` | "years";

function SuggestionRow({ checked, onChange, label, evidence }: { checked: boolean; onChange: (on: boolean) => void; label: string; evidence: string }) {
  return (
    <li>
      <label className="flex items-start gap-2.5 rounded-lg border border-border px-3 py-2">
        <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(c) => onChange(c === true)} />
        <span className="min-w-0">
          <span className="block text-sm font-medium">{label}</span>
          <span className="block truncate text-xs text-muted-foreground">Found in: “{evidence}”</span>
        </span>
      </label>
    </li>
  );
}

export function ResumeAssist({ known, onApply }: { known: { skills: string[]; qualifications: string[] }; onApply: (accepted: AcceptedSuggestions) => void }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ResumeSuggestions | null>(null);
  const [picked, setPicked] = useState<Set<Key>>(new Set());

  const analyse = () => {
    const r = suggestFromResumeText(text, known);
    setResult(r);
    setPicked(new Set());
  };
  const toggle = (k: Key, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(k);
      else next.delete(k);
      return next;
    });

  const total = result ? result.skills.length + result.qualifications.length + result.experience.length + (result.yearsExperience ? 1 : 0) : 0;

  const apply = () => {
    if (!result) return;
    onApply({
      skills: result.skills.filter((_, i) => picked.has(`skill:${i}`)).map((s) => s.value),
      qualifications: result.qualifications.filter((_, i) => picked.has(`qual:${i}`)).map((s) => s.value),
      experience: result.experience.filter((_, i) => picked.has(`exp:${i}`)).map((s) => s.value),
      yearsExperience: picked.has("years") && result.yearsExperience ? result.yearsExperience.value : null,
    });
    setResult(null);
    setText("");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileSearch className="size-4 text-intelligence" aria-hidden /> Pre-fill from your resume
        </CardTitle>
        <CardDescription>
          Paste your resume text to get suggestions. This uses keyword and date matching in your browser — it isn&apos;t AI, the text isn&apos;t uploaded, and nothing is added until you tick it.
          Personal details like age or nationality are never extracted.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!result ? (
          <>
            <label htmlFor="resume-text" className="sr-only">
              Resume text
            </label>
            <Textarea
              id="resume-text"
              rows={5}
              maxLength={20000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"e.g.\nShift Supervisor, Bean Street Café   Mar 2022 – Present\nBarista, Harbour Coffee   2019 – 2022\nRSA, First Aid"}
            />
            <Button type="button" variant="secondary" disabled={text.trim().length < 20} onClick={analyse}>
              Find suggestions
            </Button>
          </>
        ) : total === 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">No new skills, qualifications or dated roles were recognised. You can add them manually below.</p>
            <Button type="button" variant="secondary" onClick={() => setResult(null)}>
              Try different text
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {result.skills.length ? (
              <fieldset>
                <legend className="mb-2 text-[13px] font-medium">Skills</legend>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {result.skills.map((s, i) => (
                    <SuggestionRow key={s.value} checked={picked.has(`skill:${i}`)} onChange={(on) => toggle(`skill:${i}`, on)} label={s.value} evidence={s.evidence} />
                  ))}
                </ul>
              </fieldset>
            ) : null}
            {result.qualifications.length ? (
              <fieldset>
                <legend className="mb-2 text-[13px] font-medium">Qualifications & licences</legend>
                <p className="mb-2 text-xs text-muted-foreground">Added without an expiry date or issuer — fill those in below so employers can see they&apos;re current.</p>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {result.qualifications.map((s, i) => (
                    <SuggestionRow key={s.value} checked={picked.has(`qual:${i}`)} onChange={(on) => toggle(`qual:${i}`, on)} label={s.value} evidence={s.evidence} />
                  ))}
                </ul>
              </fieldset>
            ) : null}
            {result.experience.length ? (
              <fieldset>
                <legend className="mb-2 text-[13px] font-medium">Roles</legend>
                <ul className="grid gap-2">
                  {result.experience.map((s, i) => (
                    <SuggestionRow
                      key={i}
                      checked={picked.has(`exp:${i}`)}
                      onChange={(on) => toggle(`exp:${i}`, on)}
                      label={`${s.value.title} · ${s.value.employer} (${s.value.startDate.slice(0, 7)} – ${s.value.endDate?.slice(0, 7) ?? "present"})`}
                      evidence={s.evidence}
                    />
                  ))}
                </ul>
              </fieldset>
            ) : null}
            {result.yearsExperience ? (
              <ul>
                <SuggestionRow
                  checked={picked.has("years")}
                  onChange={(on) => toggle("years", on)}
                  label={`Set years of experience to ${result.yearsExperience.value}`}
                  evidence={result.yearsExperience.evidence}
                />
              </ul>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={picked.size === 0} onClick={apply}>
                Add {picked.size || ""} selected to my profile
              </Button>
              <Button type="button" variant="ghost" onClick={() => setResult(null)}>
                Back
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Added items appear in the form below. Review them, then save your profile.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
