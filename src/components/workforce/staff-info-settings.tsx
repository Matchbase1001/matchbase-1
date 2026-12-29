"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Eye, EyeOff, MapPin, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form-controls";
import type { CoworkerVisibility } from "@/lib/domain/types";
import { saveStaffInfo } from "@/server/actions/staff-app";

type Place = { id: string; label: string; address: string; notes: string; coworkers: CoworkerVisibility };

const MODES: { id: CoworkerVisibility; title: string; body: string; icon: typeof Users }[] = [
  { id: "everyone", title: "Everyone on the shift", body: "Small teams see everyone. Shifts with over 12 people show supervisors and the person's own area, with other areas as counts.", icon: Users },
  { id: "area", title: "Only their own area", body: "Supervisors plus people in the same area or role. Good for big events.", icon: Eye },
  { id: "hidden", title: "Don't show", body: "Staff only see their own shift.", icon: EyeOff },
];

function PlaceForm({ place, canEdit, showName }: { place: Place; canEdit: boolean; showName: boolean }) {
  const [address, setAddress] = useState(place.address);
  const [notes, setNotes] = useState(place.notes);
  const [mode, setMode] = useState<CoworkerVisibility>(place.coworkers);
  const [pending, start] = useTransition();
  const dirty = address !== place.address || notes !== place.notes || mode !== place.coworkers;
  return (
    <form
      className="space-y-3 rounded-2xl border border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveStaffInfo({ workplaceId: place.id, address, notes, coworkers: mode });
          if (r.ok) toast.success("Saved. Staff see it on their shifts.");
          else toast.error(r.error);
        });
      }}
    >
      {showName ? <h3 className="text-[15px] font-semibold">{place.label}</h3> : null}
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">Address</span>
        <Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} disabled={!canEdit} placeholder="123 Elizabeth Street, Melbourne VIC 3000" />
      </label>
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">Before you arrive</span>
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
          rows={3}
          disabled={!canEdit}
          placeholder="Use the staff door on the laneway. Black top and comfy shoes. Bring your water bottle."
        />
        <span className="text-xs text-muted-foreground">Entrance, where to sign in, dress code, what to bring.</span>
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Who staff can see on their shift</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {MODES.map((m) => (
            <label
              key={m.id}
              className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3 text-[13px] transition-colors ${mode === m.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/40"} ${canEdit ? "" : "cursor-default opacity-70"}`}
            >
              <span className="flex items-center gap-1.5 font-semibold">
                <input type="radio" name={`cw-${place.id}`} className="sr-only" checked={mode === m.id} disabled={!canEdit} onChange={() => setMode(m.id)} />
                <m.icon className="size-4 text-primary" aria-hidden />
                {m.title}
              </span>
              <span className="text-muted-foreground">{m.body}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {canEdit ? (
        <Button type="submit" size="sm" disabled={!dirty || pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : null}
    </form>
  );
}

/** What staff see on each shift in their app: the address (with directions), arrival notes and who else is on. */
export function StaffInfoSettings({ places, canEdit }: { places: Place[]; canEdit: boolean }) {
  return (
    <section id="staff-info" className="scroll-mt-24 rounded-3xl border border-card-border bg-surface p-5 shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <MapPin className="size-5" aria-hidden />
        </span>
        <div>
          <h2 className="text-[17px] font-semibold">What staff see on their shift</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Shown in the app on every shift, with a Directions button. Staff can also add their shifts to their phone calendar.
          </p>
        </div>
      </div>
      <div className="mt-4 space-y-3">
        {places.map((p) => (
          <PlaceForm key={p.id} place={p} canEdit={canEdit} showName={places.length > 1} />
        ))}
      </div>
    </section>
  );
}
