import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { TagBadges } from "@/components/customers/CustomerTagPicker";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all";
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

export function WholesaleBadge({ show }: { show: boolean | null | undefined }) {
  if (!show) return null;
  return <Badge variant="outline" className="bg-amber-500/15 text-amber-600 border-amber-500/40">হোলসেল</Badge>;
}

/** Wholesale + customer tags on an order card. */
export function OrderCustomerBadges({ phone, wholesale }: { phone: string | null | undefined; wholesale: boolean }) {
  const map = useTagMap();
  const tags = map?.[tagKey(phone)] ?? [];
  if (!wholesale && !tags.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 px-2 pt-1">
      <WholesaleBadge show={wholesale} />
      {tags.length > 0 && <TagBadges tags={tags} size="xs" />}
    </div>
  );
}
