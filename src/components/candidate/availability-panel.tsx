"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save } from "lucide-react";
import type { WeeklyAvailability } from "@/lib/domain/types";
import { updateAvailability } from "@/server/actions/candidate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/primitives";
import { AvailabilityEditor, availabilityHasErrors } from "./availability-editor";

export function AvailabilityPanel({ initial, applications }: { initial: WeeklyAvailability; applications: { id: string; label: string }[] }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [share, setShare] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const invalid = availabilityHasErrors(value);

  const save = () =>
    start(async () => {
      const res = await updateAvailability(value, share);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const n = res.data?.updatedApplications ?? 0;
      toast.success(n ? `Availability saved and shared with ${n} application${n === 1 ? "" : "s"}.` : "Availability saved.");
      setShare([]);
      router.refresh();
    });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card>
        <CardHeader>
          <CardTitle>Weekly availability</CardTitle>
          <CardDescription>When can you usually work? Leave a finish time blank if it varies — employers will ask instead of assuming.</CardDescription>
        </CardHeader>
        <CardContent>
          <AvailabilityEditor value={value} onChange={setValue} disabled={pending} />
        </CardContent>
      </Card>
      <div className="space-y-4 lg:sticky lg:top-32 lg:self-start">
        {applications.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Share with active applications</CardTitle>
              <CardDescription>Applications keep the availability you gave when applying unless you choose to update them.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {applications.map((a) => (
                <label key={a.id} className="flex items-start gap-2.5 text-sm">
                  <Checkbox className="mt-0.5" checked={share.includes(a.id)} onCheckedChange={(c) => setShare(c ? [...share, a.id] : share.filter((x) => x !== a.id))} />
                  {a.label}
                </label>
              ))}
            </CardContent>
          </Card>
        ) : null}
        <Button className="w-full" size="lg" onClick={save} disabled={pending || invalid}>
          <Save /> {pending ? "Saving…" : "Save availability"}
        </Button>
        {invalid ? <p className="text-xs text-danger-fg">Fix the highlighted times before saving.</p> : null}
      </div>
    </div>
  );
}
