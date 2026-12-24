import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fetchAllRows } from "@/lib/fetch-all";
import type { TeleDrilldownItem, TeleStaffReportRow } from "@/lib/telesales.functions";
import { creditedStaff, isTelesalesSource, metricOf, phoneKey } from "@/lib/telesales-report";

export type ReportRow = TeleStaffReportRow & { call: number; whatsapp: number; all: number; call_leads: number; whatsapp_leads: number };
export type ActionEvent = {
  id: string; staff_id: string | null; staff_name: string; name: string | null; phone: string;
  address: string | null; action: string; note: string | null; created_at: string;
};

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const range = { from: day, to: day };

async function load(supabase: any, userId: string, from: string, to: string) {
  const { data: role } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  let viewAll = (role ?? []).some((r: any) => r.role === "admin" || r.role === "business_owner");
  if (!viewAll) {
    const { data: perms } = await supabase
      .from("user_permissions").select("can_view_telesales_reports").eq("user_id", userId).maybeSingle();
    viewAll = !!perms?.can_view_telesales_reports;
  }
  const start = `${from}T00:00:00+06:00`; // Bangladesh day
  const end = `${to}T23:59:59.999+06:00`;

  const [assignments, customers, sources, profiles] = await Promise.all([
    fetchAllRows<any>(() =>
      supabase.from("telesales_assignments")
        .select("id, customer_id, assigned_to, status, last_action, order_id, created_at")
        .not("assigned_to", "is", null).order("id")),
    fetchAllRows<any>(() => supabase.from("imported_customers").select("id, name, phone, address").order("id")),
    fetchAllRows<any>(() => supabase.from("order_sources").select("id, name").order("id")),
    fetchAllRows<any>(() => supabase.from("profiles").select("id, full_name, email").order("id")),
  ]);
  const customerById = new Map<string, any>(customers.map((c) => [c.id, c]));
  const customerByPhone = new Map<string, any>(customers.map((c) => [phoneKey(c.phone), c]));
  const names = new Map<string, string>(profiles.map((p) => [p.id, p.full_name || p.email || "User"]));

  // Permanent history (kept even after a lead is removed). Older setups fall back to call logs.
  let logs: { id: string; staff_id: string | null; phone_key: string; action: string; note: string | null; created_at: string }[];
  try {
    logs = await fetchAllRows<any>(() =>
      supabase.from("customer_activity_logs").select("id, staff_id, phone_key, action, note, created_at")
        .gte("created_at", start).lte("created_at", end).order("created_at", { ascending: false }).order("id"));
  } catch {
    const byId = new Map<string, any>(assignments.map((a) => [a.id, a]));
    const raw = await fetchAllRows<any>(() =>
      supabase.from("telesales_call_logs").select("id, assignment_id, action, status_to, note, created_by, created_at")
        .gte("created_at", start).lte("created_at", end).order("created_at", { ascending: false }).order("id"));
    logs = raw.map((l) => ({
      id: l.id, staff_id: l.created_by,
      phone_key: phoneKey(customerById.get(byId.get(l.assignment_id)?.customer_id)?.phone),
      action: l.action ?? (l.status_to ? `status_${l.status_to}` : "note"), note: l.note, created_at: l.created_at,
    }));
  }

  // Only data that is assigned to the staff right now counts in this report.
  const leads = new Set<string>();
  for (const a of assignments) {
    const k = phoneKey(customerById.get(a.customer_id)?.phone);
    if (k) leads.add(`${a.assigned_to}|${k}`);
    if (a.order_id) leads.add(`${a.assigned_to}|order:${a.order_id}`);
  }

  const sourceIds = new Set<string>(sources.filter((s) => isTelesalesSource(s.name)).map((s) => s.id));
  const orderRows = await fetchAllRows<any>(() =>
    supabase.from("orders")
      .select("id, invoice_number, customer_name, customer_phone, phone_normalized, status, source, order_source_id, created_by, created_at, total_amount")
      .gte("created_at", start).lte("created_at", end).order("created_at", { ascending: false }).order("id"));
  const orders = orderRows
    .map((o) => ({ ...o, staff: creditedStaff(o, sourceIds, leads) }))
    .filter((o) => o.staff && (viewAll || o.staff === userId));

  const inRange = (iso: string) => Date.parse(iso) >= Date.parse(start) && Date.parse(iso) <= Date.parse(end);
  const assigned = assignments.filter((a) => inRange(a.created_at) && (viewAll || a.assigned_to === userId));

  const events: ActionEvent[] = logs
    .filter((l) => (viewAll || l.staff_id === userId) && leads.has(`${l.staff_id}|${l.phone_key}`))
    .map((l) => {
      const c = customerByPhone.get(l.phone_key);
      return {
        id: l.id, staff_id: l.staff_id, staff_name: l.staff_id ? names.get(l.staff_id) ?? "User" : "—",
        name: c?.name ?? null, phone: c?.phone ?? l.phone_key, address: c?.address ?? null,
        action: l.action, note: l.note, created_at: l.created_at,
      };
    });

  return { assigned, events, orders, names, customerById };
}

