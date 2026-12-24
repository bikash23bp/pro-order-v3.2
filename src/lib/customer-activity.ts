import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export type ActivitySummary = { phone_key: string; total: number; action: string; staff_name: string | null; created_at: string; calls?: number; whatsapps?: number };
export type ActivityLog = { id: string; action: string; note: string | null; staff_name: string | null; created_at: string };

// Table and functions are newer than the generated Supabase types.
const db = supabase as any;

export const activityKey = (phone: string) => (phone || "").replace(/\D/g, "").slice(-11);

export const ACTIVITY_LABEL: Record<string, string> = {
  phone_off: "Phone Off", not_received: "Not Received", will_take_later: "Will Take Later",
  fraud: "Fraud", call_back_later: "Call Back Later", call: "কল বাটন", whatsapp: "WhatsApp",
  order: "অর্ডার নেওয়া", note: "নোট", reassign: "Reassign",
  status_pending: "Pending", status_complete: "Complete", status_hold: "Hold",
};

export function useActivitySummaries(phones: string[]) {
  const keys = [...new Set(phones.map(activityKey).filter((k) => k.length >= 8))].sort();
  const q = useQuery({
    // Plain object, not a Map: the app saves query data to localStorage as JSON.
    queryKey: ["customer-activity", "summary-v2", keys],
    enabled: keys.length > 0,
    refetchInterval: 60_000, // so staff see what others just did
    queryFn: async () => {
      const { data, error } = await db.rpc("customer_activity_summary", { _keys: keys });
      if (error) throw new Error(error.message);
      return Object.fromEntries((data as ActivitySummary[]).map((r) => [r.phone_key, r])) as Record<string, ActivitySummary>;
    },
  });
  return q.data;
}

export async function fetchActivity(phone: string): Promise<ActivityLog[]> {
  const { data, error } = await db
    .from("customer_activity_logs")
    .select("id, action, note, staff_name, created_at")
    .eq("phone_key", activityKey(phone))
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return data;
}

export function useLogContact() {
  const qc = useQueryClient();
  return useCallback(async (phone: string, action: "call" | "whatsapp") => {
    const { error } = await db.rpc("log_customer_contact", { _phone: phone, _action: action });
    if (error) toast.error(`লগ সেভ হয়নি: ${error.message}`);
    qc.invalidateQueries({ queryKey: ["customer-activity"] });
  }, [qc]);
}
