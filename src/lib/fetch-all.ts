/**
 * Supabase (PostgREST) caps how many rows one request returns (1000 by default).
 * This walks through a query with .range() until nothing is left.
 * The query MUST have a stable .order(), otherwise rows can repeat or be skipped.
 */
export async function fetchAllRows<T = any>(
  build: () => { range: (from: number, to: number) => PromiseLike<{ data: any; error: any }> },
): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await build().range(out.length, out.length + 999);
    if (error) throw new Error(error.message);
    const chunk = (data ?? []) as T[];
    if (!chunk.length) return out;
    out.push(...chunk);
  }
}

/** Run a bulk action in slices so server-side array limits and timeouts are not hit. */
export async function inBatches<T, R>(items: T[], size: number, run: (slice: T[]) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    try {
      results.push(await run(items.slice(i, i + size)));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed";
      throw new Error(i > 0 ? `${msg} (প্রথম ${i} জনের কাজ হয়ে গেছে, বাকি ${items.length - i} জনের হয়নি)` : msg);
    }
  }
  return results;
}

export const sumBy = <R>(list: R[], pick: (r: R) => number) => list.reduce((n, r) => n + pick(r), 0);
