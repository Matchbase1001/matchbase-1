"use server";

import { z } from "zod";

export type AddressSuggestion = {
  id: string;
  label: string;
  /** Structured bits when Nominatim returns them. */
  suburb?: string;
  state?: string;
  postcode?: string;
  country?: string;
};

const querySchema = z.string().trim().min(3).max(120);

type NominatimHit = {
  place_id: number;
  display_name: string;
  address?: {
    house_number?: string;
    road?: string;
    suburb?: string;
    neighbourhood?: string;
    city?: string;
    town?: string;
    village?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
};

function formatAuLabel(hit: NominatimHit): string {
  const a = hit.address;
  if (!a) return hit.display_name;
  const line1 = [a.house_number, a.road].filter(Boolean).join(" ");
  const locality = a.suburb || a.neighbourhood || a.city || a.town || a.village;
  const parts = [line1 || undefined, locality, a.state, a.postcode].filter(Boolean);
  return parts.length >= 2 ? parts.join(", ") : hit.display_name;
}

/**
 * Live address lookup via OpenStreetMap Nominatim, scoped to Australia.
 * No API key required; results are suggestions the employer picks — not free-text invent.
 */
export async function searchAddresses(query: string): Promise<{ ok: true; results: AddressSuggestion[] } | { ok: false; error: string }> {
  const parsed = querySchema.safeParse(query);
  if (!parsed.success) return { ok: true, results: [] };

  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", parsed.data);
  url.searchParams.set("format", "json");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("countrycodes", "au");
  url.searchParams.set("limit", "8");

  try {
    const res = await fetch(url.toString(), {
      headers: {
        Accept: "application/json",
        // Nominatim requires a valid identifying User-Agent.
        "User-Agent": "Matchbase/1.0 (payroll address search; https://matchbase.local)",
      },
      // Avoid Next caching stale address results across users.
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return { ok: false, error: "Address search is temporarily unavailable. Try again or enter the address manually." };
    const data = (await res.json()) as NominatimHit[];
    const results: AddressSuggestion[] = data.map((hit) => {
      const a = hit.address;
      return {
        id: String(hit.place_id),
        label: formatAuLabel(hit),
        suburb: a?.suburb || a?.neighbourhood || a?.city || a?.town,
        state: a?.state,
        postcode: a?.postcode,
        country: a?.country || "Australia",
      };
    });
    // Dedupe identical labels
    const seen = new Set<string>();
    return {
      ok: true,
      results: results.filter((r) => {
        if (seen.has(r.label)) return false;
        seen.add(r.label);
        return true;
      }),
    };
  } catch {
    return { ok: false, error: "Could not reach address search. Check your connection or enter the address manually." };
  }
}
