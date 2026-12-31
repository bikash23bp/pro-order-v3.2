import { useQuery } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const LABEL: Record<string, [string, string]> = {
  in_review: ["In Review", "bg-sky-500/15 text-sky-600"],
  pending: ["Pending", "bg-amber-500/15 text-amber-600"],
  hold: ["On Hold", "bg-orange-500/15 text-orange-600"],
  delivered: ["Delivered", "bg-emerald-500/15 text-emerald-600"],
  partial_delivered: ["Partial Delivered", "bg-teal-500/15 text-teal-600"],
  delivered_approval_pending: ["Delivery Approval Pending", "bg-emerald-500/15 text-emerald-600"],
  partial_delivered_approval_pending: ["Partial Approval Pending", "bg-teal-500/15 text-teal-600"],
  cancelled: ["Cancelled", "bg-red-500/15 text-red-600"],
  cancelled_approval_pending: ["Cancel Approval Pending", "bg-red-500/15 text-red-600"],
  lost: ["Lost", "bg-red-500/15 text-red-600"],
  unknown: ["Unknown", "bg-muted text-muted-foreground"],
  unknown_approval_pending: ["Unknown (Approval Pending)", "bg-muted text-muted-foreground"],
};

// Cards ask one by one; the ids are collected and fetched in one request.
let waiting = new Map<string, ((s: string) => void)[]>();
async function flush() {
  const batch = waiting;
  waiting = new Map();
  const ids = [...batch.keys()];
  const found = new Map<string, string>();
  try {
    for (let i = 0; i < ids.length; i += 150) {
      const { data } = await (supabase as any).from("steadfast_tracking").select("order_id, status").in("order_id", ids.slice(i, i + 150));
      for (const r of data ?? []) if (r.status) found.set(r.order_id, r.status);
    }
  } finally {
    for (const [id, list] of batch) list.forEach((done) => done(found.get(id) ?? ""));
  }
}
const load = (id: string) =>
  new Promise<string>((resolve) => {
    if (!waiting.size) setTimeout(flush, 30);
    waiting.set(id, [...(waiting.get(id) ?? []), resolve]);
  });

export function SteadfastBadge({ orderId, consignmentId, courierStatus }: {
  orderId: string; consignmentId: string | null | undefined; courierStatus?: string | null;
}) {
  const q = useQuery({
    queryKey: ["steadfast-status", orderId],
    enabled: !!consignmentId,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    queryFn: () => load(orderId),
  });
  const status = q.data || courierStatus || "";
  if (!consignmentId || !status) return null;
  const [text, color] = LABEL[status] ?? [status.replace(/_/g, " "), "bg-muted text-muted-foreground"];
  return (
    <div className="px-2 pt-1">
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${color}`}>
        <Truck className="h-3 w-3" /> Steadfast: {text}
      </span>
    </div>
  );
}
