"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import type { Workplace } from "@/lib/domain/types";
import { AUSTRALIAN_REGIONS } from "@/lib/jobs/details";
import { WORKPLACE_INDUSTRIES } from "@/lib/workforce/industry-awards";
import { timezoneForLocation, workplaceIsComplete } from "@/lib/workforce/manage-workspace";
import { updateTeamsWorkspace } from "@/server/actions/workspaces";
import { WorkplaceGeofenceEditor } from "./workplace-geofence";

const TIMEZONES = ["Australia/Sydney", "Australia/Melbourne", "Australia/Brisbane", "Australia/Adelaide", "Australia/Perth", "Australia/Hobart", "Australia/Darwin"];

export function WorkplaceLocationsCard({ workplaces }: { workplaces: Workplace[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [location, setLocation] = useState("");
  const [timezone, setTimezone] = useState("Australia/Sydney");
  const [industry, setIndustry] = useState<Workplace["industry"]>("retail");

  const startEdit = (workplace: Workplace) => {
    setEditingId(workplace.id);
    setLabel(workplace.label);
    setLocation(workplace.location ?? "");
    setTimezone(workplace.timezone || timezoneForLocation(workplace.location ?? ""));
    setIndustry(workplace.industry ?? "retail");
  };

  return (
    <Card id="locations">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="size-4 text-primary" aria-hidden /> Workspaces
        </CardTitle>
        <CardDescription className="mt-1">
          Each workspace is one store or site. Older label-only locations keep working and can be completed here.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {workplaces.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {workplaces.map((workplace) => (
              <li key={workplace.id} className="space-y-3 px-3 py-2.5">
                {editingId === workplace.id ? (
                  <div className="grid gap-3">
                    <Field label="Name" htmlFor={`wp-name-${workplace.id}`} required>
                      <Input id={`wp-name-${workplace.id}`} value={label} onChange={(e) => setLabel(e.target.value)} />
                    </Field>
                    <Field label="Location" htmlFor={`wp-location-${workplace.id}`} required>
                      <Input
                        id={`wp-location-${workplace.id}`}
                        list="wp-locations"
                        value={location}
                        onChange={(e) => {
                          setLocation(e.target.value);
                          setTimezone(timezoneForLocation(e.target.value));
                        }}
                      />
                    </Field>
                    <datalist id="wp-locations">
                      {AUSTRALIAN_REGIONS.map((region) => (
                        <option key={region.label} value={region.label} />
                      ))}
                    </datalist>
                    <Field label="Timezone" htmlFor={`wp-tz-${workplace.id}`} required>
                      <Select id={`wp-tz-${workplace.id}`} value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                        {TIMEZONES.map((tz) => (
                          <option key={tz} value={tz}>
                            {tz.replace("Australia/", "")}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Industry" htmlFor={`wp-industry-${workplace.id}`} required>
                      <Select
                        id={`wp-industry-${workplace.id}`}
                        value={industry ?? "retail"}
                        onChange={(e) => setIndustry(e.target.value as Workplace["industry"])}
                      >
                        {WORKPLACE_INDUSTRIES.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={pending}
                        onClick={() =>
                          start(async () => {
                            const res = await updateTeamsWorkspace({
                              id: workplace.id,
                              label,
                              location,
                              timezone,
                              industry: industry ?? "retail",
                            });
                            if (res.ok) {
                              toast.success("Workspace updated");
                              setEditingId(null);
                              router.refresh();
                            } else toast.error(res.error);
                          })
                        }
                      >
                        Save
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{workplace.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {workplaceIsComplete(workplace)
                          ? `${workplace.location} · ${workplace.timezone?.replace("Australia/", "")} · ${workplace.industry}`
                          : "Needs location, timezone, and industry"}
                      </p>
                    </div>
                    <Button type="button" size="sm" variant="secondary" onClick={() => startEdit(workplace)}>
                      {workplaceIsComplete(workplace) ? "Edit" : "Complete"}
                    </Button>
                  </div>
                )}
                <WorkplaceGeofenceEditor workplace={workplace} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No workspaces yet. Create the first store or site in Matchbase Teams.</p>
        )}

        <Button asChild>
          <Link href="/employer/workspaces/new">Create a workspace</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
