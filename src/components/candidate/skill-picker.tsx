"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { searchSkillChoices, skillCategories, skillsInCategory, skillsRelated, type SkillChoice } from "@/lib/domain/skill-match";
import { SKILL_CATALOG } from "@/lib/domain/skills";
import { groupSkills } from "@/lib/profile/passport";
import { updateProfileSkills } from "@/server/actions/candidate";
import { profileCardClass, ProfileSectionHeader } from "@/components/candidate/profile-chrome";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";

const MAX_SKILLS = 40;

export function SkillPicker({
  editable,
  items,
  origins,
  confirmed,
}: {
  editable?: boolean;
  items: string[];
  origins?: Record<string, string[]>;
  confirmed?: string[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [pending, start] = useTransition();
  if (!editable && items.length === 0) return null;

  const searching = query.trim().length >= 2;
  const results = searching ? searchSkillChoices(query, draft) : [];
  const alreadyCovered =
    searching && results.length === 0
      ? draft.find((skill) => searchSkillChoices(query, []).some((choice) => skill.toLowerCase() === choice.label.toLowerCase() || skillsRelated(skill, choice.label)))
      : undefined;
  const browsing = !searching && category !== "All" ? [{ category, skills: skillsInCategory(category).filter((skill) => !draft.some((item) => item.toLowerCase() === skill.toLowerCase())) }] : [];

  const add = (value: string) => {
    const next = value.trim();
    if (!next || draft.length >= MAX_SKILLS) return;
    if (draft.some((item) => item.toLowerCase() === next.toLowerCase())) return;
    setDraft([...draft, next]);
    setQuery("");
  };

  const persist = () =>
    start(async () => {
      const res = await updateProfileSkills(draft);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Skills saved");
      setEditing(false);
      setQuery("");
      router.refresh();
    });

  return (
    <section className={profileCardClass}>
      <ProfileSectionHeader
        icon={Sparkles}
        title="Skills"
        action={
          editable && !editing ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(items);
                setQuery("");
                setCategory("All");
                setEditing(true);
              }}
            >
              <Pencil /> Edit
            </Button>
          ) : null
        }
      />
      <div className="mt-4">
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
                    <button type="button" aria-label={`Remove ${item}`} className="rounded p-0.5 hover:bg-border" onClick={() => setDraft(draft.filter((skill) => skill !== item))}>
                      ×
                    </button>
                  </Badge>
                </li>
              ))}
              {draft.length === 0 ? <li className="text-sm text-muted-foreground">No skills yet.</li> : null}
            </ul>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                aria-label="Search skills"
                value={query}
                maxLength={60}
                placeholder="Search skills, such as stock inventory, till, or excel"
                className="pl-8"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (results[0]) add(results[0].label);
                    else if (searching) add(query);
                  }
                }}
              />
            </div>
            {searching ? (
              <SkillList
                empty={
                  draft.length >= MAX_SKILLS
                    ? "You can save up to 40 skills."
                    : alreadyCovered
                      ? `You already added ${alreadyCovered}, which covers “${query.trim()}”.`
                      : `No listed skill matches “${query.trim()}”.`
                }
                choices={results}
                onAdd={add}
                custom={results.length === 0 && !alreadyCovered && draft.length < MAX_SKILLS ? query.trim() : undefined}
              />
            ) : (
              <>
                <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Skill categories">
                  {["All", ...skillCategories()].map((name) => (
                    <button
                      key={name}
                      type="button"
                      role="tab"
                      aria-selected={category === name}
                      className={cn(
                        "shrink-0 rounded-full border px-2.5 py-1 text-xs",
                        category === name ? "border-primary bg-primary-soft text-primary" : "border-border text-muted-foreground hover:text-foreground",
                      )}
                      onClick={() => setCategory(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <div className="max-h-72 space-y-3 overflow-auto rounded-2xl border border-border bg-surface-subtle p-3">
                  {(category === "All" ? SKILL_CATALOG : browsing).map((group) => {
                    const skills = group.skills.filter((skill) => !draft.some((item) => item.toLowerCase() === skill.toLowerCase()));
                    if (skills.length === 0) return null;
                    return (
                      <div key={group.category}>
                        <p className="mb-1.5 text-xs font-medium text-muted-foreground">{group.category}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {skills.map((skill) => (
                            <Button key={skill} type="button" variant="secondary" size="sm" disabled={draft.length >= MAX_SKILLS} onClick={() => add(skill)}>
                              <Plus /> {skill}
                            </Button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {draft.length >= MAX_SKILLS ? <p className="text-xs text-muted-foreground">You can save up to 40 skills.</p> : null}
            <div className="flex gap-2">
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </Button>
              <Button type="button" variant="secondary" disabled={pending} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : items.length ? (
          <div className="space-y-3">
            {groupSkills(items).map((group) => (
              <div key={group.category}>
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{group.category}</p>
                <ul className="mt-1.5 flex flex-wrap gap-2">
                  {group.skills.map((item) => {
                    const from = origins?.[item.toLowerCase()];
                    const confirmedSkill = confirmed?.some((name) => name.toLowerCase() === item.toLowerCase());
                    return (
                      <li
                        key={item}
                        title={from ? `From ${from.join(", ")}` : undefined}
                        className={cn(
                          "rounded-full px-3 py-1 text-sm font-medium",
                          confirmedSkill ? "bg-positive-bg text-positive-fg" : "bg-primary-soft text-primary",
                        )}
                      >
                        {item}
                        {from ? <span className="font-normal opacity-80"> · {from[0]}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No skills yet.</p>
        )}
      </div>
    </section>
  );
}

function SkillList({ choices, empty, onAdd, custom }: { choices: SkillChoice[]; empty: string; onAdd: (skill: string) => void; custom?: string }) {
  if (choices.length === 0) {
    return (
      <div className="rounded-lg border border-border p-3 text-sm">
        <p className="text-muted-foreground">{empty}</p>
        {custom ? (
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => onAdd(custom)}>
            <Plus /> Add “{custom}”
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <ul className="max-h-72 overflow-auto rounded-lg border border-border" aria-label="Matching skills">
      {choices.map((choice) => (
        <li key={choice.label} className="border-b border-border last:border-0">
          <button type="button" className="flex w-full items-start justify-between gap-3 px-3 py-2 text-left hover:bg-surface-subtle" onClick={() => onAdd(choice.label)}>
            <span>
              <span className="block text-sm font-medium">{choice.label}</span>
              {choice.matchedAs ? <span className="block text-xs text-muted-foreground">Also called {choice.matchedAs}</span> : null}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{choice.category}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
