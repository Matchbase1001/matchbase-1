/**
 * Curated Australian localities for the demo (suburb + postcode + metro city).
 * Labels are stored as "Suburb 2010" so employer entry and candidate search stay aligned.
 */

export type AuLocality = {
  suburb: string;
  postcode: string;
  /** Matches LOCATION_PRESETS / AUSTRALIAN_REGIONS city name. */
  city: string;
  state: string;
  lat: number;
  lng: number;
};

/** Canonical job/search label: suburb name plus 4-digit postcode. */
export function localityLabel(loc: Pick<AuLocality, "suburb" | "postcode">): string {
  return `${loc.suburb} ${loc.postcode}`;
}

export const AU_LOCALITIES: AuLocality[] = [
  // Sydney
  { suburb: "Sydney CBD", postcode: "2000", city: "Sydney", state: "NSW", lat: -33.8688, lng: 151.2093 },
  { suburb: "Surry Hills", postcode: "2010", city: "Sydney", state: "NSW", lat: -33.8861, lng: 151.2111 },
  { suburb: "Newtown", postcode: "2042", city: "Sydney", state: "NSW", lat: -33.8979, lng: 151.1794 },
  { suburb: "Bondi", postcode: "2026", city: "Sydney", state: "NSW", lat: -33.8915, lng: 151.2767 },
  { suburb: "Parramatta", postcode: "2150", city: "Sydney", state: "NSW", lat: -33.815, lng: 151.0011 },
  { suburb: "Chatswood", postcode: "2067", city: "Sydney", state: "NSW", lat: -33.7969, lng: 151.1803 },
  { suburb: "Marrickville", postcode: "2204", city: "Sydney", state: "NSW", lat: -33.911, lng: 151.155 },
  { suburb: "Strathfield", postcode: "2135", city: "Sydney", state: "NSW", lat: -33.8732, lng: 151.0942 },
  { suburb: "Manly", postcode: "2095", city: "Sydney", state: "NSW", lat: -33.7969, lng: 151.2876 },
  { suburb: "Penrith", postcode: "2750", city: "Sydney", state: "NSW", lat: -33.7511, lng: 150.6942 },
  { suburb: "Hurstville", postcode: "2220", city: "Sydney", state: "NSW", lat: -33.9673, lng: 151.1028 },
  { suburb: "Ryde", postcode: "2112", city: "Sydney", state: "NSW", lat: -33.8152, lng: 151.1037 },
  { suburb: "Pitt Street", postcode: "2000", city: "Sydney", state: "NSW", lat: -33.8705, lng: 151.208 },
  // Melbourne
  { suburb: "Melbourne CBD", postcode: "3000", city: "Melbourne", state: "VIC", lat: -37.8136, lng: 144.9631 },
  { suburb: "Carlton", postcode: "3053", city: "Melbourne", state: "VIC", lat: -37.8001, lng: 144.9671 },
  { suburb: "Fitzroy", postcode: "3065", city: "Melbourne", state: "VIC", lat: -37.7984, lng: 144.9784 },
  { suburb: "Richmond", postcode: "3121", city: "Melbourne", state: "VIC", lat: -37.8183, lng: 145.0018 },
  { suburb: "St Kilda", postcode: "3182", city: "Melbourne", state: "VIC", lat: -37.8676, lng: 144.9809 },
  { suburb: "Footscray", postcode: "3011", city: "Melbourne", state: "VIC", lat: -37.8002, lng: 144.8995 },
  { suburb: "Box Hill", postcode: "3128", city: "Melbourne", state: "VIC", lat: -37.8189, lng: 145.1218 },
  { suburb: "Chadstone", postcode: "3148", city: "Melbourne", state: "VIC", lat: -37.8862, lng: 145.0838 },
  { suburb: "Dandenong", postcode: "3175", city: "Melbourne", state: "VIC", lat: -37.9875, lng: 145.2149 },
  // Brisbane
  { suburb: "Brisbane CBD", postcode: "4000", city: "Brisbane", state: "QLD", lat: -27.4698, lng: 153.0251 },
  { suburb: "Fortitude Valley", postcode: "4006", city: "Brisbane", state: "QLD", lat: -27.4565, lng: 153.0344 },
  { suburb: "South Brisbane", postcode: "4101", city: "Brisbane", state: "QLD", lat: -27.4806, lng: 153.0174 },
  // Perth
  { suburb: "Perth CBD", postcode: "6000", city: "Perth", state: "WA", lat: -31.9505, lng: 115.8605 },
  { suburb: "Fremantle", postcode: "6160", city: "Perth", state: "WA", lat: -32.0569, lng: 115.7439 },
  { suburb: "Joondalup", postcode: "6027", city: "Perth", state: "WA", lat: -31.745, lng: 115.766 },
  { suburb: "Welshpool", postcode: "6106", city: "Perth", state: "WA", lat: -31.992, lng: 115.949 },
  { suburb: "Malaga", postcode: "6090", city: "Perth", state: "WA", lat: -31.864, lng: 115.89 },
  // Adelaide
  { suburb: "Adelaide CBD", postcode: "5000", city: "Adelaide", state: "SA", lat: -34.9285, lng: 138.6007 },
  { suburb: "Glenelg", postcode: "5045", city: "Adelaide", state: "SA", lat: -34.9805, lng: 138.515 },
  { suburb: "Norwood", postcode: "5067", city: "Adelaide", state: "SA", lat: -34.921, lng: 138.635 },
  { suburb: "Mawson Lakes", postcode: "5095", city: "Adelaide", state: "SA", lat: -34.8105, lng: 138.613 },
  // Gold Coast
  { suburb: "Southport", postcode: "4215", city: "Gold Coast", state: "QLD", lat: -27.967, lng: 153.4 },
  { suburb: "Surfers Paradise", postcode: "4217", city: "Gold Coast", state: "QLD", lat: -28.002, lng: 153.429 },
  { suburb: "Robina", postcode: "4226", city: "Gold Coast", state: "QLD", lat: -28.071, lng: 153.384 },
  { suburb: "Yatala", postcode: "4207", city: "Gold Coast", state: "QLD", lat: -27.75, lng: 153.23 },
  // Other metros (city centres)
  { suburb: "Newcastle", postcode: "2300", city: "Newcastle", state: "NSW", lat: -32.9283, lng: 151.7817 },
  { suburb: "Canberra", postcode: "2600", city: "Canberra", state: "ACT", lat: -35.2809, lng: 149.13 },
  { suburb: "Wollongong", postcode: "2500", city: "Wollongong", state: "NSW", lat: -34.4278, lng: 150.8931 },
  { suburb: "Hobart", postcode: "7000", city: "Hobart", state: "TAS", lat: -42.8821, lng: 147.3272 },
  { suburb: "Geelong", postcode: "3220", city: "Geelong", state: "VIC", lat: -38.1499, lng: 144.3617 },
  { suburb: "Townsville", postcode: "4810", city: "Townsville", state: "QLD", lat: -19.259, lng: 146.8169 },
  { suburb: "Cairns", postcode: "4870", city: "Cairns", state: "QLD", lat: -16.9186, lng: 145.7781 },
  { suburb: "Darwin", postcode: "0800", city: "Darwin", state: "NT", lat: -12.4634, lng: 130.8456 },
  { suburb: "Launceston", postcode: "7250", city: "Launceston", state: "TAS", lat: -41.4332, lng: 147.1441 },
];

