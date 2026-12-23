import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fetchAllRows } from "@/lib/fetch-all";
import { isWorked, pickExtras, type DedupeRow } from "@/lib/telesales-dedupe";
import { removeAssignments } from "@/lib/telesales-remove";

const CHUNK = 200;
const BATCH = 1000;

/** "all" staff, one staff id, or "unassigned" (rows that belong to nobody). */
const input = (v: unknown) =>
  z.object({ target: z.union([z.literal("all"), z.literal("unassigned"), z.literal("blocked"), z.string().uuid()]) }).parse(v);

const phoneKey = (phone: string | null | undefined) => {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 8 ? digits.slice(-11) : null;
};

async function findExtras(supabase: any, userId: string, target: string) {
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  if (!(roles ?? []).some((r: any) => r.role === "admin" || r.role === "business_owner")) {
    throw new Error("Only admins can remove duplicate assignments");
  }

  if (target === "blocked") {
    const blocked = await fetchAllRows<any>(() =>
      supabase.from("blocked_customers").select("phone_normalized").not("phone_normalized", "is", null).order("id"),
    );
    const keys = new Set(blocked.map((b) => String(b.phone_normalized).replace(/\D/g, "").slice(-10)));
    const people = await fetchAllRows<any>(() => supabase.from("imported_customers").select("id, name, phone").order("id"));
    const hit = new Map<string, { name: string | null; phone: string }>(
      people.filter((c) => keys.has(String(c.phone).replace(/\D/g, "").slice(-10))).map((c) => [c.id, c]),
    );
    const all = await fetchAllRows<any>(() =>
      supabase
        .from("telesales_assignments")
        .select("id, customer_id, assigned_to, status, last_action, last_contacted_at, note, order_id, created_at")
        .is("order_id", null)
        .order("id"),
    );
    const extras: (DedupeRow & { name: string | null; phone: string })[] = all
      .filter((a) => hit.has(a.customer_id))
      .map((a) => {
        const c = hit.get(a.customer_id)!;
        return { ...a, staff: a.assigned_to ?? "", key: a.customer_id, name: c.name, phone: c.phone };
      });
    return { total: extras.length, extras };
  }

  if (target === "unassigned") {
    const orphans = await fetchAllRows<any>(() =>
      supabase
        .from("telesales_assignments")
        .select("id, customer_id, status, last_action, last_contacted_at, note, order_id, created_at")
        .is("assigned_to", null)
        .is("order_id", null)
        .order("id"),
    );
    const extras: (DedupeRow & { name: string | null; phone: string })[] = orphans.map((a) => ({
      ...a, staff: "", key: a.customer_id, name: null, phone: "",
    }));
    return { total: extras.length, extras };
  }

  const assignments = await fetchAllRows<any>(() =>
    supabase
      .from("telesales_assignments")
      .select("id, customer_id, assigned_to, status, last_action, last_contacted_at, note, order_id, created_at")
      .not("assigned_to", "is", null)
      .order("id"),
  );
  if (!assignments.length) return { total: 0, extras: [] };

  const all = await fetchAllRows<any>(() => supabase.from("imported_customers").select("id, name, phone").order("id"));
  const customers = new Map<string, { name: string | null; phone: string }>(all.map((c) => [c.id, c]));

  const rows: (DedupeRow & { name: string | null; phone: string })[] = assignments.map((a) => {
    const c = customers.get(a.customer_id);
    return {
      ...a,
      staff: a.assigned_to,
      key: phoneKey(c?.phone) ?? a.customer_id,
      name: c?.name ?? null,
      phone: c?.phone ?? "",
    };
  });

  const oldest = rows.reduce((m, r) => (r.created_at < m ? r.created_at : m), rows[0].created_at);
  const orders = await fetchAllRows<any>(() =>
    supabase
      .from("orders")
      .select("phone_normalized, created_at")
      .in("status", ["processing", "ready_to_ship", "shipped", "completed"])
      .gte("created_at", oldest)
      .order("id"),
  );
  const lastOrderAt = new Map<string, number>();
  for (const o of orders) {
    const k = phoneKey(o.phone_normalized);
    if (k) lastOrderAt.set(k, Math.max(lastOrderAt.get(k) ?? 0, Date.parse(o.created_at)));
  }

  const total = target === "all" ? rows.length : rows.filter((r) => r.staff === target).length;
  return { total, extras: pickExtras(rows, lastOrderAt, target === "all" ? undefined : target) };
}

export const previewDuplicates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input)
  .handler(async ({ data, context }) => {
    const { total, extras } = await findExtras(context.supabase, context.userId, data.target);
    const list = new Map<string, { name: string | null; phone: string; extra: number }>();
    const perStaff = new Map<string, number>();
    for (const r of extras) {
      const item = list.get(r.key) ?? { name: r.name, phone: r.phone, extra: 0 };
      item.extra++;
      list.set(r.key, item);
      if (r.staff) perStaff.set(r.staff, (perStaff.get(r.staff) ?? 0) + 1);
    }
    const shown = data.target === "unassigned" ? [] : [...list];
    return {
      total,
      extra: extras.length,
      worked: extras.filter(isWorked).length,
      customers: list.size,
      staff: [...perStaff].map(([id, extra]) => ({ id, extra })),
      sample: shown.map(([key, v]) => ({ key, ...v })).sort((a, b) => b.extra - a.extra).slice(0, 100),
    };
  });

export const removeDuplicates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { extras } = await findExtras(supabase, userId, data.target);
    // The browser calls again until nothing is left, keeping each request small.
    const batch = extras.slice(0, BATCH);
    const byStaff = new Map<string, string[]>();
    for (const r of batch) byStaff.set(r.staff, [...(byStaff.get(r.staff) ?? []), r.id]);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let count = 0;
    for (const [staff, ids] of byStaff) {
      let deleted = 0;
      for (let i = 0; i < ids.length; i += CHUNK) {
        deleted += await removeAssignments(
          supabaseAdmin,
          ids.slice(i, i + CHUNK),
          // blocked customers are removed no matter who holds them
          data.target === "blocked" ? undefined : staff || null,
        );
      }
      count += deleted;
      if (deleted) {
        // Shows up in "Clear Assignments -> View audit log".
        const { error } = await supabaseAdmin
          .from("telesales_clear_audit" as never)
          .insert({ cleared_by: userId, target_staff: staff || null, deleted_count: deleted } as never);
        if (error) console.error("duplicate audit failed", error.message);
      }
    }
    return { count, remaining: extras.length - batch.length };
  });
