import type { GeoPoint, Money, PayPeriod } from "@/lib/domain/types";

const DEFAULT_HOURS_PER_WEEK = 38;

/** Annualise pay so different pay periods can be compared. Never converts currency. */
export function toAnnual(amount: number, period: PayPeriod, hoursPerWeek = DEFAULT_HOURS_PER_WEEK): number {
  switch (period) {
    case "hour":
      return amount * hoursPerWeek * 52;
    case "week":
      return amount * 52;
    case "month":
      return amount * 12;
    case "year":
      return amount;
  }
}

export function convertPeriod(amount: number, from: PayPeriod, to: PayPeriod, hoursPerWeek = DEFAULT_HOURS_PER_WEEK): number {
  const annual = toAnnual(amount, from, hoursPerWeek);
  switch (to) {
    case "hour":
      return annual / 52 / hoursPerWeek;
    case "week":
      return annual / 52;
    case "month":
      return annual / 12;
    case "year":
      return annual;
  }
}

export function formatMoney(m: Pick<Money, "amount" | "currency"> & { period?: PayPeriod }): string {
  const value = new Intl.NumberFormat("en", {
    style: "currency",
    currency: m.currency,
    maximumFractionDigits: m.amount < 100 ? 2 : 0,
  }).format(m.amount);
  if (!m.period) return value;
  const suffix = { hour: "/hr", week: "/wk", month: "/mo", year: "/yr" }[m.period];
  return `${value}${suffix}`;
}

export function formatSalaryRange(s: { min: number; max: number; currency: string; period: PayPeriod }): string {
  const fmt = (n: number) =>
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: s.currency,
      maximumFractionDigits: n < 100 ? 2 : 0,
      notation: n >= 100000 ? "compact" : "standard",
    }).format(n);
  const suffix = { hour: "/hr", week: "/wk", month: "/mo", year: "/yr" }[s.period];
  return s.min === s.max ? `${fmt(s.min)}${suffix}` : `${fmt(s.min)}–${fmt(s.max)}${suffix}`;
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: Pick<GeoPoint, "lat" | "lng">, b: Pick<GeoPoint, "lat" | "lng">): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
