"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { WeeklyAvailability } from "@/lib/domain/types";
import { updateAvailability } from "@/server/actions/candidate";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/primitives";
import { AvailabilityEditor, availabilityHasErrors } from "./availability-editor";

function sameSchedule(a: WeeklyAvailability, b: WeeklyAvailability) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function AvailabilityPanel({ initial, applications }: { initial: WeeklyAvailability; applications: { id: string; label: string }[] }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [share, setShare] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const invalid = availabilityHasErrors(value);
  const dirty = !sameSchedule(value, saved) || share.length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = () =>
    start(async () => {
      const res = await updateAvailability(value, share);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const n = res.data?.updatedApplications ?? 0;
      toast.success(n ? `Availability saved and shared with ${n} application${n === 1 ? "" : "s"}.` : "Availability saved.");
      setSaved(structuredClone(value));
      setShare([]);
      router.refresh();
    });

  return (
    <section className="rounded-xl bg-surface p-4 ring-1 ring-border sm:p-5">
      <div className="mb-4 max-w-2xl">
        <h2 className="text-base font-semibold text-navy">General availability</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          These hours are for job search and matching. An employer only sees them when you apply or choose to share an application. They do not change a workplace roster.
        </p>
      </div>
      <AvailabilityEditor value={value} onChange={setValue} disabled={pending} />
      {applications.length ? (
        <fieldset className="mt-5">
          <legend className="text-sm font-medium text-navy">Share with active applications</legend>
          <p className="mt-1 text-sm text-muted-foreground">Selected applications receive this schedule. The others keep the hours from when you applied.</p>
          <ul className="mt-2 overflow-hidden rounded-lg ring-1 ring-border">
            {applications.map((application) => (
              <li key={application.id} className="border-t border-border first:border-t-0">
                <label className="flex items-start gap-2.5 px-3 py-2.5 text-sm">
                  <Checkbox
                    className="mt-0.5"
                    checked={share.includes(application.id)}
                    disabled={pending}
                    onCheckedChange={(checked) => setShare(checked ? [...share, application.id] : share.filter((id) => id !== application.id))}
                  />
                  <span>{application.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}
      <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className={invalid ? "text-sm text-danger-fg" : "text-sm text-muted-foreground"} aria-live="polite">
          {invalid ? "Fix the highlighted times before saving." : dirty ? "Unsaved changes" : "Saved"}
        </p>
        <Button onClick={save} disabled={pending || invalid || !dirty}>
          {pending ? "Saving…" : "Save availability"}
        </Button>
      </div>
    </section>
  );
}
