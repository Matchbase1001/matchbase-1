/**
 * Reading past the Data API's row cap.
 *
 * Supabase's Data API returns at most `max_rows` (1,000 on this project) rows
 * per request and says nothing when it stops early. A list that can grow past
 * that (applicants, shifts, timesheets, clock events) must be read page by
 * page, in a fixed order, or it silently loses everything after row 1,000.
 */

/** Rows per request. Matches the project's Data API `max_rows`. */
export const PAGE_ROWS = 1000;
/** Upper bound on pages, so a runaway query fails loudly instead of looping. */
const MAX_PAGES = 500;

interface PageResult {
  data: unknown;
  error: { message: string; code?: string; details?: string; hint?: string } | null;
}

/** The parts of a PostgREST select builder this helper needs. */
export interface PageableQuery {
  order(column: string, options?: { ascending?: boolean }): PageableQuery;
  range(from: number, to: number): PromiseLike<PageResult>;
}

/**
 * Runs `query` once per page of {@link PAGE_ROWS} rows until a short page comes
 * back. Adds `orderBy` (default `id`) as the last sort key so pages never
 * overlap or skip a row. Returns the same `{ data, error }` shape as awaiting
 * the query directly.
 */
export async function allPages<Row = Record<string, unknown>>(query: unknown, orderBy: string = "id"): Promise<{ data: Row[]; error: PageResult["error"] }> {
  const q = (query as PageableQuery).order(orderBy, { ascending: true });
  const rows: Row[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE_ROWS;
    const { data, error } = await q.range(from, from + PAGE_ROWS - 1);
    if (error) return { data: rows, error };
    const batch = (Array.isArray(data) ? data : []) as Row[];
    rows.push(...batch);
    if (batch.length < PAGE_ROWS) return { data: rows, error: null };
  }
  return { data: rows, error: { message: `Stopped after ${MAX_PAGES * PAGE_ROWS} rows.` } };
}

/** Like `Promise.all(items.map(fn))`, but with at most `limit` calls in flight. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}
