/**
 * Clock-in location checks ("geofence").
 *
 * A workplace can carry a centre point and a radius. Clock in and clock out
 * are only accepted when the phone reports a position inside that circle.
 * Phones are imprecise indoors, so the reported accuracy is taken into account:
 *
 * - inside:    the whole accuracy circle sits inside the radius, or the point
 *              is inside and the fix is good enough to trust.
 * - outside:   even the closest edge of the accuracy circle is beyond the
 *              radius. The punch is refused.
 * - uncertain: the fix is too vague to say. The punch is accepted but the
 *              timesheet is flagged for a manager to look at.
 */

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface DevicePosition extends GeoPoint {
  /** Radius of the phone's 68% confidence circle, in metres. */
  accuracyM: number;
}

export interface WorkplaceGeofence extends GeoPoint {
  workplaceId: string;
  label: string;
  radiusM: number;
}

export type GeofenceStatus = "inside" | "outside" | "uncertain";

export interface GeofenceResult {
  status: GeofenceStatus;
  workplaceId: string;
  workplaceLabel: string;
  /** Straight-line distance from the workplace centre, rounded to the metre. */
  distanceM: number;
  accuracyM: number;
  radiusM: number;
}

/** Default radius when a manager sets a location without choosing one. */
export const DEFAULT_GEOFENCE_RADIUS_M = 500;
export const MIN_GEOFENCE_RADIUS_M = 50;
export const MAX_GEOFENCE_RADIUS_M = 5000;
/**
 * A fix this vague (or worse) is never trusted as "inside", however close its
 * centre is. Typical outdoor GPS is 5–20 m; indoor Wi-Fi positioning 20–100 m.
 */
export const MAX_TRUSTED_ACCURACY_M = 150;

const EARTH_RADIUS_M = 6_371_008.8;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres (haversine). */
export function distanceMetres(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isValidCoordinate(p: Partial<GeoPoint> | null | undefined): p is GeoPoint {
  return (
    !!p &&
    typeof p.latitude === "number" &&
    typeof p.longitude === "number" &&
    Number.isFinite(p.latitude) &&
    Number.isFinite(p.longitude) &&
    Math.abs(p.latitude) <= 90 &&
    Math.abs(p.longitude) <= 180 &&
    !(p.latitude === 0 && p.longitude === 0)
  );
}

/** Check one position against one workplace. */
export function evaluateGeofence(fence: WorkplaceGeofence, position: DevicePosition): GeofenceResult {
  const distance = distanceMetres(fence, position);
  const accuracy = Math.max(0, position.accuracyM);
  let status: GeofenceStatus;
  if (distance - accuracy > fence.radiusM) status = "outside";
  else if (distance + accuracy <= fence.radiusM) status = "inside";
  else if (distance <= fence.radiusM && accuracy <= MAX_TRUSTED_ACCURACY_M) status = "inside";
  else status = "uncertain";
  return {
    status,
    workplaceId: fence.workplaceId,
    workplaceLabel: fence.label,
    distanceM: Math.round(distance),
    accuracyM: Math.round(accuracy),
    radiusM: fence.radiusM,
  };
}

const RANK: Record<GeofenceStatus, number> = { inside: 0, uncertain: 1, outside: 2 };

/**
 * Check a position against every workplace the person may clock at and keep
 * the best answer (inside beats uncertain beats outside; ties go to the
 * nearest workplace). Returns null when none of them has a location set, which
 * means no check applies.
 */
export function bestGeofenceMatch(fences: WorkplaceGeofence[], position: DevicePosition): GeofenceResult | null {
  let best: GeofenceResult | null = null;
  for (const fence of fences) {
    const r = evaluateGeofence(fence, position);
    if (!best || RANK[r.status] < RANK[best.status] || (RANK[r.status] === RANK[best.status] && r.distanceM < best.distanceM)) best = r;
  }
  return best;
}

/** Plain-English reason shown to the employee when a punch is refused. */
export function outsideMessage(r: GeofenceResult): string {
  const km = r.distanceM >= 1000 ? `${(r.distanceM / 1000).toFixed(1)} km` : `${r.distanceM} m`;
  return `You're about ${km} from ${r.workplaceLabel}. Clocking is only allowed within ${r.radiusM} m of the venue.`;
}

/** Workplace fences an employee may clock against. */
export function fencesForEmployee(
  workplaces: { id: string; label: string; latitude?: number | null; longitude?: number | null; geofenceRadiusM?: number | null }[],
  employeeWorkplaceIds: string[],
  chosenWorkplaceId?: string,
): WorkplaceGeofence[] {
  const fenced = workplaces
    .filter((w) => isValidCoordinate({ latitude: w.latitude ?? undefined, longitude: w.longitude ?? undefined }) && (w.geofenceRadiusM ?? 0) > 0)
    .map((w) => ({ workplaceId: w.id, label: w.label, latitude: w.latitude!, longitude: w.longitude!, radiusM: w.geofenceRadiusM! }));
  if (chosenWorkplaceId) {
    const chosen = fenced.filter((f) => f.workplaceId === chosenWorkplaceId);
    if (chosen.length) return chosen;
  }
  const assigned = fenced.filter((f) => employeeWorkplaceIds.includes(f.workplaceId));
  // Someone not assigned to a specific location may clock at any fenced one.
  return assigned.length ? assigned : employeeWorkplaceIds.length ? [] : fenced;
}
