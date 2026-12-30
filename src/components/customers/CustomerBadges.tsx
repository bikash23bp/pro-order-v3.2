import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { TagBadges } from "@/components/customers/CustomerTagPicker";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all";
import { SmsHistoryButton } from "@/components/sms-tools";
import { TeleTakeButton } from "@/components/tele-lookup";
import { customerTier } from "@/lib/customer-tier";
import type { CustomerTag } from "@/lib/tags.functions";

/** Last 10 digits: 01712…, 1712… and +8801712… are the same customer. */
export const tagKey = (phone: string | null | undefined) => (phone ?? "").replace(/\D/g, "").slice(-10);

/** Every customer tag, loaded once and shared. Plain object: the query cache is saved as JSON. */
function useTagMap() {
  return useQuery({
    queryKey: ["customer-tag-map"],
    staleTime: 60_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const rows = await fetchAllRows<{ phone: string; tag: CustomerTag }>(() =>
        (supabase as any).from("customer_tags").select("phone, tag").order("phone").order("tag"));
      const map: Record<string, CustomerTag[]> = {};
      for (const r of rows) {
        const k = tagKey(r.phone);
        if (k.length < 8) continue;
        const list = (map[k] ??= []);
        if (!list.includes(r.tag)) list.push(r.tag);
      }
      return map;
    },
  }).data;
}

/** Adds tags saved under another spelling of the same number. */
export function useRowsWithAllTags<T extends { phone: string; tags?: any }>(rows: T[]): T[] {
  const map = useTagMap();
  return useMemo(() => {
    if (!map) return rows;
    return rows.map((r) => {
      const extra = map[tagKey(r.phone)];
      if (!extra) return r;
      return { ...r, tags: Array.from(new Set([...(r.tags ?? []), ...extra])) };
    });
  }, [rows, map]);
}

/** The automatic badge (by order count) as a tag value, so it can be filtered. */
export function tierTag(orders: number): string | null {
  const tier = customerTier(orders);
  return tier === null ? null : tier === "New" ? "new_customer" : tier.toLowerCase();
}

/**
 * The tags of the filter list that apply to a customer: hand-given ones plus the
 * automatic ones (tier by order count, and Retail / Wholesale).
 */
export function effectiveTags(manual: string[] | null | undefined, orders: number, wholesale: boolean): CustomerTag[] {
  const set = new Set<string>(manual ?? []);
  const tier = tierTag(orders);
  if (tier && tier !== "repeat") set.add(tier);
  if (wholesale) set.add("wholesale");
  else if (orders > 0) set.add("retail");
  return [...set] as CustomerTag[];
}

type Row = { tags?: string[] | null; total_orders: number; cancelled_orders: number; is_wholesale?: boolean };

export const rowTags = (r: Row) => effectiveTags(r.tags, r.total_orders - r.cancelled_orders, !!r.is_wholesale);

/** A tag filter finds exactly the customers who show that badge. */
export function matchesTag(r: Row, tag: string) {
  return tag === "repeat"
    ? tierTag(r.total_orders - r.cancelled_orders) === "repeat"
    : (rowTags(r) as string[]).includes(tag);
}

/** Badges of the filter tags; "Repeat" has no tag of its own. */
export function CustomerTagRow({ tags, orders }: { tags: CustomerTag[]; orders: number }) {
  return (
    <>
      {tierTag(orders) === "repeat" && <Badge variant="outline">Repeat</Badge>}
      {tags.length > 0 && <TagBadges tags={tags} size="xs" />}
    </>
  );
}

type Stat = { orders: number; wholesale: boolean };

// Cards ask one by one; their numbers are collected and fetched in one request.
let waiting = new Map<string, ((s: Stat) => void)[]>();
let rejecters: ((e: Error) => void)[] = [];

async function flush() {
  const batch = waiting;
  const failed = rejecters;
  waiting = new Map();
  rejecters = [];
  try {
    const phones = [...batch.keys()].flatMap((k) => [`0${k}`, k]);
    const rows: any[] = [];
    for (let i = 0; i < phones.length; i += 150) {
      const part = phones.slice(i, i + 150);
      rows.push(...(await fetchAllRows<any>(() =>
        (supabase as any).from("orders").select("phone_normalized, status, customer_type")
          .in("phone_normalized", part).order("id"))));
    }
    const stats = new Map<string, Stat>();
    for (const r of rows) {
      const k = tagKey(r.phone_normalized);
      const s = stats.get(k) ?? { orders: 0, wholesale: false };
      if (r.status !== "cancelled" && r.status !== "returned") s.orders++;
      if (r.customer_type === "wholesale") s.wholesale = true;
      stats.set(k, s);
    }
    for (const [k, list] of batch) list.forEach((done) => done(stats.get(k) ?? { orders: 0, wholesale: false }));
  } catch (e) {
    failed.forEach((reject) => reject(e as Error));
  }
}

function loadStat(key: string) {
  return new Promise<Stat>((resolve, reject) => {
    if (!waiting.size) setTimeout(flush, 30);
    waiting.set(key, [...(waiting.get(key) ?? []), resolve]);
    rejecters.push(reject);
  });
}

/** Wholesale, automatic badge and customer tags on an order card. */
export function OrderCustomerBadges({ phone, wholesale }: { phone: string | null | undefined; wholesale: boolean }) {
  const map = useTagMap();
  const key = tagKey(phone);
  const stat = useQuery({
    queryKey: ["customer-card-stat", key],
    enabled: key.length >= 8,
    staleTime: 60_000,
    queryFn: () => loadStat(key),
  }).data;
  const tags = effectiveTags(map?.[key], stat?.orders ?? 0, wholesale || !!stat?.wholesale);
  return (
    <div className="flex flex-wrap items-center gap-1 px-2 py-1">
      <CustomerTagRow tags={tags} orders={stat?.orders ?? 0} />
      <SmsHistoryButton phone={phone} />
      <TeleTakeButton phone={phone} />
    </div>
  );
}
