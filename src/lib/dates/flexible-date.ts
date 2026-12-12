/** Australian date entry: type DD/MM/YYYY or 8 digits, or keep an ISO yyyy-mm-dd value. */

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function isRealDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isoDate(year: number, month: number, day: number): string | null {
  if (!isRealDate(year, month, day)) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Accepts 11/12/2026, 11-12-2026, 11122026, or 2026-12-11. Incomplete text returns null. */
export function parseFlexibleDate(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const separated = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(text);
  if (separated) return isoDate(Number(separated[3]), Number(separated[2]), Number(separated[1]));
  const digits = text.replace(/\D/g, "");
  if (digits.length === 8 && digits === text.replace(/\s/g, "")) {
    return isoDate(Number(digits.slice(4)), Number(digits.slice(2, 4)), Number(digits.slice(0, 2)));
  }
  return null;
}

export function formatAuDate(iso: string | null | undefined): string {
  const parsed = iso ? parseFlexibleDate(iso.slice(0, 10)) : null;
  if (!parsed) return "";
  const [year, month, day] = parsed.split("-");
  return `${day}/${month}/${year}`;
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function shiftMonth(iso: string, delta: number): string {
  const [year, month] = iso.slice(0, 10).split("-").map(Number);
  const date = new Date(Date.UTC(year || 2026, (month || 1) - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-01`;
}

export function monthLabel(iso: string): string {
  const [year, month] = iso.slice(0, 7).split("-").map(Number);
  return new Intl.DateTimeFormat("en-AU", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

export function dayLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/** Monday-first cells. Nulls are the blank days before the 1st. */
export function monthCells(iso: string): (string | null)[] {
  const [year, month] = iso.slice(0, 7).split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= count; day++) cells.push(isoDate(year, month, day));
  return cells;
}
