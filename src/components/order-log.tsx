import { useQuery } from "@tanstack/react-query";
import { FileText, Loader2, Truck } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { ACTIVITY_LABEL, activityKey } from "@/lib/customer-activity";

const db = supabase as any;

/** Always Bangladesh time, whatever the device is set to. */
const bdTime = (v: string) =>
  new Date(v).toLocaleString("bn-BD", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

const words = (v: string | null) => (v ?? "").replace(/_/g, " ");

type Line = { at: string; who: string; what: string; detail?: string; kind: "order" | "call" | "whatsapp" | "sms" | "action" };
type Order = { id: string; order_number?: number | string | null; customer_name?: string | null; customer_phone?: string | null };

async function loadLog(order: Order) {
  const key = activityKey(order.customer_phone ?? "");
  const ten = (order.customer_phone ?? "").replace(/\D/g, "").slice(-10);
  const [history, activity, sms] = await Promise.all([
    db.from("order_history").select("changed_by, event_type, from_value, to_value, created_at").eq("order_id", order.id).order("created_at", { ascending: false }).limit(500),
    db.from("customer_activity_logs").select("action, note, staff_name, created_at").eq("phone_key", key).order("created_at", { ascending: false }).limit(100),
    db.from("sms_logs").select("sent_by, message, status, trigger, created_at")
      .in("phone", [`0${ten}`, ten, `880${ten}`, `+880${ten}`]).order("created_at", { ascending: false }).limit(300),
  ]);
  const ids = [...new Set([...(history.data ?? []).map((h: any) => h.changed_by), ...(sms.data ?? []).map((s: any) => s.sent_by)].filter(Boolean))];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data } = await db.from("profiles").select("id, full_name, email").in("id", ids);
    for (const p of data ?? []) names.set(p.id, p.full_name || p.email);
  }
  const who = (id: string | null) => (id ? names.get(id) ?? "স্টাফ" : "সিস্টেম");
  const lines: Line[] = [
    ...(history.data ?? []).map((h: any): Line => ({
      at: h.created_at, who: who(h.changed_by), kind: "order",
      what: h.event_type === "created" ? "অর্ডার তৈরি করলেন"
        : h.event_type === "status_changed" ? `স্ট্যাটাস: ${words(h.from_value)} → ${words(h.to_value)}`
        : `${words(h.event_type)}: ${words(h.from_value)} → ${words(h.to_value)}`,
    })),
    ...(activity.data ?? []).map((a: any): Line => ({
      at: a.created_at, who: a.staff_name ?? "—", detail: a.note ?? undefined,
      kind: a.action === "call" ? "call" : a.action === "whatsapp" ? "whatsapp" : "action",
      what: a.action === "call" ? "Call বাটন চাপলেন" : a.action === "whatsapp" ? "WhatsApp বাটন চাপলেন" : ACTIVITY_LABEL[a.action] ?? a.action,
    })),
    ...(sms.data ?? []).map((s: any): Line => ({
      at: s.created_at, who: who(s.sent_by), kind: "sms", detail: s.message,
      what: `SMS ${s.status === "sent" ? "পাঠানো হয়েছে" : s.status === "queued" ? "পাঠানো হচ্ছে" : "যায়নি"}`,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const missing = [history.error && "অর্ডার ইতিহাস", activity.error && "কল লগ", sms.error && "SMS লগ"].filter(Boolean);
  return { lines, missing };
}

export function OrderLogDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const q = useQuery({ queryKey: ["order-full-log", order.id], staleTime: 0, queryFn: () => loadLog(order) });
  const lines = q.data?.lines ?? [];
  const count = (k: Line["kind"]) => lines.filter((l) => l.kind === k).length;
  const people = new Map<string, number>();
  lines.forEach((l) => people.set(l.who, (people.get(l.who) ?? 0) + 1));

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <DialogHeader><DialogTitle>{order.customer_name} · #{order.order_number}</DialogTitle></DialogHeader>
        {q.isLoading && <Loader2 className="mx-auto h-5 w-5 animate-spin" />}
        {q.data && (
          <div className="space-y-2 text-sm">
            <p className="font-medium">
              কল {count("call")} বার · WhatsApp {count("whatsapp")} বার · SMS {count("sms")} টি · অর্ডার পরিবর্তন {count("order")} টি
            </p>
            <p className="text-xs text-muted-foreground">{[...people].map(([n, c]) => `${n}: ${c}`).join(" · ")}</p>
            {q.data.missing.length > 0 && <p className="text-xs text-destructive">আনা যায়নি: {q.data.missing.join(", ")}</p>}
            {lines.length === 0 && <p className="text-muted-foreground">কোনো লগ নেই।</p>}
            {lines.map((l, i) => (
              <div key={i} className="rounded-md border p-2 text-xs">
                <div className="flex flex-wrap justify-between gap-1">
                  <b>{l.what}</b>
                  <span className="text-muted-foreground">{bdTime(l.at)}</span>
                </div>
                <div className="text-muted-foreground">{l.who}</div>
                {l.detail && <div className="mt-0.5 break-words">{l.detail}</div>}
              </div>
            ))}
            <p className="text-[11px] text-muted-foreground">অর্ডার পরিবর্তন শুধু এই অর্ডারের; কল ও SMS এই কাস্টমারের। সব সময় বাংলাদেশ সময়।</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Shipping note and the log button shown on every order card. */
export function OrderCardExtras({ note, onOpenLog }: { note: string | null | undefined; onOpenLog: () => void }) {
  return (
    <div className="flex flex-wrap items-start gap-2 px-2 py-1">
      <button type="button" onClick={(e) => { e.stopPropagation(); onOpenLog(); }} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]">
        <FileText className="h-3 w-3" /> পুরো লগ
      </button>
      {note?.trim() && (
        <div className="flex min-w-0 flex-1 items-start gap-1 rounded-md bg-sky-500/10 px-2 py-0.5 text-xs">
          <Truck className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span className="whitespace-pre-wrap break-words"><b>শিপিং নোট:</b> {note.trim()}</span>
        </div>
      )}
    </div>
  );
}
