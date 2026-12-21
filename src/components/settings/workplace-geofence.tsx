"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Crosshair, ExternalLink, LocateFixed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import type { Workplace } from "@/lib/domain/types";
import { DEFAULT_GEOFENCE_RADIUS_M, MAX_GEOFENCE_RADIUS_M, MIN_GEOFENCE_RADIUS_M } from "@/lib/workforce/geofence";
import { setOrgWorkplaceGeofence } from "@/server/actions/settings";

/** "-37.8047, 144.9717" (as copied from Google Maps) → numbers. */
export function parseCoordinates(text: string): { latitude: number; longitude: number } | null {
  const m = text.trim().match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
  if (!m) return null;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

const mapUrl = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;

/** Clock-in area for one location: centre point and radius. */
export function WorkplaceGeofenceEditor({ workplace }: { workplace: Workplace }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const has = workplace.latitude !== undefined && workplace.longitude !== undefined && !!workplace.geofenceRadiusM;
  const [editing, setEditing] = useState(false);
  const [coords, setCoords] = useState(has ? `${workplace.latitude!.toFixed(6)}, ${workplace.longitude!.toFixed(6)}` : "");
  const [radius, setRadius] = useState(String(workplace.geofenceRadiusM ?? DEFAULT_GEOFENCE_RADIUS_M));
  const [locating, setLocating] = useState(false);

  const save = (clear = false) =>
    start(async () => {
      const parsed = parseCoordinates(coords);
      if (!clear && !parsed) {
        toast.error("Paste the venue's coordinates, for example -37.8047, 144.9717.");
        return;
      }
      const res = await setOrgWorkplaceGeofence({
        id: workplace.id,
        latitude: clear ? null : parsed!.latitude,
        longitude: clear ? null : parsed!.longitude,
        radiusM: clear ? null : Number(radius) || DEFAULT_GEOFENCE_RADIUS_M,
      });
      if (res.ok) {
        toast.success(clear ? "Clock-in area removed" : "Clock-in area saved");
        setEditing(false);
        router.refresh();
      } else toast.error(res.error);
    });

  const useHere = () => {
    if (!("geolocation" in navigator)) {
      toast.error("This browser can't share its location.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        setCoords(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`);
        toast.message(`Location found (accurate to about ${Math.round(p.coords.accuracy)} m). Check it on the map, then save.`);
      },
      (err) => {
        setLocating(false);
        toast.error(err.code === err.PERMISSION_DENIED ? "Location permission was blocked for this site." : "Couldn't get a location. Paste coordinates instead.");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  if (!editing) {
    return (
      <div className="flex w-full flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
        <Crosshair className="size-3.5 shrink-0" aria-hidden />
        {has ? (
          <>
            <span>
              Clock-in allowed within <strong className="font-medium text-foreground">{workplace.geofenceRadiusM} m</strong> of this location
            </span>
            <a className="inline-flex items-center gap-1 text-primary hover:underline" href={mapUrl(workplace.latitude!, workplace.longitude!)} target="_blank" rel="noreferrer">
              View on map <ExternalLink className="size-3" aria-hidden />
            </a>
          </>
        ) : (
          <span>No clock-in area. Staff can clock in from anywhere.</span>
        )}
        <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setEditing(true)}>
          {has ? "Change" : "Set clock-in area"}
        </Button>
      </div>
    );
  }

  const preview = parseCoordinates(coords);
  return (
    <div className="w-full space-y-3 rounded-lg bg-surface-subtle p-3">
      <p className="text-[13px] text-muted-foreground">
        Staff can only clock in and out within this distance of the point below. In Google Maps, right-click the venue and click the coordinates to copy them.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Coordinates" htmlFor={`geo-${workplace.id}`} className="min-w-[16rem] flex-1">
          <Input id={`geo-${workplace.id}`} value={coords} onChange={(e) => setCoords(e.target.value)} placeholder="-37.8047, 144.9717" inputMode="decimal" />
        </Field>
        <Field label="Radius (metres)" htmlFor={`geo-r-${workplace.id}`} className="w-36">
          <Input
            id={`geo-r-${workplace.id}`}
            type="number"
            min={MIN_GEOFENCE_RADIUS_M}
            max={MAX_GEOFENCE_RADIUS_M}
            step={50}
            value={radius}
            onChange={(e) => setRadius(e.target.value)}
          />
        </Field>
        <Button type="button" variant="secondary" size="sm" onClick={useHere} disabled={locating}>
          <LocateFixed /> {locating ? "Finding…" : "Use where I am now"}
        </Button>
      </div>
      {preview ? (
        <a className="inline-flex items-center gap-1 text-[13px] text-primary hover:underline" href={mapUrl(preview.latitude, preview.longitude)} target="_blank" rel="noreferrer">
          Check this point on Google Maps <ExternalLink className="size-3" aria-hidden />
        </a>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={() => save(false)}>
          Save clock-in area
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
        {has ? (
          <Button type="button" size="sm" variant="ghost" className="ml-auto text-danger-fg" disabled={pending} onClick={() => save(true)}>
            Remove area
          </Button>
        ) : null}
      </div>
    </div>
  );
}
