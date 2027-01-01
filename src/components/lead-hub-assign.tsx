import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
type Person = { name?: string | null; phone?: string | null; address?: string | null };

export function LeadHubAssign({ customers, onDone }: { customers: () => Person[]; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [owner, setOwner] = useState("");
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const staff = useQuery({
    queryKey: ["assignable-users"],
    enabled: open,
    queryFn: async () => (await db.rpc("list_assignable_users")).data as { id: string; display_name: string }[] | null,
  });

  const submit = async () => {
    const rows = customers().filter((c) => c.phone?.trim())
      .map((c) => ({ name: c.name ?? "", phone: c.phone, address: c.address ?? "" }));
    if (!rows.length) return void toast.error("সঠিক ফোন নম্বর নেই");
    setBusy(true);
    let done = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const { data, error } = await db.rpc("leadhub_assign", { _rows: rows.slice(i, i + 500), _staff: owner || null });
      if (error) {
        setBusy(false);
        return void toast.error(`${error.message} (${done} টি হয়েছে)`);
      }
      done += Number(data) || 0;
    }
    setBusy(false);
    setOpen(false);
    void queryClient.invalidateQueries({ queryKey: ["leads"] });
    void queryClient.invalidateQueries({ queryKey: ["customer-activity"] });
    toast.success(`Lead Hub: ${done} টি এসাইন হয়েছে`);
    onDone?.();
  };

  return (
    <>
      <Button type="button" size="sm" variant="outline" className="text-foreground" onClick={() => setOpen(true)}>
        <UserPlus className="h-4 w-4" /> Lead Hub
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Lead Hub-এ এসাইন</DialogTitle></DialogHeader>
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">নিজে নিন</option>
            {(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
          </select>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={submit} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Assign</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
