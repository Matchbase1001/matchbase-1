import { describe, expect, it } from "vitest";
import type { Employee } from "@/lib/domain/workforce";
import { expiringCredentials, expiryText, reminderBucket } from "@/lib/workforce/credential-expiry";

const e = (id: string, quals: { name: string; expiresAt?: string }[], status = "active") =>
  ({ id, fullName: id, status, qualifications: quals.map((q) => ({ ...q, source: "self" })) }) as unknown as Employee;

describe("expiringCredentials", () => {
  it("lists expired and soon-expiring ones, soonest first", () => {
    const list = expiringCredentials(
      [e("a", [{ name: "RSA", expiresAt: "2027-01-10" }, { name: "First aid", expiresAt: "2028-01-01" }]), e("b", [{ name: "WWCC", expiresAt: "2026-12-20" }]), e("c", [{ name: "RSA", expiresAt: "2026-12-01" }], "ended")],
      "2026-12-25",
    );
    expect(list.map((c) => [c.employeeId, c.credential, c.daysLeft])).toEqual([
      ["b", "WWCC", -5],
      ["a", "RSA", 16],
    ]);
    expect(expiryText(list[0]!)).toBe("expired 5 days ago");
    expect(expiryText(list[1]!)).toBe("expires in 16 days");
  });

  it("reminds at 30, 7 and 0 days", () => {
    expect([31, 30, 8, 7, 1, 0, -3].map(reminderBucket)).toEqual([null, 30, 30, 7, 7, 0, 0]);
  });
});
