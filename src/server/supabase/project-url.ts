/**
 * Supabase clients need the project origin, for example
 * https://<project-ref>.supabase.co. The dashboard also shows a Data API
 * address ending in /rest/v1. Pasting that makes Auth requests land on
 * PostgREST, which answers with PGRST125.
 */
export function supabaseProjectUrl(value: string): string {
  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return trimmed;
  if (url.username || url.password) return trimmed;
  return url.origin;
}
