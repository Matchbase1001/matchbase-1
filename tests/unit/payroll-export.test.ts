import { describe, expect, it } from "vitest";
import type { Employee, Timesheet } from "@/lib/domain/workforce";
import { buildPeriodHours, categoryFor, periodBounds, weekStart, type PayPeriod } from "@/lib/payroll/export/hours";
import { employmentHeroCsv, genericCsv, myobTimesheetTxt, splitName, xeroTimesheetPayload } from "@/lib/payroll/export/formats";

const TZ = "Australia/Melbourne";
// Week of Mon 1 Feb 2027 – Sun 7 Feb 2027 (AEDT, UTC+11).
const period: PayPeriod = { start: "2027-02-01", end: "2027-02-07", timeZone: TZ };

const emp = (id: string, name: string, payrollIds: Employee["payrollIds"] = {}): Employee =>
  ({
    id,
    orgId: "o",
    fullName: name,
    email: `${id}@x.com`,
    payrollIds,
    workplaceIds: [],
    roleTitle: "",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2027-01-01",
    status: "active",
    leave: [],
    version: 1,
    createdAt: "",
    updatedAt: "",
  }) as Employee;

// Local Melbourne time → UTC ISO (AEDT is UTC+11 in February).
const at = (date: string, time: string) => new Date(`${date}T${time}:00+11:00`).toISOString();

const ts = (id: string, employeeId: string, s: string, e: string, extra: Partial<Timesheet> = {}): Timesheet =>
  ({
    id,
    orgId: "o",
    employeeId,
    status: "approved",
    startsAt: s,
    endsAt: e,
    breaks: [],
    timezone: TZ,
    workplaceLabel: "REB",
    roleTitle: "",
    revision: 1,
    submittedBy: "u",
    version: 1,
    createdAt: "",
    updatedAt: "",
    ...extra,
  }) as Timesheet;

const alex = emp("e1", "Alex Kim", { xero: "x-1", employment_hero: "EH1", myob: "C001" });
const bo = emp("e2", "Bo");

const sheets = [
  // Thursday 10:00–18:30 with a 30 min unpaid meal: 8h ordinary.
  ts("t1", "e1", at("2027-02-04", "10:00"), at("2027-02-04", "18:30"), {
    breaks: [{ startsAt: at("2027-02-04", "13:00"), endsAt: at("2027-02-04", "13:30"), paid: false }],
  }),
  // Saturday 22:00 – Sunday 02:00: 2h Saturday + 2h Sunday.
  ts("t2", "e1", at("2027-02-06", "22:00"), at("2027-02-07", "02:00")),
  // Not approved: ignored.
  ts("t3", "e1", at("2027-02-05", "10:00"), at("2027-02-05", "12:00"), { status: "submitted" }),
  // Previous week: ignored.
  ts("t4", "e1", at("2027-01-31", "10:00"), at("2027-01-31", "12:00")),
  // Bo has no payroll IDs.
  ts("t5", "e2", at("2027-02-02", "09:00"), at("2027-02-02", "12:00")),
];

const hours = buildPeriodHours({ period, employees: [alex, bo], timesheets: sheets, holidays: new Set() });
const alexH = hours.find((h) => h.employeeId === "e1")!;

describe("buildPeriodHours", () => {
  it("counts only approved timesheets that start in the period", () => {
    expect(alexH.timesheetIds).toEqual(["t1", "t2"]);
  });
  it("takes unpaid breaks off and splits overnight shifts at local midnight", () => {
    expect(alexH.days).toEqual([
      { date: "2027-02-04", category: "ordinary", minutes: 480 },
      { date: "2027-02-06", category: "saturday", minutes: 120 },
      { date: "2027-02-07", category: "sunday", minutes: 120 },
    ]);
    expect(alexH.totalMinutes).toBe(720);
    expect(alexH.shifts[0]).toMatchObject({ date: "2027-02-04", startTime: "10:00", endTime: "18:30", unpaidBreakMinutes: 30, payableMinutes: 480, breaks: [{ start: "13:00", end: "13:30" }] });
    expect(alexH.shifts[1]!.categoryMinutes).toEqual({ saturday: 120, sunday: 120 });
  });
  it("uses public holidays before weekdays", () => {
    const h = buildPeriodHours({ period, employees: [alex], timesheets: [sheets[0]!], holidays: new Set(["2027-02-04"]) });
    expect(h[0]!.days[0]!.category).toBe("public_holiday");
    expect(categoryFor("2027-02-06", new Set())).toBe("saturday");
  });
  it("bounds the period in local time", () => {
    expect(periodBounds(period)).toEqual({ fromIso: "2027-01-31T13:00:00.000Z", toIso: "2027-02-07T13:00:00.000Z" });
    expect(weekStart("2027-02-07")).toBe("2027-02-01");
  });
});

