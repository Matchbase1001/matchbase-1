"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { searchSkills, suggestSkills } from "@/lib/domain/skill-match";
import { updateProfileEducation, updateProfileExperience, updateProfileInterests, updateProfileQualifications, updateProfileSkills } from "@/server/actions/candidate";
import type { EducationEntry, ExperienceEntry, QualificationFact } from "@/lib/domain/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { cn, formatDate } from "@/lib/utils";

type RoleDraft = { id?: string; title: string; employer: string; industry: string; startDate: string; endDate: string; responsibilities: string };
type EduDraft = { id?: string; school: string; credential: string; startDate: string; endDate: string; details: string };
type QualDraft = { name: string; issuer: string; expiresAt: string; source?: string };

const SOURCE_LABEL: Record<string, string> = {
  resume_extracted: "From resume",
  evidence_uploaded: "Evidence uploaded",
  self_reported: "Self-reported",
  clarification: "Confirmed in an answer",
  employer_confirmed: "Employer confirmed",
  verified: "Verified",
};

function monthYear(iso?: string) {
  if (!iso) return "";
  return formatDate(iso.slice(0, 10), { month: "short", year: "numeric" });
}

function range(start?: string, end?: string) {
  const from = monthYear(start);
  if (!from) return "";
  return `${from} – ${end ? monthYear(end) : "Present"}`;
}

function day(iso?: string) {
  return iso?.slice(0, 10) ?? "";
}

export function ProfileSections({
  editable,
  experience,
  education,
  skills,
  interests,
  qualifications,
}: {
  editable?: boolean;
  experience: ExperienceEntry[];
  education: EducationEntry[];
  skills: string[];
  interests: string[];
  qualifications?: QualificationFact[];
}) {
  return (
    <>
      <ExperienceSection editable={editable} items={experience} />
      <EducationSection editable={editable} items={education} />
      <TagSection editable={editable} title="Skills" empty="No skills yet." items={skills} save={updateProfileSkills} suggest />
      <TagSection editable={editable} title="Interests" empty="No interests yet." items={interests} save={updateProfileInterests} />
      <QualificationsSection editable={editable} items={qualifications ?? []} />
    </>
  );
}

