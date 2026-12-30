import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Headset, Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { ACTIVITY_LABEL } from "@/lib/customer-activity";

const db = supabase as any;

type Info = {
  name: string | null;
  assignments: { staff: string; mine: boolean | null; status: string; last_action: string | null; last_at: string | null; created_at: string }[];
  history: { action: string; note: string | null; staff_name: string | null; created_at: string }[];
};

const when = (v: string | null) => (v ? new Date(v).toLocaleString() : "");

function Details({ phone }: { phone: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ["tele-lookup", phone],
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("tele_lookup", { _phone: phone });
      if (error) throw new Error(error.code === "PGRST202" ? "Supabase এ tele-lookup.sql রান করা হয়নি" : error.message);
      return data as Info;
    },
  });

  if (q.isLoading) return <Loader2 className="mx-auto h-5 w-5 animate-spin" />;
  if (q.error) return <p className="text-sm text-destructive">{(q.error as Error).message}</p>;
  const info = q.data!;
  const mine = info.assignments.some((a) => a.mine);

  const take = async () => {
    setBusy(true);
    const { data, error } = await db.rpc("tele_self_assign", { _phone: phone, _name: info.name });
    setBusy(false);
    if (error) return toast.error(error.message);
    if (data === "blocked") return toast.error("এই কাস্টমার 'এসাইন ব্লক' তালিকায় আছে");
    toast.success(data === "already" ? "আগেই আপনার তালিকায় আছে" : "আপনার টেলিসেলে যোগ হয়েছে");
    void q.refetch();
    void qc.invalidateQueries({ queryKey: ["telesales-list"] });
    void qc.invalidateQueries({ queryKey: ["telesales-counts"] });
  };

  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b>{info.name || "নাম নেই"} · {phone}</b>
        {mine ? (
          <span className="text-xs text-muted-foreground">আপনার তালিকায় আছে</span>
        ) : (
          <Button size="sm" onClick={take} disabled={busy}><UserPlus className="h-4 w-4 mr-1" /> আমার টেলিসেলে নিন</Button>
        )}
      </div>
      {info.assignments.length === 0 && <p className="text-muted-foreground">কাউকে এসাইন করা নেই।</p>}
      {info.assignments.map((a, i) => (
        <div key={i} className="rounded-md border p-2 text-xs">
          <b>{a.staff}</b>{a.mine ? " (আপনি)" : ""} · {a.last_action ? ACTIVITY_LABEL[a.last_action] ?? a.last_action : a.status}
          <div className="text-muted-foreground">
            এসাইন: {when(a.created_at)}{a.last_at ? ` · শেষ যোগাযোগ: ${when(a.last_at)}` : ""}
          </div>
        </div>
      ))}
      {info.history.length > 0 && (
        <div className="max-h-48 overflow-y-auto rounded-md border divide-y">
          {info.history.map((h, i) => (
            <div key={i} className="p-1.5 text-xs">
              <b>{ACTIVITY_LABEL[h.action] ?? h.action}</b> · {h.staff_name ?? "—"} · {when(h.created_at)}
              {h.note && <div>{h.note}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Under the TeleSales search box: shows the whole story of a searched number. */
export function TeleLookupPanel({ search }: { search: string }) {
  const [phone, setPhone] = useState("");
  useEffect(() => {
    const digits = search.replace(/\D/g, "");
    // only when a number (not a name or address) was typed
    const next = digits.length >= 8 && /^[\d\s+()-]+$/.test(search.trim()) ? digits : "";
    const t = setTimeout(() => setPhone(next), 500);
    return () => clearTimeout(t);
  }, [search]);
  if (!phone) return null;
  return <div className="rounded-lg border-2 border-primary/40 p-3"><Details phone={phone} /></div>;
}

/** On order cards: who has this customer in TeleSales, and take it. */
export function TeleTakeButton({ phone }: { phone: string | null | undefined }) {
  const { isAdmin, permissions } = useAuth();
  const [open, setOpen] = useState(false);
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 10 || !(isAdmin || (permissions as any)?.can_manage_telesales)) return null;
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
      >
        <Headset className="h-3 w-3" /> টেলিসেল
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <DialogHeader><DialogTitle>টেলিসেলস তথ্য</DialogTitle></DialogHeader>
            <Details phone={digits} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
