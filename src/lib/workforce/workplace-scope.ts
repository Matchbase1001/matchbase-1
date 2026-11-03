import type { MemberLocations } from "@/lib/domain/types";
import { locationAllowed } from "@/lib/access/member-access";

/**
 * Whether a roster actor may act on a shift at this workplace.
 * Location-restricted members (hiring cities) must not decide swaps / extra
 * hours for workplaces outside their locations — even if they somehow hold
 * roster:edit via a custom set.
 *
 * Workplaces currently carry a free-text label (not a city FK). Match is
 * exact city equality against the label, or label contains the city token.
 */
export function workplaceAllowedForLocations(
  locations: MemberLocations,
  workplace: { id?: string; label: string },
): boolean {
  if (locations === "all") return true;
  if (locationAllowed(locations, workplace.label)) return true;
  const label = workplace.label.trim().toLowerCase();
  return locations.some((city) => {
    const token = city.trim().toLowerCase();
    if (!token) return false;
    return label === token || label.includes(token);
  });
}

export function assertWorkplaceRosterScope(
  locations: MemberLocations,
  workplace: { id?: string; label: string },
): string | null {
  if (workplaceAllowedForLocations(locations, workplace)) return null;
  return "You can only manage swaps and extra hours for workplaces in your locations.";
}
