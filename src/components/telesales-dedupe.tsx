import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CopyX, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { previewDuplicates, removeDuplicates } from "@/lib/telesales-dedupe.functions";

type Preview = Awaited<ReturnType<typeof previewDuplicates>>;

export function DuplicateCleaner({ staff, onDone }: {
  staff: { id: string; name: string }[]; onDone: () => void;
}) {
  const previewFn = useServerFn(previewDuplicates);
  const removeFn = useServerFn(removeDuplicates);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [data, setData] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const nameOf = (id: string) => staff.find((s) => s.id === id)?.name ?? "Staff";

  const check = async (value: string) => {
    setTarget(value);
    setData(null);
    setLoading(true);
    try {
      setData(await previewFn({ data: { target: value } }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  };

  const run = async () => {
    setBusy(true);
    let done = 0;
    try {
      for (;;) {
        const res = await removeFn({ data: { target } });
        done += res.count;
        if (!res.remaining || !res.count) break;
      }
      if (done) toast.success(`${done} টি টেলিসেলস থেকে মুছে ফেলা হয়েছে`);
      else toast.error("কিছু মুছা যায়নি।");
      setOpen(false);
    } catch (e) {
      toast.error(`${e instanceof Error ? e.message : "Failed"} (${done} টি মুছে গেছে)`);
    } finally {
      setBusy(false);
      onDone();
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => { setTarget(""); setData(null); setOpen(true); }}>
        <CopyX className="h-4 w-4 mr-1" /> ডুপ্লিকেট / ব্লক মুছুন
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent className="max-w-md">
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
          {data && data.extra === 0 && <p className="text-sm text-muted-foreground py-4">মুছার মতো কিছু নেই।</p>}
          {data && data.extra > 0 && (
            <div className="space-y-3 text-sm">
              {target === "unassigned" ? (
                <p>স্টাফ ছাড়া পড়ে থাকা <b>{data.extra} টি</b> মুছে যাবে, ডুপ্লিকেট না হলেও। স্টাফ ছাড়া Import করা নতুন ডাটাও এর মধ্যে থাকবে।</p>
              ) : target === "blocked" ? (
                <p>{data.customers} জন ব্লক কাস্টমারের <b>{data.extra} টি এসাইন</b> মুছে যাবে। অর্ডার হওয়া কোনোটা মুছবে না।</p>
              ) : (
                <p>{data.customers} জন কাস্টমারের <b>{data.extra} টি ডুপ্লিকেট</b> মুছে যাবে। অর্ডার হওয়া কোনোটা মুছবে না।</p>
              )}
              <p className="text-destructive">
                মুছে ফেললে ফেরত আনা যাবে না।
                {data.worked > 0 && ` ${data.worked} টির কল হিস্ট্রি ও নোটও মুছে যাবে, রিপোর্টে ওই সংখ্যা কমবে।`}
              </p>
              {(target === "all" || target === "blocked") && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-medium">
                  {data.staff.map((x) => <span key={x.id}>{nameOf(x.id)}: {x.extra}</span>)}
                </div>
              )}
              {data.sample.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded border divide-y">
                  {data.sample.map((c) => (
                    <div key={c.key} className="flex justify-between gap-2 px-2 py-1">
                      <span className="truncate">{c.name || "—"} · {c.phone}</span>
                      <span className="shrink-0">{c.extra} টি</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>বাতিল</Button>
            {!!data?.extra && (
              <Button variant="destructive" onClick={run} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                {data.extra} টি মুছুন
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
