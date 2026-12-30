import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Facebook, MessageCircle, Phone, ShoppingCart, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { CustomerPager } from "@/components/customers/CustomerPager";
import { TelesalesReport } from "@/components/telesales-report";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LeadImportDialog } from "@/components/LeadImportDialog";
import { SmsComposer, SmsHistoryButton, TeleSmsButton } from "@/components/sms-tools";
import { ActivityBadge } from "@/components/customer-activity";
import { activityKey, useActivitySummaries, useLogContact } from "@/lib/customer-activity";
import { bulkCreateFollowUpTasks } from "@/lib/customers.functions";

export const Route = createFileRoute("/_app/leads")({
  head: () => ({ meta: [{ title: "Lead Hub — OMS" }] }),
  component: LeadPage,
});

function LeadPage() {
  return (
    <Tabs defaultValue="board">
      <TabsList>
        <TabsTrigger value="board">Workboard</TabsTrigger>
        <TabsTrigger value="report">Report</TabsTrigger>
      </TabsList>
      <TabsContent value="board" className="mt-4"><LeadHub /></TabsContent>
      <TabsContent value="report" className="mt-4"><TelesalesReport lead /></TabsContent>
    </Tabs>
  );
}

const db = supabase as any;
const STATUS: Record<string, string> = {
  new: "নতুন", not_received: "ধরেনি", phone_off: "ফোন বন্ধ", later: "পরে নেবে",
  interested: "আগ্রহী", not_interested: "আগ্রহী না", complete: "Complete", hold: "Hold",
  fraud: "Fraud", call_back: "Call Back", ordered: "অর্ডার করেছে",
};
const field = "h-9 rounded-md border bg-background px-2 text-sm";

type Row = {
  id: string; phone: string; name: string | null; address: string | null; email: string | null;
  birth_date: string | null; joined_at: string | null; facebook_url: string | null; source: string | null;
  note: string | null; extra: Record<string, string> | null; status: string; assigned_to: string | null;
  staff_name: string | null; is_customer: boolean; orders: number;
};

