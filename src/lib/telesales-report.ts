/** Pure rules of the telesales staff report. */
export const phoneKey = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "");
  return d.length >= 8 ? d.slice(-11) : "";
};

export const isTelesalesSource = (name: string | null | undefined) => /tele[\s_-]*sales/i.test(name ?? "");

const NOT_A_SALE = new Set(["cancelled", "returned", "fraud", "incomplete"]);

export type ReportOrder = {
  id: string; created_by: string | null; status: string; source: string | null;
  order_source_id: string | null; phone_normalized: string | null; customer_phone: string | null;
};

/**
 * An order counts for a staff member only when all are true:
 * the staff created it, its source is Telesales, and the customer is that staff's lead.
 */
export function creditedStaff(
  o: ReportOrder,
  telesalesSourceIds: Set<string>,
  leads: Set<string>, // "staffId|phoneKey" and "staffId|order:orderId"
): string | null {
  const staff = o.created_by;
  if (!staff || NOT_A_SALE.has(o.status)) return null;
  if (!isTelesalesSource(o.source) && !telesalesSourceIds.has(o.order_source_id ?? "")) return null;
  const key = phoneKey(o.phone_normalized || o.customer_phone);
  return (key && leads.has(`${staff}|${key}`)) || leads.has(`${staff}|order:${o.id}`) ? staff : null;
}

export const METRICS = ["call", "whatsapp", "phone_off", "not_received", "will_take_later", "fraud", "call_back_later", "pending", "complete", "hold"] as const;
export type ActionMetric = (typeof METRICS)[number];

/** Which report column a logged action belongs to. */
export function metricOf(action: string): ActionMetric | null {
  if (action === "order") return "complete";
  const a = action.replace(/^status_/, "");
  return (METRICS as readonly string[]).includes(a) ? (a as ActionMetric) : null;
}
