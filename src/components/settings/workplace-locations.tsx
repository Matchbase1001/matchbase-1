"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { createOrgWorkplace, updateOrgWorkplace } from "@/server/actions/settings";
import type { Workplace } from "@/lib/domain/types";
import { WorkplaceGeofenceEditor } from "./workplace-geofence";

export function WorkplaceLocationsCard({
  workplaces,
}: {
  workplaces: Workplace[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [label, setLabel] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");

  return (
    <Card id="locations">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="size-4 text-primary" aria-hidden /> Store locations
        </CardTitle>
        <CardDescription className="mt-1">
          Create branches or stores, then assign people in My Team and filter Schedule by location.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {workplaces.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {workplaces.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                {editingId === w.id ? (
                  <>
                    <Input
                      aria-label={`Rename ${w.label}`}
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      className="max-w-xs flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const res = await updateOrgWorkplace({ id: w.id, label: editLabel });
                          if (res.ok) {
                            toast.success("Location updated");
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
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 font-medium">{w.label}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditingId(w.id);
                        setEditLabel(w.label);
                      }}
                    >
                      Rename
                    </Button>
                  </>
                )}
                <WorkplaceGeofenceEditor workplace={w} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No locations yet. Add your first store or branch below.</p>
        )}

        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const res = await createOrgWorkplace({ label });
              if (res.ok) {
                toast.success(`Added ${res.data?.workplace.label ?? "location"}`);
                setLabel("");
                router.refresh();
              } else toast.error(res.error);
            });
          }}
        >
          <Field label="New location name" htmlFor="wp-new" className="min-w-[14rem] flex-1">
            <Input
              id="wp-new"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Parramatta"
              required
            />
          </Field>
          <Button type="submit" disabled={pending || !label.trim()}>
            {pending ? "Adding…" : "Add location"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