export const getTeleReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object(range).parse(v))
  .handler(async ({ data, context }): Promise<ReportRow[]> => {
    const r = await load(context.supabase, context.userId, data.from, data.to);
    const rows = new Map<string, ReportRow>();
    const row = (id: string) => {
      let b = rows.get(id);
      if (!b) {
        b = {
          staff_id: id, staff_name: r.names.get(id) ?? "User", all: 0, call_leads: 0, whatsapp_leads: 0, assigned: 0, call: 0, whatsapp: 0,
          pending: 0, complete: 0, hold: 0, phone_off: 0, not_received: 0, will_take_later: 0,
          fraud: 0, call_back_later: 0, orders: 0, revenue: 0, completion_pct: 0,
        };
        rows.set(id, b);
      }
      return b;
    };
    const completed = new Map<string, number>();
    for (const a of r.assigned) {
      const b = row(a.assigned_to);
      b.assigned++;
      // Pending = assigned in these dates and still untouched
      if (a.status === "pending" && !a.last_action) b.pending++;
      if (a.status === "complete") completed.set(a.assigned_to, (completed.get(a.assigned_to) ?? 0) + 1);
    }
    const pressed = new Set<string>();
    for (const e of r.events) {
      if (!e.staff_id || e.action === "reassign") continue;
      const b = row(e.staff_id);
      b.all++;
      const m = metricOf(e.action);
      if (m && m !== "pending") b[m]++;
      if (m === "call" || m === "whatsapp") {
        const key = `${m}|${e.staff_id}|${e.phone}`;
        if (!pressed.has(key)) { pressed.add(key); b[`${m}_leads`]++; }
      }
    }
    for (const o of r.orders) {
      const b = row(o.staff!);
      b.orders++;
      b.revenue += Number(o.total_amount) || 0;
    }
    for (const b of rows.values()) b.completion_pct = b.assigned ? Math.round(((completed.get(b.staff_id!) ?? 0) / b.assigned) * 100) : 0;
    return [...rows.values()].sort((a, b) => b.orders - a.orders || b.all - a.all || b.assigned - a.assigned);
  });

export const getTeleReportDrill = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ ...range, staffId: z.string().uuid(), metric: z.string().max(30) }).parse(v))
  .handler(async ({ data, context }): Promise<TeleDrilldownItem[]> => {
    const r = await load(context.supabase, context.userId, data.from, data.to);
    if (data.metric === "orders" || data.metric === "revenue") {
      return r.orders.filter((o) => o.staff === data.staffId).map((o) => ({
        kind: "order", id: o.id, invoice_number: o.invoice_number, customer_name: o.customer_name,
        customer_phone: o.customer_phone, status: o.status, created_at: o.created_at,
        total_amount: Number(o.total_amount) || 0,
      })) as unknown as TeleDrilldownItem[];
    }
    if (data.metric === "assigned" || data.metric === "pending") {
      return r.assigned.filter((a) => a.assigned_to === data.staffId && (data.metric === "assigned" || (a.status === "pending" && !a.last_action))).map((a) => {
        const c = r.customerById.get(a.customer_id);
        return {
          kind: "assignment", id: a.id, name: c?.name ?? null, phone: c?.phone ?? "", address: c?.address ?? null,
          status: a.status, last_action: a.last_action, updated_at: a.created_at,
        };
      }) as unknown as TeleDrilldownItem[];
    }
    if (data.metric === "call" || data.metric === "whatsapp") {
      // one row per customer, with the number of presses
      const byPhone = new Map<string, { first: (typeof r.events)[number]; times: number }>();
      for (const e of r.events) {
        if (e.staff_id !== data.staffId || e.action !== data.metric) continue;
        const item = byPhone.get(e.phone);
        if (item) item.times++;
        else byPhone.set(e.phone, { first: e, times: 1 });
      }
      return [...byPhone.values()].map(({ first: e, times }) => ({
        kind: "assignment", id: e.id, name: e.name, phone: e.phone, address: e.address,
        status: e.action, last_action: null, updated_at: e.created_at, times,
      })) as unknown as TeleDrilldownItem[];
    }
    return r.events
      .filter((e) => e.staff_id === data.staffId && e.action !== "reassign" && (data.metric === "all" || metricOf(e.action) === data.metric))
      .map((e) => ({
        kind: "assignment", id: e.id, name: e.name, phone: e.phone, address: e.address,
        status: e.action.replace(/^status_/, ""), last_action: e.note, updated_at: e.created_at,
      })) as unknown as TeleDrilldownItem[];
  });

export const getTeleActionLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ ...range, page: z.number().int().min(1), staffId: z.string().uuid().optional() }).parse(v))
  .handler(async ({ data, context }) => {
    const all = await load(context.supabase, context.userId, data.from, data.to);
    const events = data.staffId ? all.events.filter((e) => e.staff_id === data.staffId) : all.events;
    return { total: events.length, rows: events.slice((data.page - 1) * 50, data.page * 50) };
  });
