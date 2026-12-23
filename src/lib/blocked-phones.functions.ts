import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fetchAllRows } from "@/lib/fetch-all";

/** Only the numbers (no reasons or names), so every signed-in staff member can hide Call buttons. */
export const getBlockedPhoneKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rows = await fetchAllRows<any>(() =>
      supabaseAdmin.from("blocked_customers").select("phone_normalized").not("phone_normalized", "is", null).order("id"),
    );
    // Last 10 digits match 01…, 8801… and +8801… alike.
    return [...new Set(rows.map((r) => String(r.phone_normalized).replace(/\D/g, "").slice(-10)).filter((k) => k.length === 10))];
  });
