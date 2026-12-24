"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SkillPicker } from "@/components/candidate/skill-picker";
import { canonicalSkill } from "@/lib/domain/skills";
import { credentialTiming, skillOrigins, VERIFICATION_LABEL, VERIFICATION_TONE, verificationStatus } from "@/lib/profile/passport";
import { updateProfileEducation, updateProfileExperience, updateProfileInterests, updateProfileLanguages, updateProfileQualifications, uploadQualificationDocument } from "@/server/actions/candidate";
import type { EducationEntry, ExperienceEntry, LanguageLevel, QualificationDocument, QualificationFact, SkillOffer, SpokenLanguage } from "@/lib/domain/types";
import { ExperienceVerification } from "@/components/candidate/experience-verification";
import { SkillSuggestions } from "@/components/candidate/skill-suggestions";
import { decideSkillOffer } from "@/server/actions/employment-verification";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { formatDate } from "@/lib/utils";

type RoleDraft = { id?: string; title: string; employer: string; industry: string; startDate: string; endDate: string; responsibilities: string; achievements: string; skills: string[] };
type EduDraft = { id?: string; school: string; credential: string; startDate: string; endDate: string; details: string };
type QualDraft = { name: string; issuer: string; achievedAt: string; expiresAt: string; number: string; source?: string; document?: QualificationDocument };