function SectionFrame({ title, editable, editing, onEdit, children }: { title: string; editable?: boolean; editing?: boolean; onEdit?: () => void; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {editable && !editing ? (
          <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
            <Pencil /> Edit
          </Button>
        ) : null}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function SaveRow({ pending, onCancel }: { pending: boolean; onCancel: () => void }) {
  return (
    <div className="flex gap-2">
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

function ExperienceSection({ editable, items }: { editable?: boolean; items: ExperienceEntry[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<RoleDraft[]>([]);
  const [pending, start] = useTransition();
  if (!editable && items.length === 0) return null;

  const open = () => {
    setDraft(
      items.map((e) => ({
        id: e.id,
        title: e.title,
        employer: e.employer,
        industry: e.industry,
        startDate: day(e.startDate),
        endDate: day(e.endDate),
        responsibilities: e.responsibilities,
      })),
    );
    setEditing(true);
  };

  const save = () =>
    start(async () => {
      const res = await updateProfileExperience(draft);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Experience saved");
      setEditing(false);
      router.refresh();
    });

  return (
    <SectionFrame title="Experience" editable={editable} editing={editing} onEdit={open}>
      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {draft.map((role, i) => (
            <div key={role.id ?? `new-${i}`} className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-2">
              <div className="flex justify-end md:col-span-2">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${role.title || "role"}`} onClick={() => setDraft(draft.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </div>
              <Field label="Job title" htmlFor={`role-${i}-title`} required>
                <Input id={`role-${i}-title`} value={role.title} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
              </Field>
              <Field label="Employer" htmlFor={`role-${i}-employer`} required>
                <Input id={`role-${i}-employer`} value={role.employer} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, employer: e.target.value } : x)))} />
              </Field>
              <Field label="Industry" htmlFor={`role-${i}-industry`} required>
                <Input id={`role-${i}-industry`} value={role.industry} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, industry: e.target.value } : x)))} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Start" htmlFor={`role-${i}-start`} required>
                  <Input id={`role-${i}-start`} type="date" value={role.startDate} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, startDate: e.target.value } : x)))} />
                </Field>
                <Field label="End" htmlFor={`role-${i}-end`} hint="Blank if current">
                  <Input id={`role-${i}-end`} type="date" value={role.endDate} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, endDate: e.target.value } : x)))} />
                </Field>
              </div>
              <Field label="What you did" htmlFor={`role-${i}-did`} className="md:col-span-2">
                <Textarea
                  id={`role-${i}-did`}
                  rows={2}
                  maxLength={1000}
                  value={role.responsibilities}
                  onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, responsibilities: e.target.value } : x)))}
                />
              </Field>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={draft.length >= 20}
            onClick={() => setDraft([...draft, { title: "", employer: "", industry: "", startDate: "", endDate: "", responsibilities: "" }])}
          >
            <Plus /> Add role
          </Button>
          <SaveRow pending={pending} onCancel={() => setEditing(false)} />
        </form>
      ) : items.length ? (
        <ul className="space-y-3">
          {items.map((role) => (
            <li key={role.id}>
              <p className="text-sm font-medium">{role.title}</p>
              <p className="text-[13px] text-muted-foreground">
                {role.employer}
                {role.industry ? ` · ${role.industry}` : ""}
                {range(role.startDate, role.endDate) ? ` · ${range(role.startDate, role.endDate)}` : ""}
              </p>
              {role.responsibilities ? <p className="mt-1 text-sm whitespace-pre-line">{role.responsibilities}</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No experience yet.</p>
      )}
    </SectionFrame>
  );
}

function EducationSection({ editable, items }: { editable?: boolean; items: EducationEntry[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<EduDraft[]>([]);
  const [pending, start] = useTransition();
  if (!editable && items.length === 0) return null;

  const open = () => {
    setDraft(items.map((e) => ({ id: e.id, school: e.school, credential: e.credential, startDate: day(e.startDate), endDate: day(e.endDate), details: e.details })));
    setEditing(true);
  };

  const save = () =>
    start(async () => {
      const res = await updateProfileEducation(draft);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Education saved");
      setEditing(false);
      router.refresh();
    });

  return (
    <SectionFrame title="Education" editable={editable} editing={editing} onEdit={open}>
      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {draft.map((item, i) => (
            <div key={item.id ?? `new-${i}`} className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-2">
              <div className="flex justify-end md:col-span-2">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${item.credential || "education"}`} onClick={() => setDraft(draft.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </div>
              <Field label="School" htmlFor={`edu-${i}-school`} required>
                <Input id={`edu-${i}-school`} value={item.school} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, school: e.target.value } : x)))} />
              </Field>
              <Field label="Qualification" htmlFor={`edu-${i}-credential`} required>
                <Input id={`edu-${i}-credential`} value={item.credential} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, credential: e.target.value } : x)))} />
              </Field>
              <Field label="Start" htmlFor={`edu-${i}-start`}>
                <Input id={`edu-${i}-start`} type="date" value={item.startDate} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, startDate: e.target.value } : x)))} />
              </Field>
              <Field label="End" htmlFor={`edu-${i}-end`} hint="Blank if current">
                <Input id={`edu-${i}-end`} type="date" value={item.endDate} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, endDate: e.target.value } : x)))} />
              </Field>
              <Field label="Details" htmlFor={`edu-${i}-details`} className="md:col-span-2">
                <Textarea id={`edu-${i}-details`} rows={2} maxLength={500} value={item.details} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, details: e.target.value } : x)))} />
              </Field>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={draft.length >= 20}
            onClick={() => setDraft([...draft, { school: "", credential: "", startDate: "", endDate: "", details: "" }])}
          >
            <Plus /> Add education
          </Button>
          <SaveRow pending={pending} onCancel={() => setEditing(false)} />
        </form>
      ) : items.length ? (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id}>
              <p className="text-sm font-medium">{item.credential}</p>
              <p className="text-[13px] text-muted-foreground">
                {item.school}
                {range(item.startDate, item.endDate) ? ` · ${range(item.startDate, item.endDate)}` : ""}
              </p>
              {item.details ? <p className="mt-1 text-sm whitespace-pre-line">{item.details}</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No education yet.</p>
      )}
    </SectionFrame>
  );
}

