import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { downloadDemo, readLeadFile, type Lead } from "@/lib/lead-import";

export function LeadImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [parsed, setParsed] = useState<{ leads: Lead[]; bad: number } | null>(null);
  const [source, setSource] = useState("Facebook Ads");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState("");

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy("ফাইল পড়া হচ্ছে…");
    setResult("");
    try {
      setParsed(await readLeadFile(file));
    } catch (e: any) {
      toast.error(e.message ?? "ফাইল পড়া গেল না");
    } finally {
      setBusy("");
    }
  };

  const run = async () => {
    if (!parsed) return;
    let added = 0, updated = 0, done = 0;
    try {
      for (let i = 0; i < parsed.leads.length; i += 1000) {
        setBusy(`ইম্পোর্ট হচ্ছে ${done} / ${parsed.leads.length}`);
        const rows = parsed.leads.slice(i, i + 1000).map((l) => ({ ...l, source: l.source || source }));
        const { data, error } = await (supabase as any).rpc("leads_import", { _rows: rows });
        if (error) throw new Error(error.message);
        added += data.added; updated += data.updated; done += rows.length;
      }
      setResult(`শেষ: নতুন ${added}, আগে থেকে ছিল ${updated}`);
      setParsed(null);
    } catch (e: any) {
      setResult(`থেমে গেছে (${done} টি হয়েছে): ${e.message}। একই ফাইল আবার দিলে ডুপ্লিকেট হবে না।`);
    } finally {
      setBusy("");
      onDone();
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>লিড ইম্পোর্ট</DialogTitle></DialogHeader>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          ডেমো:
          {(["csv", "xlsx", "pdf"] as const).map((k) => (
            <Button key={k} size="sm" variant="outline" onClick={() => downloadDemo(k)}>{k === "xlsx" ? "Excel" : k.toUpperCase()}</Button>
          ))}
        </div>
        <Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="সোর্স (যেমন Facebook Ads)" />
        <Input type="file" accept=".csv,.xlsx,.xls,.pdf" disabled={!!busy} onChange={(e) => pick(e.target.files?.[0])} />
        <p className="text-xs text-muted-foreground">
          Google Sheet থেকে: File → Download → Excel। শুধু ফোন নম্বরটা থাকলেই চলবে। PDF এর চেয়ে Excel বা CSV নির্ভরযোগ্য।
        </p>
        {parsed && (
          <div className="space-y-2 text-sm">
            <p><b>{parsed.leads.length}</b> টি ঠিক আছে · {parsed.bad} টিতে সঠিক ফোন নেই (বাদ যাবে)</p>
            <div className="max-h-40 overflow-y-auto rounded border divide-y text-xs">
              {parsed.leads.slice(0, 20).map((l, i) => (
                <div key={i} className="p-1">{[l.name, l.phone, l.address, l.email, l.birth_date, l.facebook_url].filter(Boolean).join(" · ")}</div>
              ))}
            </div>
          </div>
        )}
        {busy && <p className="flex items-center text-sm"><Loader2 className="h-4 w-4 animate-spin mr-2" />{busy}</p>}
        {result && <p className="text-sm font-medium">{result}</p>}
        <Button onClick={run} disabled={!!busy || !parsed?.leads.length}>ইম্পোর্ট করুন</Button>
      </DialogContent>
    </Dialog>
  );
}
