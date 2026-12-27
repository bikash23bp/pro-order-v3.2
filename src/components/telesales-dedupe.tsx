/**
 * Duplicate / blocked removal and "add the missing 0".
 * Everything runs in the browser, straight against the database, so the
 * server's "too many subrequests" limit does not apply. Database permissions
 * still decide what the signed-in admin may change.
 */
import { useState } from "react";
import { toast } from "sonner";
import { CopyX, Loader2, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all";
import { isWorked, pickExtras, type DedupeRow } from "@/lib/telesales-dedupe";

const last10 = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "");
  return d.length >= 8 ? d.slice(-10) : ""; // same customer with or without the leading 0
};

// ---------------------------------------------------------------- duplicates
type Extra = DedupeRow & { name: string | null; phone: string };

export async function findExtras(db: any, target: string): Promise<{ total: number; extras: Extra[] }> {
  const assignments = () =>
    fetchAllRows<any>(() =>
      db.from("telesales_assignments")
        .select("id, customer_id, assigned_to, status, last_action, last_contacted_at, note, order_id, created_at")
        .order("id"));
  const customers = () => fetchAllRows<any>(() => db.from("imported_customers").select("id, name, phone").order("id"));

  if (target === "unassigned") {
    const extras = (await assignments())
      .filter((a) => !a.assigned_to && !a.order_id)
      .map((a) => ({ ...a, staff: "", key: a.customer_id, name: null, phone: "" }));
    return { total: extras.length, extras };
  }

  const all = await assignments();
  const people = new Map<string, any>((await customers()).map((c) => [c.id, c]));
  const toRow = (a: any): Extra => {
    const c = people.get(a.customer_id);
    return { ...a, staff: a.assigned_to ?? "", key: last10(c?.phone) || a.customer_id, name: c?.name ?? null, phone: c?.phone ?? "" };
  };

  if (target === "blocked") {
    const blocked = await fetchAllRows<any>(() => db.from("blocked_customers").select("phone_normalized").order("id"));
    const keys = new Set(blocked.map((b) => last10(b.phone_normalized)).filter(Boolean));
    const extras = all.map(toRow).filter((r) => !r.order_id && keys.has(r.key));
    return { total: extras.length, extras };
  }

  const rows = all.filter((a) => a.assigned_to).map(toRow);
  if (!rows.length) return { total: 0, extras: [] };
  const oldest = rows.reduce((m, r) => (r.created_at < m ? r.created_at : m), rows[0].created_at);
  const orders = await fetchAllRows<any>(() =>
    db.from("orders").select("phone_normalized, created_at")
      .in("status", ["processing", "ready_to_ship", "shipped", "completed"])
      .gte("created_at", oldest).order("id"));
  const lastOrderAt = new Map<string, number>();
  for (const o of orders) {
    const k = last10(o.phone_normalized);
    if (k) lastOrderAt.set(k, Math.max(lastOrderAt.get(k) ?? 0, Date.parse(o.created_at)));
  }
  const total = target === "all" ? rows.length : rows.filter((r) => r.staff === target).length;
  return { total, extras: pickExtras(rows, lastOrderAt, target === "all" ? undefined : target) };
}

export async function deleteExtras(db: any, extras: Extra[], onProgress: (n: number) => void) {
  let done = 0;
  for (let i = 0; i < extras.length; i += 150) {
    const ids = extras.slice(i, i + 150).map((r) => r.id);
    const { data, error } = await db.from("telesales_assignments").delete().in("id", ids).is("order_id", null).select("id");
    if (error) throw new Error(`${error.message} (${done} টি মুছে গেছে)`);
    done += data?.length ?? 0;
    onProgress(done);
  }
  return done;
}

