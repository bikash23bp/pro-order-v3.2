/** Pure rules for picking which assigned rows are extra copies, across ALL staff. */
export type DedupeRow = {
  id: string;
  key: string; // normalized phone, or customer id when there is no phone
  staff: string;
  order_id: string | null;
  status: string;
  last_action: string | null;
  last_contacted_at: string | null;
  note: string | null;
  created_at: string;
};

export const isWorked = (r: DedupeRow) =>
  r.status !== "pending" || !!r.last_action || !!r.last_contacted_at || !!r.note;

const hasOrder = (r: DedupeRow) => !!r.order_id || r.status === "complete";

/**
 * One copy per customer stays. Never removed:
 *  - rows with an order or status "complete"
 *  - one row of every staff whose customer ordered after it was assigned to them
 * @param lastOrderAt newest order time (ms) per phone key
 * @param target only remove this staff member's rows. A customer also held by
 *   someone else is then removed from the target completely.
 */
export function pickExtras<T extends DedupeRow>(rows: T[], lastOrderAt: Map<string, number>, target?: string): T[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const g = groups.get(r.key);
    if (g) g.push(r);
    else groups.set(r.key, [r]);
  }
  const rank = (r: DedupeRow) => (hasOrder(r) ? 0 : isWorked(r) ? 1 : 2);
  const extras: T[] = [];
  for (const [key, g] of groups) {
    if (g.length < 2) continue;
    g.sort((a, b) => rank(a) - rank(b) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    const keep = new Set<string>(g.filter(hasOrder).map((r) => r.id));
    const covered = new Set(g.filter(hasOrder).map((r) => r.staff));
    const ordered = lastOrderAt.get(key) ?? 0;
    for (const r of g) {
      if (!covered.has(r.staff) && ordered >= Date.parse(r.created_at)) {
        keep.add(r.id);
        covered.add(r.staff);
      }
    }
    const heldByOthers = !!target && g.some((r) => r.staff !== target);
    if (!keep.size && !heldByOthers) keep.add(g[0].id);
    extras.push(...g.filter((r) => !keep.has(r.id) && (!target || r.staff === target)));
  }
  return extras;
}
