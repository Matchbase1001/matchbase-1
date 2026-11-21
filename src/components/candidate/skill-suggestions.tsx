"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { suggestProfileSkills } from "@/server/actions/profile-suggestions";
import { Button } from "@/components/ui/button";

/** Offers catalog skills that already appear in the candidate's own wording. */
export function SkillSuggestions({ text, already, onAccept }: { text: string; already: string[]; onAccept: (skill: string) => void }) {
  const [pending, start] = useTransition();
  const [hits, setHits] = useState<string[] | null>(null);

  const look = () =>
    start(async () => {
      const res = await suggestProfileSkills(text, already);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setHits(res.data ?? []);
    });

  return (
    <div className="mt-2">
      <Button type="button" variant="ghost" size="sm" disabled={pending || text.trim().length < 3} onClick={look}>
        {pending ? "Looking…" : "Suggest from what you wrote"}
      </Button>
      {hits && hits.length === 0 ? <p className="text-xs text-muted-foreground">No extra catalog skills were named in this text.</p> : null}
      {hits && hits.length > 0 ? (
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {hits.map((skill) => (
            <li key={skill}>
              <button type="button" className="rounded-full border border-border px-2.5 py-0.5 text-xs hover:border-primary hover:text-primary" onClick={() => onAccept(skill)}>
                Add {skill}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
