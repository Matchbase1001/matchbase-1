import { describe, expect, it } from "vitest";
import { KIOSK_STEP_MS, checkKioskCode, clockMethodFor, extractKioskCode, signKioskCode } from "@/lib/workforce/clock-kiosk";
import { flagsForTimesheet } from "@/lib/workforce/time-exceptions";
import type { AttendanceEvent, Timesheet } from "@/lib/domain/workforce";

const KEY = "test-secret-0123456789abcdef0123456789";
const T = Date.UTC(2026, 11, 28, 1, 0, 0);

describe("clock-in tablet codes", () => {
  it("accepts a fresh code and the link form", () => {
    const { code } = signKioskCode(KEY, "org_1", "kiosk_a", T);
    expect(checkKioskCode(KEY, code, T)).toEqual({ ok: true, orgId: "org_1", deviceId: "kiosk_a" });
    const link = `https://www.matchbase.com.au/clock/k?c=${encodeURIComponent(code)}`;
    expect(extractKioskCode(link)).toBe(code);
    expect(checkKioskCode(KEY, link, T + 20_000).ok).toBe(true);
  });

  it("refuses an old code, so a photo of it stops working", () => {
    const { code } = signKioskCode(KEY, "org_1", "kiosk_a", T);
    expect(checkKioskCode(KEY, code, T + 2 * KIOSK_STEP_MS).ok).toBe(true);
    expect(checkKioskCode(KEY, code, T + 4 * KIOSK_STEP_MS)).toEqual({ ok: false, reason: "expired" });
  });

  it("refuses a code that was changed or signed with another key", () => {
    const { code } = signKioskCode(KEY, "org_1", "kiosk_a", T);
    expect(checkKioskCode(KEY, code.replace("org_1", "org_2"), T)).toEqual({ ok: false, reason: "bad_signature" });
    expect(checkKioskCode("other-key-0123456789abcdef0123456789", code, T)).toEqual({ ok: false, reason: "bad_signature" });
    expect(checkKioskCode(KEY, "hello", T)).toEqual({ ok: false, reason: "malformed" });
  });

  it("uses the strictest method of the person's workplaces", () => {
    const s = { devices: [], methods: { wp_a: "scan_or_location" as const, wp_b: "scan" as const } };
    expect(clockMethodFor(s, ["wp_a"])).toBe("scan_or_location");
    expect(clockMethodFor(s, ["wp_a", "wp_b"])).toBe("scan");
    expect(clockMethodFor(s, ["wp_c"])).toBe("location");
    expect(clockMethodFor(undefined, ["wp_a"])).toBe("location");
  });
});

describe("timesheet flag for a scan when the phone was elsewhere", () => {
  const ts = { id: "ts_1", employeeId: "emp_1", startsAt: "2026-12-28T00:00:00.000Z", endsAt: "2026-12-28T04:00:00.000Z", source: "clock", breaks: [] } as unknown as Timesheet;
  const punch = (kind: "clock_in" | "clock_out", at: string, locationStatus: string) =>
    ({ id: `att_${kind}`, employeeId: "emp_1", kind, deviceAt: at, metadata: { geo: { status: "kiosk", locationStatus } } }) as unknown as AttendanceEvent;

  it("flags it", () => {
    const flags = flagsForTimesheet({ timesheet: ts, events: [punch("clock_in", ts.startsAt, "outside"), punch("clock_out", ts.endsAt, "inside")], locationRequired: true });
    expect(flags).toContain("location_mismatch");
    expect(flags).not.toContain("no_location");
  });

  it("doesn't flag a clean scan, even without GPS", () => {
    const flags = flagsForTimesheet({ timesheet: ts, events: [punch("clock_in", ts.startsAt, "no_location"), punch("clock_out", ts.endsAt, "inside")], locationRequired: true });
    expect(flags).not.toContain("location_mismatch");
    expect(flags).not.toContain("no_location");
  });
});