const SOURCE_LABEL: Record<string, string> = {
  resume_extracted: "From resume",
  evidence_uploaded: "Evidence uploaded",
  self_reported: "Self-reported",
  clarification: "Confirmed in an answer",
  employer_confirmed: "Employer confirmed",
  verified: "Not independently checked",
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

function qualificationDocId(storageKey: string): string {
  return storageKey.match(/\/(qual_[\w]+)\./)?.[1] ?? "";
}

export function ProfileSections({
  editable,
  showEvidence = Boolean(editable),
  experience,
  education,
  skills,
  interests,
  qualifications,
  skillOffers,
  confirmedSkills,
  languages,
}: {
  languages?: SpokenLanguage[];
  editable?: boolean;
  /** Evidence files stay with the owner. Other audiences see the credential, not the file. */
  showEvidence?: boolean;
  experience: ExperienceEntry[];
  education: EducationEntry[];
  skills: string[];
  interests: string[];
  qualifications?: QualificationFact[];
  skillOffers?: SkillOffer[];
  confirmedSkills?: string[];
}) {
  const origins = skillOrigins(skills, experience);
  return (
    <>
      <ExperienceSection editable={editable} items={experience} />
      <SkillPicker editable={editable} items={skills} origins={origins} confirmed={confirmedSkills} />
      <LanguagesSection editable={editable} items={languages ?? []} />
      <QualificationsSection editable={editable} showEvidence={showEvidence} items={qualifications ?? []} />
      <EducationSection editable={editable} items={education} />
      <TagSection editable={editable} title="Interests" empty="No interests yet." items={interests} save={updateProfileInterests} />
      {editable && skillOffers?.some((offer) => !offer.acceptedAt && !offer.declinedAt) ? <SkillOfferList offers={skillOffers} /> : null}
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
        achievements: e.achievements ?? "",
        skills: e.skills ?? [],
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
              <Field label="Achievements" htmlFor={`role-${i}-ach`} className="md:col-span-2" hint="Only what you actually did.">
                <Textarea
                  id={`role-${i}-ach`}
                  rows={2}
                  maxLength={500}
                  value={role.achievements}
                  onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, achievements: e.target.value } : x)))}
                />
              </Field>
              <div className="md:col-span-2">
                <RoleSkills
                  skills={role.skills}
                  onChange={(skills) => setDraft(draft.map((x, j) => (j === i ? { ...x, skills } : x)))}
                />
                <SkillSuggestions
                  text={`${role.responsibilities}\n${role.achievements}`}
                  already={[...role.skills]}
                  onAccept={(skill) => setDraft(draft.map((x, j) => (j === i && !x.skills.some((item) => item.toLowerCase() === skill.toLowerCase()) ? { ...x, skills: [...x.skills, skill] } : x)))}
                />
              </div>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={draft.length >= 20}
            onClick={() => setDraft([...draft, { title: "", employer: "", industry: "", startDate: "", endDate: "", responsibilities: "", achievements: "", skills: [] }])}
          >
            <Plus /> Add role
          </Button>
          <SaveRow pending={pending} onCancel={() => setEditing(false)} />
        </form>
      ) : items.length ? (
        <ul className="relative">
          {items.map((role) => {
            const status = verificationStatus(role);
            return (
              <li key={role.id} className="relative border-l border-border pb-6 pl-5 last:pb-0">
                <span className="absolute top-1.5 -left-[7px] size-3 rounded-full border-2 border-primary bg-surface" aria-hidden />
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">{role.title}</p>
                  <Badge tone={VERIFICATION_TONE[status]}>{VERIFICATION_LABEL[status]}</Badge>
                </div>
                <p className="text-[13px] text-muted-foreground">
                  {role.employer}
                  {role.industry ? ` · ${role.industry}` : ""}
                  {range(role.startDate, role.endDate) ? ` · ${range(role.startDate, role.endDate)}` : ""}
                </p>
                {!editable && role.verification?.confirmed && (status === "verified" || status === "partial") ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Confirmed{role.verification.confirmed.title ? ` as ${role.verification.confirmed.title}` : ""}
                    {role.verification.confirmed.startDate ? ` from ${role.verification.confirmed.startDate}` : ""}
                    {role.verification.verifiedByName ? ` by ${role.verification.verifiedByName}` : ""}
                    {role.verification.confirmerRole ? ` (${role.verification.confirmerRole})` : ""}
                    {role.verification.verifiedAt ? ` on ${role.verification.verifiedAt.slice(0, 10)}` : ""}. The candidate&apos;s wording above is unchanged.
                  </p>
                ) : null}
                {role.responsibilities ? <RoleBody text={role.responsibilities} /> : null}
                {role.achievements ? <p className="mt-1 text-sm">{role.achievements}</p> : null}
                {role.skills?.length ? (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {role.skills.map((skill) => (
                      <li key={skill}>
                        <Badge tone="neutral">{skill}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {editable ? <ExperienceVerification entry={role} /> : null}
              </li>
            );
          })}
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

const SKILL_LIMIT = 40;

function hasTag(list: string[], value: string) {
  const key = value.toLowerCase();
  return list.some((item) => item.toLowerCase() === key);
}

function TagSection({
  title,
  empty,
  items,
  editable,
  save,
  suggestions,
  vocabulary,
}: {
  title: string;
  empty: string;
  items: string[];
  editable?: boolean;
  save: (values: string[]) => Promise<{ ok: true; data?: undefined; message?: string } | { ok: false; error: string }>;
  /** Employer skill groups. Each name is the exact label employers filter on. */
  suggestions?: { group: string; skills: string[] }[];
  /** Spell typed skills the same way employers filter them. */
  vocabulary?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  if (!editable && items.length === 0) return null;

  const chosen = editing ? draft : items;
  const spell = (value: string) => (vocabulary ? canonicalSkill(value) : value.trim());

  const add = () => {
    const next = spell(text);
    if (!next) return;
    if (hasTag(draft, next)) {
      setText("");
      return;
    }
    setDraft([...draft, next].slice(0, SKILL_LIMIT));
    setText("");
  };

  const persistList = (values: string[], done: () => void, message: string) =>
    start(async () => {
      const res = await save(values);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(message);
      done();
      router.refresh();
    });

  const persist = () =>
    persistList(
      draft,
      () => {
        setEditing(false);
        setText("");
      },
      `${title} saved`,
    );

  const addSuggested = (skill: string) => {
    const next = spell(skill);
    if (!next || hasTag(chosen, next) || pending) return;
    if (chosen.length >= SKILL_LIMIT) {
      toast.error(`You can list up to ${SKILL_LIMIT} skills.`);
      return;
    }
    const values = [...chosen, next];
    if (editing) {
      setDraft(values);
      return;
    }
    persistList(values, () => {}, `${next} added`);
  };

  const remaining = (suggestions ?? []).map((group) => ({ ...group, skills: group.skills.filter((skill) => !hasTag(chosen, skill)) })).filter((group) => group.skills.length > 0);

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
          <div className="flex gap-2">
            <Input
              aria-label={`Add ${title.toLowerCase()}`}
              value={text}
              maxLength={60}
              placeholder={`Add ${title.toLowerCase()} and press Enter`}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
              className="max-w-sm"
            />
            <Button type="button" variant="secondary" onClick={add}>
              Add
            </Button>
          </div>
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
      {editable && remaining.length > 0 ? (
        <div className="mt-4 space-y-3">
          <p className="text-xs font-medium text-muted-foreground">Suggested skills employers filter on</p>
          {remaining.map((group) => (
            <div key={group.group}>
              <p className="text-xs text-muted-foreground">{group.group}</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {group.skills.map((skill) => (
                  <li key={skill}>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => addSuggested(skill)}
                      className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs hover:border-primary hover:bg-primary-soft hover:text-primary disabled:opacity-50"
                    >
                      {skill}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
    </SectionFrame>
  );
}

function QualificationsSection({ editable, showEvidence, items }: { editable?: boolean; showEvidence?: boolean; items: QualificationFact[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<QualDraft[]>([]);
  const [pending, start] = useTransition();
  if (!editable && items.length === 0) return null;

  const open = () => {
    setDraft(items.map((q) => ({ name: q.name, issuer: q.issuer ?? "", achievedAt: day(q.achievedAt), expiresAt: day(q.expiresAt), number: q.number ?? "", source: q.source, document: q.document })));
    setEditing(true);
  };

  const save = () =>
    start(async () => {
      const res = await updateProfileQualifications(draft.map(({ name, issuer, achievedAt, expiresAt, number, document }) => ({ name, issuer, achievedAt, expiresAt, number, document })));
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Qualifications saved");
      setEditing(false);
      router.refresh();
    });

  const attach = (index: number, file: File | undefined) => {
    if (!file) return;
    const data = new FormData();
    data.set("file", file);
    start(async () => {
      const res = await uploadQualificationDocument(data);
      if (!res.ok || !res.data) {
        toast.error(res.ok ? "That file could not be stored." : res.error);
        return;
      }
      setDraft((current) => current.map((x, j) => (j === index ? { ...x, document: res.data, source: "evidence_uploaded" } : x)));
    });
  };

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
            <div key={i} className="space-y-3 rounded-lg border border-border p-3">
              <div className="grid items-end gap-3 md:grid-cols-[1fr_1fr_180px_auto]">
                <Field label="Name" htmlFor={`qual-${i}-n`} required>
                  <Input
                    id={`qual-${i}-n`}
                    value={q.name}
                    onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, name: e.target.value, source: q.document ? "evidence_uploaded" : undefined } : x)))}
                  />
                </Field>
                <Field label="Issuer" htmlFor={`qual-${i}-i`}>
                  <Input
                    id={`qual-${i}-i`}
                    value={q.issuer}
                    onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, issuer: e.target.value, source: q.document ? "evidence_uploaded" : undefined } : x)))}
                  />
                </Field>
                <Field label="Date achieved" htmlFor={`qual-${i}-x`}>
                  <Input
                    id={`qual-${i}-x`}
                    type="date"
                    value={q.achievedAt}
                    onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, achievedAt: e.target.value, source: q.document ? "evidence_uploaded" : undefined } : x)))}
                  />
                </Field>
                <Field label="Expiry" htmlFor={`qual-${i}-exp`} hint="Leave blank if it does not expire">
                  <Input id={`qual-${i}-exp`} type="date" value={q.expiresAt} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, expiresAt: e.target.value } : x)))} />
                </Field>
                <Field label="Number" htmlFor={`qual-${i}-num`}>
                  <Input id={`qual-${i}-num`} value={q.number} maxLength={40} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, number: e.target.value } : x)))} />
                </Field>
                <div className="flex items-center gap-2 pb-1">
                  {q.source ? <Badge tone="outline">{SOURCE_LABEL[q.source] ?? q.source}</Badge> : null}
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${q.name || "qualification"}`} onClick={() => setDraft(draft.filter((_, j) => j !== i))}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
              <Field label="Documentation" htmlFor={`qual-${i}-file`} hint="PDF or a screenshot (PNG, JPEG, or WEBP), up to 4 MB.">
                <Input
                  id={`qual-${i}-file`}
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp,.pdf,.png,.jpg,.jpeg,.webp"
                  disabled={pending}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    attach(i, file);
                  }}
                />
                {q.document ? <p className="text-xs text-muted-foreground">{q.document.fileName} uploaded. Save to keep it on this qualification.</p> : null}
              </Field>
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" disabled={draft.length >= 20} onClick={() => setDraft([...draft, { name: "", issuer: "", achievedAt: "", expiresAt: "", number: "" }])}>
            <Plus /> Add
          </Button>
          <SaveRow pending={pending} onCancel={() => setEditing(false)} />
        </form>
      ) : items.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((q, i) => {
            const timing = credentialTiming(q.expiresAt);
            const evidence = q.source === "evidence_uploaded" || q.source === "verified";
            return (
              <li key={`${q.name}-${i}`} className="rounded-xl border border-border bg-surface-subtle p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold">{q.name}</p>
                  <Badge tone={evidence ? "primary" : "outline"}>{evidence ? "Evidence uploaded" : "Self-reported"}</Badge>
                </div>
                <p className="mt-1 text-[13px] text-muted-foreground">{[q.issuer ? `Issued by ${q.issuer}` : null, q.number ? `No. ${q.number}` : null].filter(Boolean).join(" · ") || "Issuer not added"}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {[q.achievedAt ? `Achieved ${formatDate(q.achievedAt.slice(0, 10))}` : null, q.expiresAt ? `Expires ${formatDate(q.expiresAt.slice(0, 10))}` : null].filter(Boolean).join(" · ")}
                </p>
                {timing === "expired" ? <p className="mt-2 text-xs font-medium text-danger-fg">Expired. The record stays until you replace it.</p> : null}
                {timing === "soon" ? <p className="mt-2 text-xs font-medium text-warning-fg">Expires within 60 days.</p> : null}
                {showEvidence && q.document ? (
                  <Link href={`/candidate/profile/qualifications/${qualificationDocId(q.document.storageKey)}`} className="mt-2 inline-block text-[13px] text-primary hover:underline">
                    {q.document.fileName}
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No qualifications or licences yet.</p>
      )}
    </SectionFrame>
  );
}

function RoleBody({ text }: { text: string }) {
  if (text.length < 180) return <p className="mt-1 text-sm whitespace-pre-line">{text}</p>;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-sm text-primary">Responsibilities</summary>
      <p className="mt-1 text-sm whitespace-pre-line">{text}</p>
    </details>
  );
}

function RoleSkills({ skills, onChange }: { skills: string[]; onChange: (skills: string[]) => void }) {
  const [text, setText] = useState("");
  const add = () => {
    const next = canonicalSkill(text);
    if (!next || skills.some((item) => item.toLowerCase() === next.toLowerCase())) {
      setText("");
      return;
    }
    onChange([...skills, next]);
    setText("");
  };
  return (
    <div>
      <p className="mb-1 text-sm font-medium">Skills gained</p>
      <ul className="mb-2 flex flex-wrap gap-1.5">
        {skills.map((skill) => (
          <li key={skill}>
            <Badge tone="neutral" className="gap-1 pr-1">
              {skill}
              <button type="button" aria-label={`Remove ${skill}`} className="rounded px-1 hover:bg-border" onClick={() => onChange(skills.filter((item) => item !== skill))}>
                ×
              </button>
            </Badge>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input
          aria-label="Skill gained in this role"
          value={text}
          maxLength={60}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="secondary" onClick={add}>
          Add
        </Button>
      </div>
    </div>
  );
}

function SkillOfferList({ offers }: { offers: SkillOffer[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const open = offers.filter((offer) => !offer.acceptedAt && !offer.declinedAt);
  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <h3 className="text-sm font-semibold">Skills an employer confirmed</h3>
      <p className="mt-1 text-sm text-muted-foreground">Nothing is added until you accept it.</p>
      <ul className="mt-3 space-y-2">
        {open.map((offer) => (
          <li key={offer.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{offer.name}</span>
            <span className="text-muted-foreground">from {offer.confirmedByName}</span>
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await decideSkillOffer(offer.id, true);
                  if (!res.ok) {
                    toast.error(res.error);
                    return;
                  }
                  toast.success("Skill added");
                  router.refresh();
                })
              }
            >
              Accept
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await decideSkillOffer(offer.id, false);
                  if (!res.ok) {
                    toast.error(res.error);
                    return;
                  }
                  router.refresh();
                })
              }
            >
              Decline
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const LEVEL_LABEL: Record<LanguageLevel, string> = { basic: "Basic", conversational: "Conversational", fluent: "Fluent", native: "Native or bilingual" };

function LanguagesSection({ items, editable }: { items: SpokenLanguage[]; editable?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<SpokenLanguage[]>(items);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!editable && !items.length) return null;
  return (
    <SectionFrame title="Languages" editable={editable} editing={editing} onEdit={() => (setRows(items.length ? items : [{ name: "English", level: "fluent" }]), setEditing(true))}>
      {!editing ? (
        items.length ? (
          <ul className="mt-3 flex flex-wrap gap-2 text-sm">
            {items.map((l) => (
              <li key={l.name}>
                <Badge tone="outline">
                  {l.name} · {LEVEL_LABEL[l.level]}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">No languages yet. Add them: some jobs (like serving Korean-speaking customers) look for a language.</p>
        )
      ) : (
        <div className="mt-3 space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input aria-label="Language" className="w-44" value={r.name} placeholder="e.g. Korean" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <select aria-label="How well" className="h-9 rounded-md border border-border bg-background px-2 text-sm" value={r.level} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, level: e.target.value as LanguageLevel } : x)))}>
                {(Object.keys(LEVEL_LABEL) as LanguageLevel[]).map((lv) => (
                  <option key={lv} value={lv}>
                    {LEVEL_LABEL[lv]}
                  </option>
                ))}
              </select>
              <Button type="button" variant="ghost" size="sm" aria-label="Remove language" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setRows([...rows, { name: "", level: "conversational" }])}>
              <Plus /> Add language
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await updateProfileLanguages(rows.filter((r) => r.name.trim()));
                  if (!res.ok) toast.error(res.error);
                  else {
                    setEditing(false);
                    router.refresh();
                  }
                })
              }
            >
              Save
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </SectionFrame>
  );
}
