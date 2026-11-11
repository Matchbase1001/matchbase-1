"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { WeeklyAvailability } from "@/lib/domain/types";
import { emptyAvailability } from "@/lib/domain/time";
import { submitWorkplaceAvailability } from "@/server/actions/workplace-availability";
import { AvailabilityEditor, availabilityHasErrors } from "@/components/candidate/availability-editor";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function sameSchedule(a: WeeklyAvailability, b: WeeklyAvailability) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function updatedLabel(iso?: string) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export function WorkplaceAvailabilitySetup({
  employmentId,
  orgName,
  roleTitle,
  required,
  hiring,
  otherWorkplaces,
  current,
  updatedAt,
  requested = false,
}: {
  employmentId: string;
  orgName: string;
  roleTitle: string;
  required: boolean;
  hiring?: WeeklyAvailability;
  otherWorkplaces: { employmentId: string; label: string; availability: WeeklyAvailability }[];
  current?: WeeklyAvailability;
  updatedAt?: string;
  requested?: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<WeeklyAvailability | null>(current ?? null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const invalid = draft ? availabilityHasErrors(draft) : false;
  const unchanged = Boolean(current && draft && sameSchedule(draft, current));
  const dirty = Boolean(draft && !unchanged);
  const savedOn = updatedLabel(updatedAt);
  const statusLine = dirty ? "Not submitted" : current ? (savedOn ? `Last updated ${savedOn}` : "Saved for this workplace") : "Not submitted yet";

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const startFrom = (source: WeeklyAvailability | null, fromCopy: boolean) => {
    setCopied(fromCopy);
    setDraft(source ? structuredClone(source) : emptyAvailability(current?.timezone ?? hiring?.timezone ?? "Australia/Sydney"));
    if (fromCopy) toast.message("Copied once. Review it, then submit. It stays separate after that.");
  };

  const save = () => {
    if (!draft) return;
    start(async () => {
      const res = await submitWorkplaceAvailability({
        employmentId,
        availability: draft,
        replace: Boolean(current),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Submitted for ${orgName}. This workplace can use these hours.`);
      router.push(`/candidate/employee?employment=${encodeURIComponent(employmentId)}&view=overview`);
      router.refresh();
    });
  };

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm font-semibold text-primary">{orgName}</p>
      {required ? (
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy">Set your hours for {orgName}</h1>
      ) : (
        <h2 className="mt-1 text-lg font-semibold tracking-tight text-navy">{roleTitle}</h2>
      )}
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        These hours are only for {roleTitle} at {orgName}. They do not change your Hiring availability or any other workplace.
      </p>
      {requested ? (
        <p className="mt-3 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-fg">{orgName} has asked for your hours at this workplace.</p>
      ) : null}

      {!draft ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={!hiring}
            onClick={() => hiring && startFrom(hiring, true)}
            className="rounded-xl bg-surface p-4 text-left ring-1 ring-border transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="block text-sm font-semibold text-navy">Copy Hiring availability</span>
            <span className="mt-1 block text-sm text-muted-foreground">A one-time copy of your general job-search hours.</span>
          </button>
          {otherWorkplaces.map((place) => (
            <button
              key={place.employmentId}
              type="button"
              onClick={() => startFrom(place.availability, true)}
              className="rounded-xl bg-surface p-4 text-left ring-1 ring-border transition-colors hover:bg-surface-subtle"
            >
              <span className="block text-sm font-semibold text-navy">Copy {place.label}</span>
              <span className="mt-1 block text-sm text-muted-foreground">A one-time copy. Later edits stay separate.</span>
            </button>
          ))}
          <button type="button" onClick={() => startFrom(null, false)} className="rounded-xl bg-surface p-4 text-left ring-1 ring-border transition-colors hover:bg-surface-subtle">
            <span className="block text-sm font-semibold text-navy">Start a new schedule</span>
            <span className="mt-1 block text-sm text-muted-foreground">Begin with no days confirmed.</span>
          </button>
          {current ? (
            <button type="button" onClick={() => startFrom(current, false)} className="rounded-xl bg-surface p-4 text-left ring-1 ring-border transition-colors hover:bg-surface-subtle">
              <span className="block text-sm font-semibold text-navy">Keep the saved schedule</span>
              <span className="mt-1 block text-sm text-muted-foreground">Return to the hours already submitted here.</span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mt-5 rounded-xl bg-surface p-4 ring-1 ring-border sm:p-5">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-navy">Weekly availability</h2>
            <p className="text-xs text-muted-foreground">{statusLine}</p>
          </div>
          {copied ? <p className="mb-3 text-sm text-muted-foreground">This copy is independent once you submit. Changing Hiring or another workplace will not change it.</p> : null}
          <AvailabilityEditor value={draft} onChange={setDraft} disabled={pending} idPrefix={`wp-${employmentId}`} />
          <div className="mt-5 flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className={cn("text-sm", invalid ? "text-danger-fg" : "text-muted-foreground")} aria-live="polite">
              {invalid ? "Fix the highlighted times before submitting." : dirty || requested ? "Ready to submit for this workplace." : "Saved for this workplace."}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="secondary" disabled={pending} onClick={() => setDraft(null)}>
                Start from somewhere else
              </Button>
              <Button type="button" disabled={pending || invalid || (unchanged && !requested)} onClick={save}>
                {pending ? "Submitting…" : "Submit availability"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
