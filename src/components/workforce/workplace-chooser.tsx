"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { rememberActiveWorkplace } from "@/server/actions/workplace-availability";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface WorkplaceCard {
  employmentId: string;
  orgName: string;
  roleTitle: string;
  location?: string;
  statusLabel: string;
}

export function WorkplaceChooser({ workplaces }: { workplaces: WorkplaceCard[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(workplaces.length === 1 ? workplaces[0]!.employmentId : null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const enter = () => {
    if (!selected) return;
    setError(null);
    start(async () => {
      const res = await rememberActiveWorkplace(selected);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.push(`/candidate/employee?employment=${encodeURIComponent(selected)}&view=overview`);
      router.refresh();
    });
  };

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div>
        <p className="text-sm font-semibold text-primary">Matchbase Teams</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy">Which store or job do you want to open?</h1>
        <p className="mt-2 text-sm text-muted-foreground">Each workspace keeps its own schedule, availability, messages, and requests. Hiring stays on the same account.</p>
      </div>
      <div className="space-y-2" role="listbox" aria-label="Workplaces">
        {workplaces.map((place) => {
          const on = selected === place.employmentId;
          return (
            <button
              key={place.employmentId}
              type="button"
              role="option"
              aria-selected={on}
              onClick={() => setSelected(place.employmentId)}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl border bg-surface p-4 text-left",
                on ? "border-primary ring-2 ring-primary/30" : "border-border hover:border-border-strong",
              )}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary" aria-hidden>
                {place.orgName.slice(0, 1)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-navy">{place.location || place.orgName}</span>
                <span className="block text-sm text-foreground">{place.roleTitle}</span>
                <span className="block text-sm text-muted-foreground">{place.orgName}</span>
                <span className="mt-1 block text-xs font-medium text-muted-foreground">{place.statusLabel}</span>
              </span>
              {on ? <Check className="size-4 text-primary" aria-hidden /> : null}
            </button>
          );
        })}
      </div>
      {error ? <p className="text-sm text-danger-fg">{error}</p> : null}
      <Button className="w-full" size="lg" disabled={!selected || pending} onClick={enter}>
        {pending ? "Opening workplace…" : "Enter workplace"}
      </Button>
    </div>
  );
}

export function WorkplaceSwitcher({ currentId, workplaces }: { currentId: string; workplaces: WorkplaceCard[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const current = workplaces.find((place) => place.employmentId === currentId) ?? workplaces[0];
  if (!current || workplaces.length < 2) return null;

  const choose = (employmentId: string) => {
    if (employmentId === currentId) {
      setOpen(false);
      return;
    }
    setPendingId(employmentId);
    void rememberActiveWorkplace(employmentId).then((res) => {
      if (!res.ok) {
        setPendingId(null);
        return;
      }
      router.push(`/candidate/employee?employment=${encodeURIComponent(employmentId)}&view=overview`);
      router.refresh();
    });
  };

  return (
    <div className="relative mb-4">
      <button
        type="button"
        className="inline-flex max-w-full items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="truncate">{pendingId ? "Opening workplace…" : current.orgName}</span>
        <span aria-hidden>▾</span>
      </button>
      {pendingId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background px-6 text-center">
          <p className="text-sm font-medium text-navy">Opening workplace…</p>
        </div>
      ) : null}
      {open ? (
        <Card className="absolute z-20 mt-1 w-72">
          <CardContent className="space-y-1 p-2">
            {workplaces.map((place) => (
              <button
                key={place.employmentId}
                type="button"
                className={cn(
                  "block w-full rounded-md px-2 py-2 text-left text-sm",
                  place.employmentId === currentId ? "bg-primary-soft text-primary" : "hover:bg-neutral-bg",
                )}
                onClick={() => choose(place.employmentId)}
              >
                <span className="block font-medium">{place.orgName}</span>
                <span className="block text-xs text-muted-foreground">{place.roleTitle}</span>
              </button>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
