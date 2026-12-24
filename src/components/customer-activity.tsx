import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ACTIVITY_LABEL, activityKey, fetchActivity, type ActivitySummary } from "@/lib/customer-activity";

function ago(iso: string) {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "এইমাত্র";
  if (min < 60) return `${min} মিনিট আগে`;
  if (min < 1440) return `${Math.floor(min / 60)} ঘণ্টা আগে`;
  return `${Math.floor(min / 1440)} দিন আগে`;
}

export function ActivityList({ phone }: { phone: string }) {
  const q = useQuery({
    queryKey: ["customer-activity", "list", activityKey(phone)],
    queryFn: () => fetchActivity(phone),
  });
  if (q.isLoading) return <Loader2 className="h-5 w-5 animate-spin mx-auto my-4" />;
  if (q.error) return <p className="text-sm text-destructive">{(q.error as Error).message}</p>;
  if (!q.data?.length) return <p className="text-xs text-muted-foreground">কোনো লগ নেই।</p>;
  return (
    <div className="space-y-1.5">
      {q.data.map((l) => (
        <div key={l.id} className="text-xs border rounded-md p-2">
          <div className="flex justify-between gap-2">
            <b>{ACTIVITY_LABEL[l.action] ?? l.action}</b>
            <span className="text-muted-foreground">{l.staff_name ?? "—"} · {new Date(l.created_at).toLocaleString()}</span>
          </div>
          {l.note && <div className="mt-0.5 break-words">{l.note}</div>}
        </div>
      ))}
    </div>
  );
}

/** Small "last contact" tag; click to see the full history. */
export function ActivityBadge({ phone, name, summary }: { phone: string; name: string | null; summary?: ActivitySummary }) {
  const [open, setOpen] = useState(false);
  if (!summary) return null;
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className="mt-1 inline-flex items-center gap-1 rounded-full border bg-muted px-2 py-0.5 text-[11px] text-left"
      >
        <History className="h-3 w-3 shrink-0" />
        {ACTIVITY_LABEL[summary.action] ?? summary.action} · {summary.staff_name ?? "—"} · {ago(summary.created_at)} · মোট {summary.total}
      </button>
      {(!!summary.calls || !!summary.whatsapps) && (
        <div className="text-[11px] text-muted-foreground pl-1">
          {!!summary.calls && `কল ${summary.calls} বার`}
          {!!summary.calls && !!summary.whatsapps && " · "}
          {!!summary.whatsapps && `WhatsApp ${summary.whatsapps} বার`}
        </div>
      )}
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{name || phone} এর কল হিস্ট্রি</DialogTitle></DialogHeader>
            <ActivityList phone={phone} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