export function DuplicateCleaner({ staff, onDone }: {
  staff: { id: string; name: string }[]; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [data, setData] = useState<{ total: number; extras: Extra[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const nameOf = (id: string) => staff.find((s) => s.id === id)?.name ?? "Staff";

  const check = async (value: string) => {
    setTarget(value);
    setData(null);
    setDone(0);
    setLoading(true);
    try {
      setData(await findExtras(supabase, value));
    } catch (e: any) {
      toast.error(e?.message ?? "Failed");
    } finally {
      setLoading(false);
    }
  };

  const run = async () => {
    if (!data) return;
    setBusy(true);
    try {
      const n = await deleteExtras(supabase, data.extras, setDone);
      if (n) toast.success(`${n} টি টেলিসেলস থেকে মুছে ফেলা হয়েছে`);
      else toast.error("কিছু মুছা যায়নি। এই অ্যাকাউন্টের মোছার অনুমতি নেই।");
      setOpen(false);
    } catch (e: any) {
      toast.error(e?.message ?? "Failed");
    } finally {
      setBusy(false);
      onDone();
    }
  };

  const perStaff = new Map<string, number>();
  data?.extras.forEach((r) => r.staff && perStaff.set(r.staff, (perStaff.get(r.staff) ?? 0) + 1));
  const worked = data?.extras.filter(isWorked).length ?? 0;
  const count = data?.extras.length ?? 0;

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => { setTarget(""); setData(null); setOpen(true); }}>
        <CopyX className="h-4 w-4 mr-1" /> ডুপ্লিকেট / ব্লক মুছুন
      </Button>
      <PhoneZeroFix onDone={onDone} />
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>ডুপ্লিকেট / ব্লক কাস্টমার মুছুন</DialogTitle></DialogHeader>
          <Select value={target} onValueChange={check} disabled={busy || loading}>
            <SelectTrigger><SelectValue placeholder="কার ডাটা থেকে মুছবেন?" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">সব স্টাফ (একটা করে কপি থাকবে)</SelectItem>
              {staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              <SelectItem value="blocked">ব্লক কাস্টমার (সব স্টাফ থেকে)</SelectItem>
              <SelectItem value="unassigned">Unassigned (স্টাফ ছাড়া সব)</SelectItem>
            </SelectContent>
          </Select>
          {loading && (
            <div className="flex items-center justify-center py-6 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin mr-2" /> খোঁজা হচ্ছে…
            </div>
          )}
          {data && count === 0 && <p className="text-sm text-muted-foreground py-4">মুছার মতো কিছু নেই।</p>}
          {data && count > 0 && (
            <div className="space-y-3 text-sm">
              <p><b>{count} টি</b> মুছে যাবে। অর্ডার হওয়া কোনোটা মুছবে না।</p>
              {target === "unassigned" && <p>স্টাফ ছাড়া Import করা নতুন ডাটাও এর মধ্যে থাকবে।</p>}
              <p className="text-destructive">
                মুছে ফেললে ফেরত আনা যাবে না।{worked > 0 && ` ${worked} টিতে কল/নোট আছে।`}
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 font-medium">
                {[...perStaff].map(([id, n]) => <span key={id}>{nameOf(id)}: {n}</span>)}
              </div>
              {target !== "unassigned" && (
                <div className="max-h-48 overflow-y-auto rounded border divide-y">
                  {data.extras.slice(0, 100).map((r) => (
                    <div key={r.id} className="px-2 py-1 truncate">{r.name || "—"} · {r.phone}</div>
                  ))}
                </div>
              )}
            </div>
          )}
          {busy && <p className="text-sm">মুছা হয়েছে {done} / {count}</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>বাতিল</Button>
            {count > 0 && (
              <Button variant="destructive" onClick={run} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                {count} টি মুছুন
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------- missing 0
/** The corrected Bangladeshi number, or null when nothing should change. */
export function fixBdPhone(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  const d = text
    .replace(/[০-৯]/g, (c) => String("০১২৩৪৫৬৭৮৯".indexOf(c)))
    .replace(/\.0+$/, "")
    .replace(/\D/g, "");
  if (/^1[3-9]\d{8}$/.test(d)) return `0${d}`;
  if (/^(88|0088)1[3-9]\d{8}$/.test(d)) return `0${d.slice(-10)}`;
  if ((/[০-৯]/.test(text) || /\.0+$/.test(text)) && /^01[3-9]\d{8}$/.test(d)) return d;
  return null;
}

const TABLES = [
  ["imported_customers", "phone", "কাস্টমার"],
  ["orders", "customer_phone", "অর্ডার"],
  ["membership_customers", "phone", "মেম্বার"],
  ["customer_tags", "phone", "ট্যাগ"],
  ["customer_complaints", "phone", "অভিযোগ"],
  ["customer_reviews", "phone", "রিভিউ"],
  ["blocked_customers", "phone_normalized", "ব্লক"],
] as const;

type Tally = { fixed: number; merged: number; failed: number; error: string };

export async function fixTable(db: any, table: string, column: string, tally: Tally, tick: () => void) {
  let rows: any[];
  try {
    rows = await fetchAllRows<any>(() => db.from(table).select(`id, ${column}`).order("id"));
  } catch (e: any) {
    if (!/does not exist|schema cache/i.test(e.message)) tally.error = `${table}: ${e.message}`;
    return;
  }
  // rows that become the same number are handled one after another
  const groups = new Map<string, any[]>();
  const existing = new Map<string, string>();
  for (const r of rows) {
    const next = fixBdPhone(r[column]);
    if (next) groups.set(next, [...(groups.get(next) ?? []), r]);
    else if (table === "imported_customers") existing.set(String(r[column]).replace(/\D/g, "").slice(-11), r.id);
  }

  const one = async (phone: string, row: any) => {
    const fail = (m: string) => { tally.failed++; tally.error = `${table}: ${m}`; };
    let keeper = existing.get(phone);
    if (!keeper) {
      const res = await db.from(table).update({ [column]: phone }).eq("id", row.id).select("id");
      if (!res.error) {
        if (!res.data?.length) return fail("বদলানোর অনুমতি নেই");
        if (table === "imported_customers") existing.set(phone, row.id);
        tally.fixed++;
        return;
      }
      if (res.error.code !== "23505" || table === "orders") return fail(res.error.message);
      if (table === "imported_customers") {
        keeper = (await db.from(table).select("id").eq(column, phone).limit(1)).data?.[0]?.id;
        if (!keeper) return fail(res.error.message);
      }
    }
    if (table === "imported_customers") {
      // move telesales data first; delete the copy only when nothing points to it
      const moved = await db.from("telesales_assignments").update({ customer_id: keeper }).eq("customer_id", row.id);
      if (moved.error) return fail(moved.error.message);
      const left = await db.from("telesales_assignments").select("id").eq("customer_id", row.id).limit(1);
      if (left.error || left.data.length) return fail("টেলিসেলস ডাটা সরানো যায়নি");
    }
    const del = await db.from(table).delete().eq("id", row.id).select("id");
    if (del.error || !del.data?.length) return fail(del.error?.message ?? "মোছার অনুমতি নেই");
    tally.merged++;
  };

  const list = [...groups];
  for (let i = 0; i < list.length; i += 8) {
    await Promise.all(list.slice(i, i + 8).map(async ([phone, members]) => {
      for (const row of members) await one(phone, row);
    }));
    tick();
    // nothing works at all: stop instead of trying thousands of times
    if (!tally.fixed && !tally.merged && tally.failed >= 40) return;
  }
}

function PhoneZeroFix({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState("");
  const [tally, setTally] = useState<Tally | null>(null);

  const run = async () => {
    setBusy(true);
    const t: Tally = { fixed: 0, merged: 0, failed: 0, error: "" };
    try {
      for (const [table, column, label] of TABLES) {
        setNow(label);
        await fixTable(supabase, table, column, t, () => setTally({ ...t }));
        setTally({ ...t });
      }
    } catch (e: any) {
      t.error = e?.message ?? "Failed";
      setTally({ ...t });
    } finally {
      setNow("");
      setBusy(false);
      onDone();
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => { setTally(null); setOpen(true); }}>
        <Phone className="h-4 w-4 mr-1" /> নম্বরে ০ বসান
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>ফোন নম্বরের সামনে ০ বসান</DialogTitle></DialogHeader>
          <p className="text-sm">
            একই কাস্টমার ০ সহ ও ০ ছাড়া দুবার থাকলে একটায় মিলিয়ে দেওয়া হবে, যা ফেরত আনা যাবে না।
          </p>
          {busy && (
            <p className="text-sm flex items-center">
              <Loader2 className="h-4 w-4 animate-spin mr-2" /> {now} চলছে… পেইজ বন্ধ করবেন না
            </p>
          )}
          {tally && (
            <p className="text-sm">ঠিক হয়েছে {tally.fixed} · একত্র হয়েছে {tally.merged} · হয়নি {tally.failed}</p>
          )}
          {tally?.error && <p className="text-sm text-destructive break-words">{tally.error}</p>}
          {!busy && tally && <p className="text-sm font-medium">কাজ শেষ।</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>বন্ধ</Button>
            <Button onClick={run} disabled={busy}>শুরু করুন</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
