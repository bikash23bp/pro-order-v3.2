import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { History, Loader2, MessageSquare, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all";
import { listSmsLogs, sendSmsBatch } from "@/lib/sms.functions";

const db = supabase as any; // newer tables are not in the generated types

type Template = { id: string; name: string; body: string; coupon: string; offer: string; auto_status: string | null; enabled: boolean };
export type Recipient = { phone: string; name?: string | null; order_id?: string | null; order_number?: string | number | null };
type Log = { id: string; phone: string; message: string; status: string; error: string | null; trigger: string; created_at: string };

const VARS = "{{name}} কাস্টমার · {{staff}} স্টাফ · {{coupon}} কুপন · {{offer}} অফার";
const field = "h-9 w-full rounded-md border bg-background px-2 text-sm";

function useTemplates() {
  return useQuery({
    queryKey: ["sms-templates"],
    queryFn: async () => {
      const { data, error } = await db.from("sms_templates").select("*").order("created_at");
      if (error) throw new Error(error.message);
      return data as Template[];
    },
  });
}

// -------------------------------------------------------------- composer
export function SmsComposer({ load, title, onClose }: {
  load: () => Promise<Recipient[]>; title: string; onClose: () => void;
}) {
  const send = useServerFn(sendSmsBatch);
  const templates = useTemplates();
  const [list, setList] = useState<Recipient[] | null>(null);
  const [message, setMessage] = useState("");
  const [coupon, setCoupon] = useState("");
  const [offer, setOffer] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);

  useEffect(() => {
    load()
      .then((rows) => {
        // one message per number
        setList([...new Map(rows.filter((r) => r.phone).map((r) => [r.phone.replace(/\D/g, "").slice(-10), r])).values()]);
      })
      .catch((e) => { toast.error(e.message); onClose(); });
  }, []);

  const run = async () => {
    if (!list?.length) return;
    if (list.length > 1 && !window.confirm(`${list.length} জনকে SMS যাবে। পাঠাবেন?`)) return;
    setBusy(true);
    let sent = 0, failed = 0, error = "";
    try {
      for (let i = 0; i < list.length; i += 15) {
        const r = await send({ data: { items: list.slice(i, i + 15), message: message.trim(), coupon, offer } });
        sent += r.sent; failed += r.failed; error = r.error || error;
        setDone(sent + failed);
        if (!sent && failed >= 15) break; // gateway problem: stop
      }
      if (failed) toast.error(`গেছে ${sent}, যায়নি ${failed}: ${error}`, { duration: 15000 });
      else toast.success(`${sent} টি SMS গেছে`);
      onClose();
    } catch (e: any) {
      toast.error(`${e.message} (${sent} টি গেছে)`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{list ? `প্রাপক: ${list.length} জন` : "প্রাপক খোঁজা হচ্ছে…"}</p>
        <select
          className={field}
          defaultValue=""
          onChange={(e) => {
            const t = templates.data?.find((x) => x.id === e.target.value);
            if (t) { setMessage(t.body); setCoupon(t.coupon); setOffer(t.offer); }
          }}
        >
          <option value="">টেমপ্লেট বাছুন…</option>
          {(templates.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <Textarea rows={5} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="মেসেজ লিখুন" />
        <p className="text-xs text-muted-foreground">{VARS} · {message.length} অক্ষর</p>
        <div className="grid grid-cols-2 gap-2">
          <Input value={coupon} onChange={(e) => setCoupon(e.target.value)} placeholder="কুপন" />
          <Input value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="অফার" />
        </div>
        <Button onClick={run} disabled={busy || !list?.length || !message.trim()}>
          {busy && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
          {busy ? `পাঠানো হচ্ছে ${done} / ${list?.length}` : "পাঠান"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

// -------------------------------------------------------------- history of one customer
export function SmsHistoryButton({ phone }: { phone: string | null | undefined }) {
  const [open, setOpen] = useState(false);
  const key = (phone ?? "").replace(/\D/g, "").slice(-10);
  const q = useQuery({
    queryKey: ["sms-history", key],
    enabled: open && key.length === 10,
    staleTime: 0,
    queryFn: async () => {
      await db.rpc("sms_refresh_status");
      const variants = [key, `0${key}`, `880${key}`, `+880${key}`, phone as string];
      return fetchAllRows<Log>(() =>
        db.from("sms_logs").select("id, phone, message, status, error, trigger, created_at")
          .in("phone", variants).order("created_at", { ascending: false }).order("id"));
    },
  });
  if (key.length < 10) return null;
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
      >
        <History className="h-3 w-3" /> SMS লগ
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <DialogHeader><DialogTitle>SMS লগ ({q.data?.length ?? "…"})</DialogTitle></DialogHeader>
            {q.error ? <p className="text-sm text-destructive">{(q.error as Error).message}</p> : null}
            {q.data?.length === 0 && <p className="text-sm text-muted-foreground">কোনো মেসেজ যায়নি।</p>}
            {(q.data ?? []).map((l) => (
              <div key={l.id} className="rounded-md border p-2 text-xs">
                <div className="flex justify-between gap-2 text-muted-foreground">
                  <span>{new Date(l.created_at).toLocaleString()}</span>
                  <span>{l.status === "sent" ? "✓ গেছে" : l.status === "queued" ? "… পাঠানো হচ্ছে" : "✗ যায়নি"}</span>
                </div>
                <div className="mt-1 break-words">{l.message}</div>
                {l.error && <div className="text-destructive break-words">{l.error}</div>}
              </div>
            ))}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

// -------------------------------------------------------------- telesales
export function TeleSmsButton({ phone, name }: { phone: string; name: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" className="h-7" onClick={() => setOpen(true)}>
        <MessageSquare className="h-3.5 w-3.5 mr-1" /> SMS
      </Button>
      {open && <SmsComposer title={`SMS — ${name || phone}`} load={async () => [{ phone, name }]} onClose={() => setOpen(false)} />}
    </>
  );
}

async function peopleFor(assignments: { customer_id: string }[]): Promise<Recipient[]> {
  const ids = [...new Set(assignments.map((a) => a.customer_id))];
  const out: Recipient[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await db.from("imported_customers").select("name, phone").in("id", ids.slice(i, i + 150));
    if (error) throw new Error(error.message);
    out.push(...data);
  }
  return out;
}

export function TeleSmsBulk({ selected, staffId }: { selected: Set<string>; staffId: string | null | undefined }) {
  const [mode, setMode] = useState<"selected" | "not_received" | "phone_off" | "both" | null>(null);

  const load = async () => {
    if (mode === "selected") {
      const ids = [...selected];
      const rows: { customer_id: string }[] = [];
      for (let i = 0; i < ids.length; i += 150) {
        const { data, error } = await db.from("telesales_assignments").select("customer_id").in("id", ids.slice(i, i + 150));
        if (error) throw new Error(error.message);
        rows.push(...data);
      }
      return peopleFor(rows);
    }
    const actions = mode === "both" ? ["not_received", "phone_off"] : [mode as string];
    const rows = await fetchAllRows<{ customer_id: string }>(() => {
      let q = db.from("telesales_assignments").select("customer_id").in("last_action", actions);
      if (staffId) q = q.eq("assigned_to", staffId);
      return q.order("id");
    });
    return peopleFor(rows);
  };

  return (
    <>
      {selected.size > 0 && (
        <Button size="sm" onClick={() => setMode("selected")}>
          <MessageSquare className="h-4 w-4 mr-1" /> মার্ক করা {selected.size} জনকে SMS
        </Button>
      )}
      <select
        className="h-9 rounded-md border bg-background px-2 text-sm"
        value=""
        onChange={(e) => setMode(e.target.value as typeof mode)}
      >
        <option value="">একসাথে SMS…</option>
        <option value="not_received">যারা কল ধরেনি</option>
        <option value="phone_off">যাদের ফোন বন্ধ</option>
        <option value="both">দুটোই</option>
      </select>
      {mode && <SmsComposer title="একসাথে SMS" load={load} onClose={() => setMode(null)} />}
    </>
  );
}

// -------------------------------------------------------------- SMS page
export function SmsLogTable() {
  const fetchLogs = useServerFn(listSmsLogs);
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ["sms-log-page"],
    staleTime: 0,
    queryFn: async () => {
      await db.rpc("sms_refresh_status");
      return (await fetchLogs()) as Log[];
    },
  });
  const logs = q.data ?? [];
  const pages = Math.max(1, Math.ceil(logs.length / 50));
  return (
    <div className="rounded-lg border p-3 space-y-2">
      <div className="flex items-center justify-between">
        <b>সাম্প্রতিক SMS (সর্বোচ্চ ৫০০)</b>
        <Button size="sm" variant="outline" onClick={() => q.refetch()} disabled={q.isFetching}>রিফ্রেশ</Button>
      </div>
      {q.isLoading && <p className="text-sm text-muted-foreground">লোড হচ্ছে…</p>}
      {logs.slice((page - 1) * 50, page * 50).map((l) => (
        <div key={l.id} className="border-b pb-2 text-xs">
          <div className="flex flex-wrap justify-between gap-2 text-muted-foreground">
            <span>{new Date(l.created_at).toLocaleString()} · {l.phone} · {l.trigger}</span>
            <span title={l.error ?? ""}>{l.status === "sent" ? "✓ গেছে" : l.status === "queued" ? "… পাঠানো হচ্ছে" : "✗ যায়নি"}</span>
          </div>
          <div className="break-words">{l.message}</div>
        </div>
      ))}
      <div className="flex items-center justify-end gap-2 text-xs">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>আগের</Button>
        পৃষ্ঠা {page} / {pages}
        <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>পরের</Button>
      </div>
    </div>
  );
}

const EMPTY = { id: "", name: "", body: "", coupon: "", offer: "", auto_status: null as string | null, enabled: true };

export function TemplateManager() {
  const qc = useQueryClient();
  const templates = useTemplates();
  const [edit, setEdit] = useState<Template>(EMPTY);
  const reload = () => qc.invalidateQueries({ queryKey: ["sms-templates"] });

  const save = async () => {
    if (!edit.name.trim() || !edit.body.trim()) return toast.error("নাম ও মেসেজ দিন");
    const { id, ...row } = edit;
    const res = id
      ? await db.from("sms_templates").update(row).eq("id", id).select("id")
      : await db.from("sms_templates").insert(row).select("id");
    if (res.error) return toast.error(res.error.code === "23505" ? "এই স্ট্যাটাসের অটো টেমপ্লেট আগেই আছে" : res.error.message);
    if (!res.data?.length) return toast.error("শুধু অ্যাডমিন বদলাতে পারবেন");
    toast.success("সেভ হয়েছে");
    setEdit(EMPTY);
    reload();
  };

  const remove = async (t: Template) => {
    if (!window.confirm(`"${t.name}" মুছবেন?`)) return;
    const { error } = await db.from("sms_templates").delete().eq("id", t.id);
    if (error) toast.error(error.message);
    reload();
  };

  return (
    <div className="rounded-lg border p-3 space-y-2">
      <b>SMS টেমপ্লেট ও অটো মেসেজ</b>
      {templates.error ? <p className="text-sm text-destructive">{(templates.error as Error).message}</p> : null}
      {(templates.data ?? []).map((t) => (
        <div key={t.id} className="flex items-center gap-2 border-b pb-1 text-sm">
          <button type="button" className="flex-1 text-left" onClick={() => setEdit(t)}>
            {t.name}
            {t.auto_status && <span className="text-xs text-muted-foreground"> · অটো {t.enabled ? "চালু" : "বন্ধ"}</span>}
          </button>
          <Button size="sm" variant="ghost" onClick={() => remove(t)}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="টেমপ্লেটের নাম" />
      <Textarea rows={4} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} placeholder="মেসেজ" />
      <p className="text-xs text-muted-foreground">{VARS} · {"{{order_id}}"} অর্ডার নম্বর</p>
      <div className="grid grid-cols-2 gap-2">
        <Input value={edit.coupon} onChange={(e) => setEdit({ ...edit, coupon: e.target.value })} placeholder="কুপন" />
        <Input value={edit.offer} onChange={(e) => setEdit({ ...edit, offer: e.target.value })} placeholder="অফার" />
      </div>
      <select className={field} value={edit.auto_status ?? ""} onChange={(e) => setEdit({ ...edit, auto_status: e.target.value || null })}>
        <option value="">নিজে পাঠানোর টেমপ্লেট</option>
        <option value="no_response">অটো: অর্ডার No Response হলে</option>
        <option value="cancelled">অটো: অর্ডার Cancelled হলে</option>
      </select>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={edit.enabled} onChange={(e) => setEdit({ ...edit, enabled: e.target.checked })} /> চালু
      </label>
      <div className="flex gap-2">
        <Button size="sm" onClick={save}>{edit.id ? "আপডেট" : "নতুন যোগ করুন"}</Button>
        {edit.id && <Button size="sm" variant="ghost" onClick={() => setEdit(EMPTY)}>বাতিল</Button>}
      </div>
    </div>
  );
}
