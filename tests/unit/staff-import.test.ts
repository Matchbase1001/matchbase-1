import { describe, expect, it } from "vitest";
import { parseAuDate, parseDelimited, parseStaffImport, STAFF_IMPORT_TEMPLATE } from "@/lib/workforce/staff-import";

describe("parseDelimited", () => {
  it("handles quotes, commas, escaped quotes and CRLF", () => {
    expect(parseDelimited('a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
  });
  it("detects tab-separated files", () => {
    expect(parseDelimited("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("parseAuDate", () => {
  it("reads day-first Australian dates and ISO dates", () => {
    expect(parseAuDate("04/02/2027")).toBe("2027-02-04");
    expect(parseAuDate("4-2-27")).toBe("2027-02-04");
    expect(parseAuDate("2027-02-04")).toBe("2027-02-04");
  });
  it("rejects impossible dates", () => {
    expect(parseAuDate("31/02/2027")).toBeNull();
    expect(parseAuDate("soon")).toBeNull();
  });
});

describe("parseStaffImport", () => {
  it("reads the template", () => {
    const r = parseStaffImport(STAFF_IMPORT_TEMPLATE);
    expect(r.problems).toEqual([]);
    expect(r.rows).toEqual([
      {
        line: 2,
        fullName: "Jamie Lee",
        email: "jamie.lee@example.com",
        roleTitle: "Retail assistant",
        employmentType: "casual",
        startDate: "2027-02-04",
        locationLabel: "Royal Exhibition Building",
        payrollIds: {},
        minWeeklyHours: 12,
        maxWeeklyHours: 30,
      },
    ]);
  });

  it("reads minimum and maximum weekly hours, and rejects a maximum below the minimum", () => {
    const ok = parseStaffImport("Name,Email,Type,Minimum hours,Max hours\nSam Park,sam@example.com,Full time,38,\n");
    expect(ok.problems).toEqual([]);
    expect(ok.rows[0]).toMatchObject({ minWeeklyHours: 38, maxWeeklyHours: undefined });
    const bad = parseStaffImport("Name,Email,Type,Min hours,Max hours\nSam Park,sam@example.com,Casual,20,10\n");
    expect(bad.problems[0]?.message).toMatch(/can't be less/);
    const junk = parseStaffImport("Name,Email,Type,Min hours\nSam Park,sam@example.com,Casual,lots\n");
    expect(junk.problems[0]?.message).toMatch(/must be a number/);
  });

  it("matches loose headers and payroll IDs", () => {
    const csv = "full_name,E-mail,Job Title,Basis,Xero Employee ID,Employee Card ID\nAlex Kim,ALEX@EXAMPLE.COM,Cashier,PT,1234-abcd,EMP001";
    const r = parseStaffImport(csv);
    expect(r.rows[0]).toMatchObject({
      fullName: "Alex Kim",
      email: "alex@example.com",
      roleTitle: "Cashier",
      employmentType: "part_time",
      payrollIds: { xero: "1234-abcd", myob: "EMP001" },
    });
  });

  it("reports bad rows by line and keeps the good ones", () => {
    const csv = [
      "First name,Last name,Email,Employment type,Start date",
      "A,One,a@example.com,casual,01/02/2027",
      "B,Two,not-an-email,casual,",
      "C,Three,a@example.com,casual,",
      "D,Four,d@example.com,zero hours,",
      "E,Five,e@example.com,casual,30/02/2027",
    ].join("\n");
    const r = parseStaffImport(csv);
    expect(r.rows.map((x) => x.email)).toEqual(["a@example.com"]);
    expect(r.problems.map((p) => p.line)).toEqual([3, 4, 5, 6]);
  });

  it("needs an email column", () => {
    expect(parseStaffImport("Name\nA").problems[0]?.message).toMatch(/Email/);
  });
});
