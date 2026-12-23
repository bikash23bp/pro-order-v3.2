import type { CustomerStat } from "@/lib/customers.functions";

export const SORT_LABEL = {
  spent_desc: "বেশি টাকার অর্ডার আগে",
  spent_asc: "কম টাকার অর্ডার আগে",
  orders_desc: "অর্ডার সংখ্যা বেশি আগে",
  qty_desc: "প্রোডাক্ট কোয়ান্টিটি বেশি আগে",
  joined_desc: "নতুন কাস্টমার আগে",
  joined_asc: "পুরাতন কাস্টমার আগে",
  last_desc: "সম্প্রতি অর্ডার করেছে",
  last_asc: "অনেকদিন অর্ডার করেনি",
  name_asc: "নাম (A-Z)",
} as const;
export type SortKey = keyof typeof SORT_LABEL;

const time = (v: string | null) => (v ? Date.parse(v) : null);
const VALUE: Record<SortKey, (r: CustomerStat) => number | string | null> = {
  spent_desc: (r) => Number(r.total_spent),
  spent_asc: (r) => Number(r.total_spent),
  orders_desc: (r) => r.total_orders,
  qty_desc: (r) => r.total_qty,
  joined_desc: (r) => time(r.first_order_at),
  joined_asc: (r) => time(r.first_order_at),
  last_desc: (r) => time(r.last_order_at),
  last_asc: (r) => time(r.last_order_at),
  name_asc: (r) => r.name?.trim() || null,
};

/** Returns a sorted copy. Customers without the value always go to the end. */
export function sortCustomers(rows: CustomerStat[], key: SortKey): CustomerStat[] {
  const get = VALUE[key];
  const dir = key.endsWith("_desc") ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = get(a);
    const y = get(b);
    if (x === null || y === null) return x === y ? a.phone.localeCompare(b.phone) : x === null ? 1 : -1;
    const d = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
    return d * dir || a.phone.localeCompare(b.phone);
  });
}
