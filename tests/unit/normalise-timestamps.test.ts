import { describe, expect, it } from "vitest";
import { normaliseTimestamps } from "@/server/supabase/normalise-timestamps";

describe("database timestamps", () => {
  it("rewrites UTC timestamps to the app's ISO form and leaves everything else", () => {
    const raw = JSON.stringify([{ a: "2026-12-27T23:00:00+00:00", b: "2026-12-27T23:00:00.123456+00:00", c: "2026-12-27T23:00:00.5+00:00", d: "2026-12-27", e: "2026-12-27T10:00:00+11:00", f: "note +00:00" }]);
    expect(JSON.parse(normaliseTimestamps(raw))).toEqual([{ a: "2026-12-27T23:00:00.000Z", b: "2026-12-27T23:00:00.123Z", c: "2026-12-27T23:00:00.500Z", d: "2026-12-27", e: "2026-12-27T10:00:00+11:00", f: "note +00:00" }]);
    expect(new Date("2026-12-27T23:00:00.000Z").toISOString()).toBe("2026-12-27T23:00:00.000Z");
  });
});
