import { describe, expect, it } from "vitest";
import { allPages, mapLimit, PAGE_ROWS } from "@/server/db/paging";

/** A stand-in for a PostgREST select that, like Supabase, returns at most PAGE_ROWS rows per request. */
function fakeQuery(total: number) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: `r${String(i).padStart(6, "0")}` }));
  const calls: Array<[number, number]> = [];
  const orders: string[] = [];
  const q = {
    order(column: string) {
      orders.push(column);
      return q;
    },
    range(from: number, to: number) {
      calls.push([from, to]);
      const limit = Math.min(to - from + 1, PAGE_ROWS);
      return Promise.resolve({ data: rows.slice(from, from + limit), error: null });
    },
  };
  return { q, calls, orders };
}

describe("allPages", () => {
  it("reads past the 1,000-row cap", async () => {
    const { q, calls, orders } = fakeQuery(10_000);
    const { data, error } = await allPages(q);
    expect(error).toBeNull();
    expect(data).toHaveLength(10_000);
    expect(new Set(data.map((r) => (r as { id: string }).id)).size).toBe(10_000);
    expect(calls).toHaveLength(11);
    expect(orders).toEqual(["id"]);
  });

  it("stops after one request for a small list", async () => {
    const { q, calls } = fakeQuery(12);
    const { data } = await allPages(q);
    expect(data).toHaveLength(12);
    expect(calls).toHaveLength(1);
  });

  it("handles exactly one full page", async () => {
    const { q, calls } = fakeQuery(PAGE_ROWS);
    const { data } = await allPages(q);
    expect(data).toHaveLength(PAGE_ROWS);
    expect(calls).toHaveLength(2);
  });

  it("returns the error and the rows read so far", async () => {
    let n = 0;
    const q = {
      order: () => q,
      range: () => Promise.resolve(n++ === 0 ? { data: Array.from({ length: PAGE_ROWS }, (_, i) => ({ id: i })), error: null } : { data: null, error: { message: "boom" } }),
    };
    const { data, error } = await allPages(q);
    expect(error?.message).toBe("boom");
    expect(data).toHaveLength(PAGE_ROWS);
  });
});

describe("mapLimit", () => {
  it("keeps order and never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit(
      Array.from({ length: 40 }, (_, i) => i),
      6,
      async (i) => {
        running++;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, 2));
        running--;
        return i * 2;
      },
    );
    expect(out).toEqual(Array.from({ length: 40 }, (_, i) => i * 2));
    expect(peak).toBeLessThanOrEqual(6);
    expect(peak).toBeGreaterThan(1);
  });
});
