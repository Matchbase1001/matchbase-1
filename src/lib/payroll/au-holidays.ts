/** AU public holidays for 2026 and 2027. Used for Payroll settings → Holidays and to split hours for payroll. */

export type HolidayGroup =
  | "act"
  | "nsw"
  | "nt"
  | "qld"
  | "sa"
  | "tas"
  | "vic"
  | "wa"
  | "national";

export type HolidayRow = {
  id: string;
  name: string;
  /** ISO date YYYY-MM-DD */
  date: string;
  groups: HolidayGroup[];
};

export const HOLIDAY_GROUPS: { id: HolidayGroup | "all"; label: string }[] = [
  { id: "all", label: "All Holidays" },
  { id: "act", label: "Australian Capital Territory" },
  { id: "nsw", label: "New South Wales" },
  { id: "nt", label: "Northern Territory" },
  { id: "qld", label: "Queensland" },
  { id: "sa", label: "South Australia" },
  { id: "tas", label: "Tasmania" },
  { id: "vic", label: "Victoria" },
  { id: "wa", label: "Western Australia" },
];

const ALL_STATES: HolidayGroup[] = ["act", "nsw", "nt", "qld", "sa", "tas", "vic", "wa"];

export const AU_HOLIDAYS_2026: HolidayRow[] = [
  { id: "nyd", name: "New Year's Day", date: "2026-01-01", groups: ALL_STATES },
  { id: "aus", name: "Australia Day", date: "2026-01-26", groups: ALL_STATES },
  { id: "lab_vic", name: "Labour Day", date: "2026-03-02", groups: ["vic"] },
  { id: "lab_wa", name: "Labour Day", date: "2026-03-02", groups: ["wa"] },
  { id: "can", name: "Canberra Day", date: "2026-03-09", groups: ["act"] },
  { id: "lab_tas", name: "Eight Hours Day", date: "2026-03-09", groups: ["tas"] },
  { id: "mar_sa", name: "Adelaide Cup Day", date: "2026-03-09", groups: ["sa"] },
  { id: "gf", name: "Good Friday", date: "2026-04-03", groups: ALL_STATES },
  { id: "esat", name: "Easter Saturday", date: "2026-04-04", groups: ["act", "nsw", "nt", "qld", "sa", "vic"] },
  { id: "esun", name: "Easter Sunday", date: "2026-04-05", groups: ["act", "nsw", "qld", "vic"] },
  { id: "emon", name: "Easter Monday", date: "2026-04-06", groups: ALL_STATES },
  { id: "anzac", name: "Anzac Day", date: "2026-04-25", groups: ALL_STATES },
  { id: "lab_qld", name: "Labour Day", date: "2026-05-04", groups: ["qld"] },
  { id: "may_nt", name: "May Day", date: "2026-05-04", groups: ["nt"] },
  { id: "recon", name: "Reconciliation Day", date: "2026-06-01", groups: ["act"] },
  { id: "wk_wa", name: "Western Australia Day", date: "2026-06-01", groups: ["wa"] },
  { id: "kb_most", name: "King's Birthday", date: "2026-06-08", groups: ["act", "nsw", "nt", "sa", "tas", "vic"] },
  { id: "afl", name: "Friday before the AFL Grand Final", date: "2026-09-25", groups: ["vic"] },
  { id: "lab_nsw", name: "Labour Day", date: "2026-10-05", groups: ["act", "nsw", "sa"] },
  { id: "kb_qld", name: "King's Birthday", date: "2026-10-05", groups: ["qld"] },
  { id: "kb_wa", name: "King's Birthday", date: "2026-09-28", groups: ["wa"] },
  { id: "mel", name: "Melbourne Cup Day", date: "2026-11-03", groups: ["vic"] },
  { id: "xmas", name: "Christmas Day", date: "2026-12-25", groups: ALL_STATES },
  { id: "box", name: "Boxing Day", date: "2026-12-26", groups: ["act", "nsw", "nt", "qld", "tas", "vic", "wa"] },
  { id: "proc", name: "Proclamation Day", date: "2026-12-28", groups: ["sa"] },
];