export function localitiesForPostcode(postcode: string): AuLocality[] {
  const pc = postcode.trim();
  if (!/^\d{4}$/.test(pc)) return [];
  return AU_LOCALITIES.filter((l) => l.postcode === pc);
}

/** Match by postcode (exact) or suburb / city substring. */
export function searchLocalities(query: string, limit = 8): AuLocality[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  if (/^\d{4}$/.test(q)) return localitiesForPostcode(q).slice(0, limit);

  const scored = AU_LOCALITIES.map((l) => {
    const suburb = l.suburb.toLowerCase();
    const city = l.city.toLowerCase();
    let score = 0;
    if (suburb === q) score = 100;
    else if (suburb.startsWith(q)) score = 80;
    else if (suburb.includes(q)) score = 60;
    else if (city.startsWith(q)) score = 40;
    else if (l.postcode.startsWith(q)) score = 30;
    else if (`${suburb} ${l.postcode}`.includes(q)) score = 20;
    return { l, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.l.suburb.localeCompare(b.l.suburb));

  return scored.slice(0, limit).map((x) => x.l);
}

/** True when a stored job label includes a 4-digit postcode (suburb was set). */
export function locationHasPostcode(label: string): boolean {
  return /\b\d{4}\b/.test(label.trim());
}

/** Look up by exact suburb name (case-insensitive), optionally scoped to a city. */
export function findLocalityBySuburb(suburb: string, city?: string): AuLocality | undefined {
  const key = suburb.trim().toLowerCase();
  return AU_LOCALITIES.find((l) => l.suburb.toLowerCase() === key && (!city || l.city === city));
}
