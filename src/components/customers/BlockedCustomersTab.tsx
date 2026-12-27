import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

const db = () => (supabase as any).from("assign_blocked_customers");
const key = (p: string) => p.replace(/\D/g, "").slice(-10);

export async function blockCustomers(list: { phone: string; name?: string | null }[]) {
  const rows = [...new Map(list.map((c) => [key(c.phone), { phone: key(c.phone), name: c.name ?? null }])).values()];
  const { error } = await db().upsert(rows);
  if (error) toast.error(error.message);
  else toast.success(`${rows.length} জন এসাইন ব্লক হলো`);
}

export function BlockedCustomersTab() {
  const [rows, setRows] = useState<{ phone: string; name: string | null }[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const load = useCallback(async () => {
    const { data, error } = await db().select("phone,name").order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    setRows(data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);
  const unblock = async () => {
    const { error } = await db().delete().in("phone", sel);
    if (error) return toast.error(error.message);
    setSel([]); load();
  };
  return (
    <div className="space-y-3">
      <Button onClick={unblock} disabled={!sel.length}>আনব্লক ({sel.length})</Button>
      {!rows.length && <p className="text-sm text-muted-foreground">কোনো ব্লক করা কাস্টমার নেই</p>}
      {rows.map((r) => (
        <label key={r.phone} className="flex items-center gap-3 border-b py-2 text-sm">
          <input type="checkbox" checked={sel.includes(r.phone)}
            onChange={(e) => setSel((s) => e.target.checked ? [...s, r.phone] : s.filter((p) => p !== r.phone))} />
          <span>{r.name ?? "—"}</span><span className="text-muted-foreground">0{r.phone}</span>
        </label>
      ))}
    </div>
  );
}
