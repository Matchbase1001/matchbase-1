"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { AUSTRALIAN_REGIONS } from "@/lib/jobs/details";
import { WORKPLACE_INDUSTRIES } from "@/lib/workforce/industry-awards";
import { timezoneForLocation } from "@/lib/workforce/manage-workspace";
import { createTeamsWorkspace } from "@/server/actions/workspaces";

const TIMEZONES = ["Australia/Sydney", "Australia/Melbourne", "Australia/Brisbane", "Australia/Adelaide", "Australia/Perth", "Australia/Hobart", "Australia/Darwin"];

export function WorkspaceCreateWizard({ firstWorkspace = false }: { firstWorkspace?: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [label, setLabel] = useState("");
  const [location, setLocation] = useState("");
  const [timezone, setTimezone] = useState("Australia/Sydney");
  const [industry, setIndustry] = useState<(typeof WORKPLACE_INDUSTRIES)[number]["id"]>("retail");
  const [pending, start] = useTransition();
  const suggestions = useMemo(() => AUSTRALIAN_REGIONS.map((region) => region.label), []);

  const goNext = () => {
    if (step === 1 && label.trim().length < 2) {
      toast.error("Give this workspace a name.");
      return;
    }
    if (step === 2 && location.trim().length < 2) {
      toast.error("Add a city or suburb.");
      return;
    }
    if (step === 2) setTimezone(timezoneForLocation(location));
    setStep((value) => Math.min(3, value + 1));
  };

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-xs">
      <p className="text-sm font-semibold text-primary">Matchbase Teams</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy">
        {firstWorkspace ? "Create your first workspace" : "Create a workspace"}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        A workspace is the team directory for one store, site, or job location. People, schedule, and availability stay inside it.
      </p>
      <p className="mt-4 text-xs font-medium tracking-wide text-muted-foreground uppercase">Step {step} of 3</p>

      {step === 1 ? (
        <div className="mt-4">
          <Field label="Workspace name" htmlFor="ws-name" required hint="For example, BTS Pop Up Melbourne.">
            <Input id="ws-name" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="BTS Pop Up Melbourne" />
          </Field>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="mt-4">
          <Field label="Location" htmlFor="ws-location" required hint="City or suburb. Timezone is filled from this on the next step.">
            <Input id="ws-location" list="ws-locations" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Melbourne, VIC" />
          </Field>
          <datalist id="ws-locations">
            {suggestions.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="mt-4 space-y-4">
          <Field label="Timezone" htmlFor="ws-tz" required>
            <Select id="ws-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replace("Australia/", "")}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Industry" htmlFor="ws-industry" required hint="Used for breaks and award defaults in this workspace.">
            <Select id="ws-industry" value={industry} onChange={(e) => setIndustry(e.target.value as typeof industry)}>
              {WORKPLACE_INDUSTRIES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-2">
        {step > 1 ? (
          <Button type="button" variant="secondary" onClick={() => setStep((value) => value - 1)}>
            Back
          </Button>
        ) : null}
        {step < 3 ? (
          <Button type="button" onClick={goNext}>
            Continue
          </Button>
        ) : (
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await createTeamsWorkspace({ label, location, timezone, industry });
                if (!res.ok) {
                  toast.error(res.error);
                  return;
                }
                toast.success(`${res.data!.workplace.label} is ready.`);
                router.push("/employer/employees");
                router.refresh();
              })
            }
          >
            {pending ? "Creating…" : "Create workspace"}
          </Button>
        )}
      </div>
    </div>
  );
}