function TagSection({
  title,
  empty,
  items,
  editable,
  save,
  suggest = false,
}: {
  title: string;
  empty: string;
  items: string[];
  editable?: boolean;
  save: (values: string[]) => Promise<{ ok: true; data?: undefined; message?: string } | { ok: false; error: string }>;
  suggest?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [highlight, setHighlight] = useState(-1);
  const [pending, start] = useTransition();
  if (!editable && items.length === 0) return null;

  const completions = suggest ? searchSkills(text, draft) : [];
  const ideas = suggest && text.trim().length < 2 ? suggestSkills(draft) : [];

  const add = (value = text) => {
    const next = value.trim();
    if (!next) return;
    if (draft.some((item) => item.toLowerCase() === next.toLowerCase())) {
      setText("");
      setHighlight(-1);
      return;
    }
    setDraft([...draft, next].slice(0, 40));
    setText("");
    setHighlight(-1);
  };

  const persist = () =>
    start(async () => {
      const res = await save(draft);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${title} saved`);
      setEditing(false);
      setText("");
      router.refresh();
    });

  return (
    <SectionFrame
      title={title}
      editable={editable}
      editing={editing}
      onEdit={() => {
        setDraft(items);
        setText("");
        setEditing(true);
      }}
    >
      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            persist();
          }}
        >
          <ul className="flex flex-wrap gap-1.5">
            {draft.map((item) => (
              <li key={item}>
                <Badge tone="neutral" className="gap-1 py-1 pr-1">
                  {item}
                  <button type="button" aria-label={`Remove ${item}`} className="rounded p-0.5 hover:bg-border" onClick={() => setDraft(draft.filter((x) => x !== item))}>
                    ×
                  </button>
                </Badge>
              </li>
            ))}
            {draft.length === 0 ? <li className="text-sm text-muted-foreground">{empty}</li> : null}
          </ul>
          {ideas.length ? (
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">Suggested skills employers filter on</p>
              <div className="flex flex-wrap gap-1.5">
                {ideas.map((idea) => (
                  <Button key={idea} type="button" variant="secondary" size="sm" onClick={() => add(idea)}>
                    <Plus /> {idea}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="flex gap-2">
            <div className="relative max-w-sm flex-1">
              <Input
                aria-label={`Add ${title.toLowerCase()}`}
                aria-autocomplete={suggest ? "list" : undefined}
                aria-expanded={completions.length > 0}
                aria-controls={completions.length ? "skill-suggestions" : undefined}
                value={text}
                maxLength={60}
                placeholder={suggest ? "Type a skill, such as stock inventory" : `Add ${title.toLowerCase()} and press Enter`}
                onChange={(e) => {
                  setText(e.target.value);
                  setHighlight(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" && completions.length) {
                    e.preventDefault();
                    setHighlight((index) => (index + 1) % completions.length);
                  } else if (e.key === "ArrowUp" && completions.length) {
                    e.preventDefault();
                    setHighlight((index) => (index <= 0 ? completions.length - 1 : index - 1));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    add(highlight >= 0 ? completions[highlight] : text);
                  } else if (e.key === "Escape") {
                    setHighlight(-1);
                  }
                }}
              />
              {completions.length ? (
                <ul id="skill-suggestions" role="listbox" className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-md border border-border bg-surface py-1 shadow-md">
                  {completions.map((option, index) => (
                    <li key={option} role="option" aria-selected={index === highlight}>
                      <button
                        type="button"
                        className={cn("w-full px-3 py-1.5 text-left text-sm hover:bg-surface-subtle", index === highlight && "bg-surface-subtle")}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => add(option)}
                      >
                        {option}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <Button type="button" variant="secondary" onClick={() => add()}>
              Add
            </Button>
          </div>
          {suggest ? <p className="text-xs text-muted-foreground">Related wording counts. Stock inventory matches stock control and inventory control.</p> : null}
          <SaveRow pending={pending} onCancel={() => setEditing(false)} />
        </form>
      ) : items.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {items.map((item) => (
            <li key={item}>
              <Badge tone="neutral">{item}</Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </SectionFrame>
  );
}

function QualificationsSection({ editable, items }: { editable?: boolean; items: QualificationFact[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<QualDraft[]>([]);
  const [pending, start] = useTransition();
  if (!editable && items.length === 0) return null;

  const open = () => {
    setDraft(items.map((q) => ({ name: q.name, issuer: q.issuer ?? "", expiresAt: day(q.expiresAt), source: q.source })));
    setEditing(true);
  };

  const save = () =>
    start(async () => {
      const res = await updateProfileQualifications(draft.map(({ name, issuer, expiresAt }) => ({ name, issuer, expiresAt })));
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Qualifications saved");
      setEditing(false);
      router.refresh();
    });

  return (
    <SectionFrame title="Qualifications & licences" editable={editable} editing={editing} onEdit={open}>
      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {draft.map((q, i) => (
            <div key={i} className="grid items-end gap-3 rounded-lg border border-border p-3 md:grid-cols-[1fr_1fr_160px_auto]">
              <Field label="Name" htmlFor={`qual-${i}-n`} required>
                <Input id={`qual-${i}-n`} value={q.name} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, name: e.target.value, source: undefined } : x)))} />
              </Field>
              <Field label="Issuer" htmlFor={`qual-${i}-i`}>
                <Input id={`qual-${i}-i`} value={q.issuer} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, issuer: e.target.value, source: undefined } : x)))} />
              </Field>
              <Field label="Expires" htmlFor={`qual-${i}-x`}>
                <Input id={`qual-${i}-x`} type="date" value={q.expiresAt} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, expiresAt: e.target.value, source: undefined } : x)))} />
              </Field>
              <div className="flex items-center gap-2 pb-1">
                {q.source ? <Badge tone="outline">{SOURCE_LABEL[q.source] ?? q.source}</Badge> : null}
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${q.name || "qualification"}`} onClick={() => setDraft(draft.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </div>
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" disabled={draft.length >= 20} onClick={() => setDraft([...draft, { name: "", issuer: "", expiresAt: "" }])}>
            <Plus /> Add
          </Button>
          <SaveRow pending={pending} onCancel={() => setEditing(false)} />
        </form>
      ) : items.length ? (
        <ul className="space-y-3">
          {items.map((q, i) => (
            <li key={`${q.name}-${i}`} className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">{q.name}</p>
                <p className="text-[13px] text-muted-foreground">{[q.issuer, q.expiresAt ? `Expires ${formatDate(q.expiresAt.slice(0, 10))}` : null].filter(Boolean).join(" · ")}</p>
              </div>
              {q.source && q.source !== "self_reported" ? <Badge tone="outline">{SOURCE_LABEL[q.source] ?? q.source}</Badge> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No qualifications or licences yet.</p>
      )}
    </SectionFrame>
  );
}
