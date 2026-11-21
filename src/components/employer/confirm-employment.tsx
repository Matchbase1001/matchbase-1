"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { confirmEmployment, offerConfirmedSkills } from "@/server/actions/employment-verification";
import { Button } from "@/components/ui/button";

export function ConfirmEmployment({
  candidateId,
  roles,
}: {
  candidateId: string;
  roles: { id: string; title: string; employer: string; skills: string[] }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  if (roles.length === 0) return null;

  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <h2 className="text-sm font-semibold">Confirm employment</h2>
      <p className="mt-1 text-sm text-muted-foreground">You can confirm a role already recorded at your organisation. This does not change their profile text. A skill appears on their passport only after they accept it.</p>
      <ul className="mt-4 space-y-4">
        {roles.map((role) => (
          <li key={role.id} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium">
                {role.title} · {role.employer}
              </p>
              <Button
                type="button"
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await confirmEmployment(candidateId, role.id);
                    if (!res.ok) {
                      toast.error(res.error);
                      return;
                    }
                    toast.success("Employment confirmed");
                    router.refresh();
                  })
                }
              >
                Confirm this role
              </Button>
            </div>
            {role.skills.length ? (
              <div className="flex flex-wrap gap-2">
                {role.skills.map((skill) => {
                  const on = (picked[role.id] ?? []).includes(skill);
                  return (
                    <button
                      key={skill}
                      type="button"
                      aria-pressed={on}
                      className={`rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-primary bg-primary-soft text-primary" : "border-border"}`}
                      onClick={() =>
                        setPicked((current) => {
                          const list = current[role.id] ?? [];
                          return { ...current, [role.id]: on ? list.filter((item) => item !== skill) : [...list, skill] };
                        })
                      }
                    >
                      {skill}
                    </button>
                  );
                })}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pending || !(picked[role.id] ?? []).length}
                  onClick={() =>
                    start(async () => {
                      const res = await offerConfirmedSkills(candidateId, role.id, picked[role.id] ?? []);
                      if (!res.ok) {
                        toast.error(res.error);
                        return;
                      }
                      toast.success("Sent for the candidate to accept");
                      router.refresh();
                    })
                  }
                >
                  Offer selected skills
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No skills are written on this role yet, so there is nothing to confirm.</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