/**
 * 2027 from the Fair Work Ombudsman and Business Victoria / NSW lists
 * (checked Dec 2026). Victoria and NSW are complete; other states have the
 * shared days and their weekend substitutes, so check their own regional days.
 * The AFL Grand Final Friday is still to be confirmed by Business Victoria.
 */
export const AU_HOLIDAYS_2027: HolidayRow[] = [
  { id: "nyd_27", name: "New Year's Day", date: "2027-01-01", groups: ALL_STATES },
  { id: "aus_27", name: "Australia Day", date: "2027-01-26", groups: ALL_STATES },
  { id: "lab_vic_27", name: "Labour Day", date: "2027-03-08", groups: ["vic"] },
  { id: "gf_27", name: "Good Friday", date: "2027-03-26", groups: ALL_STATES },
  { id: "esat_27", name: "Easter Saturday", date: "2027-03-27", groups: ["act", "nsw", "nt", "qld", "sa", "vic"] },
  { id: "esun_27", name: "Easter Sunday", date: "2027-03-28", groups: ["act", "nsw", "qld", "vic"] },
  { id: "emon_27", name: "Easter Monday", date: "2027-03-29", groups: ALL_STATES },
  { id: "anzac_27", name: "Anzac Day", date: "2027-04-25", groups: ALL_STATES },
  { id: "anzac_add_27", name: "Anzac Day (additional day)", date: "2027-04-26", groups: ["act", "nsw", "wa"] },
  { id: "kb_27", name: "King's Birthday", date: "2027-06-14", groups: ["act", "nsw", "nt", "sa", "tas", "vic"] },
  { id: "afl_27", name: "Friday before the AFL Grand Final (to be confirmed)", date: "2027-09-24", groups: ["vic"] },
  { id: "lab_nsw_27", name: "Labour Day", date: "2027-10-04", groups: ["act", "nsw", "sa"] },
  { id: "mel_27", name: "Melbourne Cup Day", date: "2027-11-02", groups: ["vic"] },
  { id: "xmas_27", name: "Christmas Day", date: "2027-12-25", groups: ALL_STATES },
  { id: "box_27", name: "Boxing Day", date: "2027-12-26", groups: ["act", "nsw", "nt", "qld", "tas", "vic", "wa"] },
  { id: "xmas_add_27", name: "Additional day for Christmas Day", date: "2027-12-27", groups: ALL_STATES },
  { id: "box_add_27", name: "Additional day for Boxing Day", date: "2027-12-28", groups: ["act", "nsw", "nt", "qld", "tas", "vic", "wa"] },
];

export const AU_HOLIDAYS: HolidayRow[] = [...AU_HOLIDAYS_2026, ...AU_HOLIDAYS_2027];

/** Holiday dates for one state (or all), every year we hold. */
export function holidayDatesFor(group: HolidayGroup | "all"): string[] {
  return [...new Set(holidaysForGroup(group).map((h) => h.date))].sort();
}

export function formatHolidayDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
}

export function holidaysForGroup(group: HolidayGroup | "all"): HolidayRow[] {
  const rows =
    group === "all"
      ? AU_HOLIDAYS
      : AU_HOLIDAYS.filter((h) => h.groups.includes(group));
  return [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/** Holiday state from an Australian time zone (Australia/Sydney → NSW, Melbourne → VIC …). Victoria when unknown. */
export function holidayGroupForTimeZone(timeZone: string | undefined | null): HolidayGroup {
  const city = (timeZone ?? "").split("/")[1]?.toLowerCase() ?? "";
  const map: Record<string, HolidayGroup> = { melbourne: "vic", sydney: "nsw", brisbane: "qld", adelaide: "sa", perth: "wa", hobart: "tas", darwin: "nt", canberra: "act" };
  return map[city] ?? "vic";
}
