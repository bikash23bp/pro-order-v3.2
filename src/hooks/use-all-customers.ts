import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useServerFn } from "@tanstack/react-start";
import { listCustomers, type CustomerStat } from "@/lib/customers.functions";
import { supabase } from "@/integrations/supabase/client";

/**
 * One shared, fully loaded customer list for every customer tab.
 * Loads 1000 at a time, shows rows as they arrive, and keeps them cached
 * so switching tabs is instant.
 */
type State = { rows: CustomerStat[]; total: number; loading: boolean; complete: boolean; error: string | null };
type Fetcher = (args: any) => Promise<{ rows: CustomerStat[]; total: number }>;

const EMPTY: State = { rows: [], total: 0, loading: false, complete: false, error: null };
const BATCH = 1000;
const REFRESH_GAP_MS = 30_000;

let state = EMPTY;
let running = false;
let again = false;
let generation = 0;
let lastStart = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let fetcher: Fetcher | null = null;
let userId: string | undefined;
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

async function load() {
  if (!fetcher) return;
  if (running) { again = true; return; }
  running = true;
  lastStart = Date.now();
  const gen = generation;
  // First load shows partial results; later refreshes swap in only when complete.
  const progressive = !state.complete;
  set({ loading: true, error: null });
  try {
    const byPhone = new Map<string, CustomerStat>();
    let total = 0;
    for (let page = 1; ; page++) {
      const res = await fetcher({ data: { page, limit: BATCH } });
      if (gen !== generation) return;
      for (const r of res.rows) byPhone.set(r.phone, r);
      total = res.total;
      if (progressive) set({ rows: Array.from(byPhone.values()), total });
      if (res.rows.length < BATCH || page * BATCH >= total) break;
    }
    set({ rows: Array.from(byPhone.values()), total: byPhone.size, complete: true });
  } catch (e) {
    if (gen === generation) set({ error: e instanceof Error ? e.message : "Failed to load" });
  } finally {
    if (gen === generation) {
      running = false;
      set({ loading: false });
      if (again) { again = false; void load(); }
    }
  }
}

/** Realtime pings can be very frequent, so reload at most once per REFRESH_GAP_MS. */
function scheduleRefresh() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; void load(); }, Math.max(0, lastStart + REFRESH_GAP_MS - Date.now()));
}

function clear() {
  generation++;
  running = false;
  again = false;
  if (timer) { clearTimeout(timer); timer = null; }
  set(EMPTY);
}

if (typeof window !== "undefined") {
  window.addEventListener("customers:refresh", scheduleRefresh);
  // Never keep one user's customer list around for the next user.
  supabase.auth.onAuthStateChange((_event, session) => {
    const next = session?.user?.id;
    if (userId && next !== userId) clear();
    userId = next;
  });
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useAllCustomers() {
  const fn = useServerFn(listCustomers);
  const snapshot = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  useEffect(() => {
    fetcher = fn as unknown as Fetcher;
    // Cached data is shown at once; refresh it in the background if it is old.
    if (!state.complete) { if (!running) void load(); }
    else if (Date.now() - lastStart > REFRESH_GAP_MS) void load();
  }, [fn]);
  const reload = useCallback(() => { void load(); }, []);
  return { ...snapshot, reload };
}