function LeadHub() {
  const { role } = useAuth();
  const isAdmin = role === "admin" || role === "business_owner";
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [view, setView] = useState("all");
  const [staffId, setStaffId] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(50);
  const [picked, setPicked] = useState<Map<string, { name: string | null; phone: string }>>(new Map());
  const [assignTo, setAssignTo] = useState("");
  const [count, setCount] = useState("100");
  const [importing, setImporting] = useState(false);
  const [sms, setSms] = useState(false);
  const logContact = useLogContact();
  const createTasks = useServerFn(bulkCreateFollowUpTasks);

  useEffect(() => { const t = setTimeout(() => setTerm(search.trim()), 400); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); setPicked(new Map()); }, [term, view, staffId, size]);

  const args = { _search: term, _view: view, _staff: staffId || null };
  const list = useQuery({
    queryKey: ["leads", args, page, size],
    placeholderData: (p) => p,
    queryFn: async () => {
      const { data, error } = await db.rpc("leads_list", { ...args, _limit: size, _offset: (page - 1) * size });
      if (error) throw new Error(error.code === "PGRST202" ? "Supabase এ lead-hub.sql রান করা হয়নি" : error.message);
      return data as { total: number; rows: Row[] };
    },
  });
  const staff = useQuery({
    queryKey: ["assignable-users"],
    enabled: isAdmin,
    queryFn: async () => (await db.rpc("list_assignable_users")).data as { id: string; display_name: string }[] | null,
  });
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const activity = useActivitySummaries(rows.map((r) => r.phone));
  const reload = () => { void list.refetch(); };

  const toggle = (r: Row) => {
    const next = new Map(picked);
    if (next.has(r.id)) next.delete(r.id);
    else next.set(r.id, { name: r.name, phone: r.phone });
    setPicked(next);
  };
  const pickAll = async () => {
    const { data, error } = await db.rpc("leads_list", { ...args, _limit: 5000, _offset: 0 });
    if (error) return toast.error(error.message);
    setPicked(new Map((data.rows as Row[]).map((r) => [r.id, { name: r.name, phone: r.phone }])));
  };

  // run a change over the marked leads, 200 at a time
  const overPicked = async (run: (ids: string[]) => PromiseLike<{ error: any; data: any[] | null }>, done: string) => {
    const ids = [...picked.keys()];
    let n = 0;
    for (let i = 0; i < ids.length; i += 200) {
      const { error, data } = await run(ids.slice(i, i + 200));
      if (error) return toast.error(`${error.message} (${n} টি হয়েছে)`);
      n += data?.length ?? 0;
    }
    toast.success(`${n} ${done}`);
    setPicked(new Map());
    reload();
  };

  const assignPicked = () => {
    if (!assignTo) return toast.error("স্টাফ বাছুন");
    void overPicked((ids) => db.from("leads").update({ assigned_to: assignTo, assigned_at: new Date().toISOString() }).in("id", ids).select("id"), "টি এসাইন হয়েছে");
  };
  const assignNext = async () => {
    if (!assignTo) return toast.error("স্টাফ বাছুন");
    const { data, error } = await db.rpc("leads_assign_next", { _count: Number(count) || 0, _staff: assignTo, _view: view, _search: term });
    if (error) return toast.error(error.message);
    toast.success(`${data} টি এসাইন হয়েছে`);
    reload();
  };
  const makeTasks = async () => {
    if (!assignTo) return toast.error("স্টাফ বাছুন");
    const title = window.prompt("টাস্কের শিরোনাম", "লিড ফলো-আপ");
    if (!title) return;
    const all = [...picked.values()];
    try {
      let n = 0;
      for (let i = 0; i < all.length; i += 500) {
        n += (await createTasks({ data: { title, assigned_to: assignTo, customers: all.slice(i, i + 500) } })).created;
      }
      toast.success(`${n} টি টাস্ক তৈরি হয়েছে`);
      setPicked(new Map());
    } catch (e: any) {
      toast.error(e.message);
    }
  };
  const remove = () => {
    if (!window.confirm(`${picked.size} টি লিড স্থায়ীভাবে মুছবেন?`)) return;
    void overPicked((ids) => db.from("leads").delete().in("id", ids).select("id"), "টি মুছে ফেলা হয়েছে");
  };
  const contact = (r: Row, action: "call" | "whatsapp") => {
    void logContact(r.phone, action);
    void db.rpc("lead_contact", { _id: r.id, _action: action }).then(({ error }: { error: any }) => {
      if (error) toast.error(`রিপোর্টে গোনা হয়নি: ${error.message}`);
    });
  };
  const act = async (r: Row, status: string | null, note: string | null = null) => {
    const { error } = await db.rpc("lead_action", { _id: r.id, _status: status, _note: note });
    if (error) return toast.error(error.message);
    reload();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Lead Hub</h1>
          <p className="text-sm text-muted-foreground">বিজ্ঞাপন থেকে আনা লিড · মোট {total}</p>
        </div>
        {isAdmin && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => navigate({ to: "/sms" })}>টেমপ্লেট</Button>
            <Button size="sm" onClick={() => setImporting(true)}><Upload className="h-4 w-4 mr-1" /> ইম্পোর্ট</Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Input className="h-9 w-56" placeholder="নাম / ফোন / ঠিকানা" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={field} value={view} onChange={(e) => setView(e.target.value)}>
          <option value="all">সব লিড</option>
          <option value="lead">এখনো কাস্টমার নয়</option>
          <option value="customer">আগে থেকে কাস্টমার</option>
          {isAdmin && <option value="unassigned">এসাইন হয়নি</option>}
          {isAdmin && <option value="assigned">এসাইন হয়েছে</option>}
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {isAdmin && (
          <select className={field} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">সব স্টাফ</option>
            {(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
          </select>
        )}
        <select className={field} value={size} onChange={(e) => setSize(Number(e.target.value))}>
          {[50, 100, 250, 500].map((n) => <option key={n} value={n}>{n} / পেইজ</option>)}
        </select>
      </div>

      {isAdmin && (
        <Card><CardContent className="flex flex-wrap items-center gap-2 p-3 text-sm">
          <select className={field} value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
            <option value="">স্টাফ বাছুন</option>
            {(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
          </select>
          <Input className="h-9 w-24" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
          <Button size="sm" variant="outline" onClick={assignNext}>টি নতুন এসাইন করুন</Button>
          <Button size="sm" variant="ghost" onClick={pickAll}>ফিল্টারের সব সিলেক্ট (সর্বোচ্চ ৫০০০)</Button>
          {picked.size > 0 && (
            <>
              <b>{picked.size} টি মার্ক করা</b>
              <Button size="sm" onClick={assignPicked}>টেলিসেলে এসাইন</Button>
              <Button size="sm" variant="outline" onClick={makeTasks}>টাস্ক দিন</Button>
              <Button size="sm" variant="outline" onClick={() => setSms(true)}>SMS</Button>
              <Button size="sm" variant="destructive" onClick={remove}>মুছুন</Button>
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Map())}>বাতিল</Button>
            </>
          )}
        </CardContent></Card>
      )}

      {list.error && <p className="text-sm text-destructive">{(list.error as Error).message}</p>}
      {!list.isLoading && !rows.length && !list.error && <p className="py-8 text-center text-muted-foreground">কোনো লিড নেই।</p>}

      <div className="grid gap-2 md:grid-cols-2">
        {rows.map((r) => (
          <Card key={r.id}><CardContent className="space-y-1 p-3 text-sm">
            <div className="flex items-start gap-2">
              {isAdmin && <input type="checkbox" className="mt-1" checked={picked.has(r.id)} onChange={() => toggle(r)} />}
              <div className="flex-1">
                <b>{r.name || "নাম নেই"}</b>{" "}
                <Badge variant={r.is_customer ? "default" : "outline"}>{r.is_customer ? `কাস্টমার · ${r.orders} অর্ডার` : "লিড"}</Badge>{" "}
                <Badge variant="secondary">{STATUS[r.status] ?? r.status}</Badge>
              </div>
            </div>
            <div className="font-mono">{r.phone}</div>
            {r.address && <div>{r.address}</div>}
            <div className="text-xs text-muted-foreground">
              {[r.email, r.birth_date && `জন্ম ${new Date(r.birth_date).toLocaleDateString()}`,
                r.joined_at && `যোগ ${new Date(r.joined_at).toLocaleDateString()}`, r.source, r.staff_name,
                ...Object.entries(r.extra ?? {}).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(" · ")}
            </div>
            {r.note && <div className="text-xs">নোট: {r.note}</div>}
            <div className="flex flex-wrap items-center gap-1 pt-1">
              <Button size="sm" variant="outline" asChild>
                <a href={`tel:${r.phone}`} onClick={() => contact(r, "call")}><Phone className="h-4 w-4" /></a>
              </Button>
              <Button size="sm" variant="outline" asChild>
                <a href={`https://wa.me/88${r.phone}`} target="_blank" rel="noreferrer" onClick={() => contact(r, "whatsapp")}><MessageCircle className="h-4 w-4" /></a>
              </Button>
              {r.facebook_url && /^https?:\/\/|^(www\.)?(facebook|fb|m\.me)/i.test(r.facebook_url) && (
                <Button size="sm" variant="outline" asChild>
                  <a href={r.facebook_url.startsWith("http") ? r.facebook_url : `https://${r.facebook_url}`} target="_blank" rel="noreferrer"><Facebook className="h-4 w-4" /></a>
                </Button>
              )}
              <TeleSmsButton phone={r.phone} name={r.name} />
              <SmsHistoryButton phone={r.phone} />
              <Button size="sm" onClick={() => navigate({ to: "/orders/new", search: { name: r.name ?? "", phone: r.phone, address: r.address ?? "", source: "telesales" } })}>
                <ShoppingCart className="h-4 w-4 mr-1" /> অর্ডার
              </Button>
            </div>
            <div className="flex flex-wrap gap-1">
              {["not_received", "phone_off", "later", "call_back", "complete", "hold", "fraud", "interested", "not_interested"].map((k) => (
                <Button key={k} size="sm" variant={r.status === k ? "default" : "outline"} className="h-7 text-xs" onClick={() => act(r, k)}>{STATUS[k]}</Button>
              ))}
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { const n = window.prompt("নোট", r.note ?? ""); if (n !== null) void act(r, null, n); }}>নোট</Button>
            </div>
            <ActivityBadge phone={r.phone} name={r.name} summary={activity?.[activityKey(r.phone)]} />
          </CardContent></Card>
        ))}
      </div>

      <CustomerPager page={page} totalPages={Math.max(1, Math.ceil(total / size))} onChange={setPage} />
      {importing && <LeadImportDialog onClose={() => setImporting(false)} onDone={reload} />}
      {sms && <SmsComposer title="লিডদের SMS" load={async () => [...picked.values()]} onClose={() => setSms(false)} />}
    </div>
  );
}