describe("Employment Hero CSV", () => {
  it("writes real shift times by default and lists people without an ID", () => {
    const f = employmentHeroCsv(hours, period);
    const lines = f.content.trim().split("\r\n");
    expect(lines[0]).toBe("Employee External ID,Start Date and Time,End Date and Time,Break Start Date and Time,Break End Date and Time,Comments");
    expect(lines[1]).toBe("EH1,04/02/2027 10:00,04/02/2027 18:30,04/02/2027 13:00,04/02/2027 13:30,");
    expect(lines[2]).toBe("EH1,06/02/2027 22:00,07/02/2027 02:00,,,");
    expect(f.missing).toEqual([{ employeeId: "e2", fullName: "Bo", reason: "No Employment Hero external ID" }]);
  });
  it("can write hours per pay category", () => {
    const f = employmentHeroCsv(hours, period, { ehMode: "categories", categoryCodes: { ordinary: "ORD", saturday: "SAT", sunday: "SUN" } });
    expect(f.content).toContain("EH1,04/02/2027,8.00,P,ORD,");
    expect(f.content).toContain("EH1,06/02/2027,2.00,P,SAT,saturday");
    expect(f.content).toContain("EH1,07/02/2027,2.00,P,SUN,sunday");
  });
});

describe("MYOB timesheet import", () => {
  it("starts with {} and is tab separated", () => {
    const f = myobTimesheetTxt(hours, period, { categoryCodes: { ordinary: "Base Hourly", saturday: "Saturday Penalty" } });
    const lines = f.content.split("\r\n");
    expect(lines[0]).toBe("{}");
    expect(lines[1]!.split("\t")).toEqual(["Emp. Co./Last Name", "Emp. First Name", "Payroll Category", "Job", "Notes", "Date", "Units", "Emp. Card ID"]);
    expect(lines[2]!.split("\t")).toEqual(["Kim", "Alex", "Base Hourly", "", "Matchbase ordinary", "04/02/2027", "8.00", "C001"]);
    expect(lines[3]!.split("\t")[2]).toBe("Saturday Penalty");
    // No Sunday mapping: falls back to ordinary.
    expect(lines[4]!.split("\t")[2]).toBe("Base Hourly");
    expect(f.missing.map((m) => m.fullName)).toEqual(["Bo"]);
  });
});

describe("generic CSV", () => {
  it("includes everyone with per-category hours", () => {
    const f = genericCsv(hours, period);
    expect(f.content).toContain("Alex Kim,e1@x.com,x-1,06/02/2027,22:00,02:00,0,4.00,0.00,2.00,2.00,0.00");
    expect(f.content).toContain("Bo,e2@x.com,,02/02/2027,09:00,12:00,0,3.00,3.00,0.00,0.00,0.00");
  });
  it("neutralises spreadsheet formulas", () => {
    const evil = emp("e3", "=HYPERLINK(1)");
    const h = buildPeriodHours({ period, employees: [evil], timesheets: [ts("t9", "e3", at("2027-02-02", "09:00"), at("2027-02-02", "10:00"))], holidays: new Set() });
    expect(genericCsv(h, period).content).toContain("'=HYPERLINK(1)");
  });
});

describe("Xero payload", () => {
  it("one line per date and earnings rate, weekend rates mapped", () => {
    const body = xeroTimesheetPayload({ hours: alexH, xeroEmployeeId: "x-1", payrollCalendarId: "cal", period, ordinaryEarningsRateId: "ORD", earningsRateIds: { saturday: "SAT" } });
    expect(body).toEqual({
      payrollCalendarID: "cal",
      employeeID: "x-1",
      startDate: "2027-02-01",
      endDate: "2027-02-07",
      timesheetLines: [
        { date: "2027-02-04", earningsRateID: "ORD", numberOfUnits: 8 },
        { date: "2027-02-06", earningsRateID: "SAT", numberOfUnits: 2 },
        { date: "2027-02-07", earningsRateID: "ORD", numberOfUnits: 2 },
      ],
    });
  });
});

describe("splitName", () => {
  it("puts the last word in last name", () => {
    expect(splitName("Mary Jane Watson")).toEqual({ first: "Mary Jane", last: "Watson" });
    expect(splitName("Cher")).toEqual({ first: "", last: "Cher" });
  });
});
