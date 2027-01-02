import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { addMyCustomer } from "@/lib/add-customer.functions";

const empty = { name: "", phone: "", address: "" };

export function AddCustomerButton({ target }: { target: "telesales" | "lead" }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const add = useServerFn(addMyCustomer);
  const qc = useQueryClient();
  const label = target === "lead" ? "নতুন লিড" : "নতুন কাস্টমার";

  async function save() {
    setSaving(true);
    try {
      await add({ data: { target, ...form } });
      toast.success("যোগ হয়েছে এবং আপনার নামে এসাইন হয়েছে");
      for (const key of ["leads", "telesales-list", "telesales-counts"]) void qc.invalidateQueries({ queryKey: [key] });
      window.dispatchEvent(new Event("customers:refresh"));
      setForm(empty);
      setOpen(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}><UserPlus className="h-4 w-4 mr-1" /> {label}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{label} যোগ করুন</DialogTitle></DialogHeader>
          <Input placeholder="নাম" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input placeholder="মোবাইল নম্বর (01XXXXXXXXX)" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <Input placeholder="ঠিকানা (ঐচ্ছিক)" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <Button disabled={saving || !form.name.trim() || !form.phone.trim()} onClick={() => void save()}>
            {saving ? "সেভ হচ্ছে…" : "সেভ করুন"}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
