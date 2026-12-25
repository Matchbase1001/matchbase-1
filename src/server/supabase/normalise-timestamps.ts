/** Database UTC timestamps ("…+00:00", with or without fractions) → the app's toISOString() form ("….000Z"). */
const PG_UTC_TIMESTAMP = /"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?\+00:00"/g;
export function normaliseTimestamps(text: string): string {
  return text.replace(PG_UTC_TIMESTAMP, (_m, base: string, frac?: string) => `"${base}.${(frac ?? "").padEnd(3, "0").slice(0, 3)}Z"`);
}
