import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Facebook, Loader2, Search, Upload, UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useTeleTemplate } from "@/hooks/use-tele-template";
import { useIsMobile } from "@/hooks/use-mobile";
import { TELE_ACTION_META, type TeleActionKey, type TeleRow, type TeleTemplateActions } from "@/lib/tele-templates";
import { TelesalesReport } from "@/components/telesales-report";
import { CustomerPager } from "@/components/customers/CustomerPager";
import { LeadImportDialog } from "@/components/LeadImportDialog";
import { SmsComposer, SmsHistoryButton, TeleSmsButton } from "@/components/sms-tools";
import { ActivityBadge, ActivityList } from "@/components/customer-activity";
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

type Row = {
  id: string; phone: string; name: string | null; address: string | null; email: string | null;
  birth_date: string | null; joined_at: string | null; facebook_url: string | null; source: string | null;
  note: string | null; extra: Record<string, string> | null; status: string; assigned_to: string | null;
  staff_name: string | null; is_customer: boolean; orders: number; converted_order_id: string | null;
};

// Same tabs as TeleSales. "view" is the name the database filter understands.
const STATUS_TABS = [
  { key: "all", label: "All", view: "all" },
  { key: "order", label: "Linked Orders", view: "ordered" },
  { key: "pending", label: "Pending", view: "new" },
  { key: "complete", label: "Complete", view: "complete" },
  { key: "hold", label: "Hold", view: "hold" },
];
const ACTIONS: { key: TeleActionKey; view: string }[] = [
  { key: "phone_off", view: "phone_off" },
  { key: "not_received", view: "not_received" },
  { key: "will_take_later", view: "later" },
  { key: "fraud", view: "fraud" },
  { key: "call_back_later", view: "call_back" },
];
const ALL_TABS = [...STATUS_TABS, ...ACTIONS];

const toTeleRow = (r: Row): TeleRow => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  address: r.address,
  status: r.status === "complete" || r.status === "ordered" ? "complete" : r.status === "hold" ? "hold" : "pending",
  last_action: ACTIONS.find((a) => a.view === r.status)?.key ?? null,
  note: r.note,
  assigned_to: r.assigned_to,
  assigned_to_name: r.staff_name,
  order_count: r.orders,
  complaint_count: 0,
  order_id: r.converted_order_id,
});

function LeadHub() {
  const { role } = useAuth();
  const isAdmin = role === "admin" || role === "business_owner";
  const navigate = useNavigate();
  const { desktopTemplate, mobileTemplate } = useTeleTemplate();
  const isMobile = useIsMobile();
  const activeTemplate = isMobile ? mobileTemplate : desktopTemplate;
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(50);
  const [picked, setPicked] = useState<Map<string, { name: string | null; phone: string }>>(new Map());
  const [assignTo, setAssignTo] = useState("");
  const [count, setCount] = useState("100");
  const [importing, setImporting] = useState(false);
  const [sms, setSms] = useState(false);
  const [detail, setDetail] = useState<Row | null>(null);
  const logContact = useLogContact();
  const createTasks = useServerFn(bulkCreateFollowUpTasks);

  useEffect(() => { const t = setTimeout(() => setTerm(search.trim()), 400); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); setPicked(new Map()); }, [term, tab, assignee, size]);

  const unassigned = assignee === "unassigned";
  const view = unassigned ? "unassigned" : ALL_TABS.find((t) => t.key === tab)!.view;
  const staffId = assignee === "all" || unassigned ? null : assignee;
  const fetchList = async (v: string, limit: number, offset: number) => {
    const { data, error } = await db.rpc("leads_list", { _search: term, _view: v, _staff: staffId, _limit: limit, _offset: offset });
    if (error) throw new Error(error.code === "PGRST202" ? "Supabase এ lead-hub.sql রান করা হয়নি" : error.message);
    return data as { total: number; rows: Row[] };
  };
  const list = useQuery({
    queryKey: ["leads", term, view, staffId, page, size],
    placeholderData: (p) => p,
    queryFn: () => fetchList(view, size, (page - 1) * size),
  });
  // tab numbers arrive on their own, so the list never waits for them
  const counts = useQuery({
    queryKey: ["leads", "counts", term, staffId],
    enabled: !unassigned,
    staleTime: 30_000,
    queryFn: async () =>
      Object.fromEntries(await Promise.all(ALL_TABS.map(async (t) => [t.key, (await fetchList(t.view, 0, 0)).total]))) as Record<string, number>,
  });
  const staff = useQuery({
    queryKey: ["assignable-users"],
    queryFn: async () => (await db.rpc("list_assignable_users")).data as { id: string; display_name: string }[] | null,
  });
  const staffList = (staff.data ?? []).map((s) => ({ id: s.id, name: s.display_name }));
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const activity = useActivitySummaries(rows.map((r) => r.phone));
  const reload = () => { void list.refetch(); void counts.refetch(); };
  const allSelected = rows.length > 0 && rows.every((r) => picked.has(r.id));

  const toggle = (r: Row) => {
    const next = new Map(picked);
    if (next.has(r.id)) next.delete(r.id);
    else next.set(r.id, { name: r.name, phone: r.phone });
    setPicked(next);
  };
  const toggleAll = () => {
    const next = new Map(picked);
    rows.forEach((r) => (allSelected ? next.delete(r.id) : next.set(r.id, { name: r.name, phone: r.phone })));
    setPicked(next);
  };
  const pickAll = async () => {
    try {
      const data = await fetchList(view, 5000, 0);
      setPicked(new Map(data.rows.map((r) => [r.id, { name: r.name, phone: r.phone }])));
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const act = async (id: string, status: string | null, note: string | null = null) => {
    const { error } = await db.rpc("lead_action", { _id: id, _status: status, _note: note });
    if (error) return toast.error(error.message);
    reload();
  };
  const contact = (r: Row, action: "call" | "whatsapp") => {
    void logContact(r.phone, action);
    void db.rpc("lead_contact", { _id: r.id, _action: action }).then(({ error }: { error: any }) => {
      if (error) toast.error(`রিপোর্টে গোনা হয়নি: ${error.message}`);
    });
  };
  const moveStatus = async (status: string) => {
    const ids = [...picked.keys()];
    for (let i = 0; i < ids.length; i += 10) {
      const res = await Promise.all(ids.slice(i, i + 10).map((id) => db.rpc("lead_action", { _id: id, _status: status, _note: null })));
      const bad = res.find((r: any) => r.error);
      if (bad) { toast.error(bad.error.message); break; }
    }
    setPicked(new Map());
    reload();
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
  const setOwner = (ids: string[], owner: string | null) =>
    db.from("leads").update({ assigned_to: owner, assigned_at: owner ? new Date().toISOString() : null }).in("id", ids).select("id");
  const assignNext = async () => {
    if (!assignTo) return toast.error("স্টাফ বাছুন");
    const { data, error } = await db.rpc("leads_assign_next", { _count: Number(count) || 0, _staff: assignTo, _view: "all", _search: term });
    if (error) return toast.error(error.message);
    toast.success(`${data} টি এসাইন হয়েছে`);
    reload();
  };
  const makeTasks = async (owner: string) => {
    const title = window.prompt("টাস্কের শিরোনাম", "লিড ফলো-আপ");
    if (!title) return;
    const all = [...picked.values()];
    try {
      let n = 0;
      for (let i = 0; i < all.length; i += 500) {
        n += (await createTasks({ data: { title, assigned_to: owner, customers: all.slice(i, i + 500) } })).created;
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

  const staffMenu = (label: string, onPick: (id: string) => void, extra?: React.ReactNode) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline"><UserCog className="h-3.5 w-3.5" /> {label}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56 max-h-72 overflow-y-auto">
        <DropdownMenuLabel className="text-xs">{label}: {picked.size}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {staffList.map((s) => <DropdownMenuItem key={s.id} onClick={() => onPick(s.id)}>{s.name}</DropdownMenuItem>)}
        {extra}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Lead Hub</h1>
          <p className="text-sm text-muted-foreground">Manage assigned leads, calls, and order conversions.</p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <select className="h-9 rounded-md border bg-background px-2 text-sm" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
              <option value="">স্টাফ বাছুন</option>
              {staffList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <Input className="h-9 w-20" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
            <Button size="sm" variant="outline" onClick={assignNext}>টি এসাইন</Button>
            <Button size="sm" variant="outline" onClick={() => navigate({ to: "/sms" })}>টেমপ্লেট</Button>
            <Button size="sm" onClick={() => setImporting(true)}><Upload className="h-4 w-4 mr-1" /> ইম্পোর্ট</Button>
          </div>
        )}
      </div>

      {picked.size > 0 && (
        <div className="sticky top-0 z-40 -mx-4 sm:-mx-6 px-4 sm:px-6 py-2 bg-background/95 backdrop-blur border-y shadow-sm flex items-center gap-2 flex-wrap text-sm">
          <span className="font-medium">{picked.size} selected</span>
          <span className="text-muted-foreground">— move to:</span>
          <Button size="sm" variant="outline" onClick={() => moveStatus("new")}>Pending</Button>
          <Button size="sm" variant="outline" onClick={() => moveStatus("complete")}>Complete</Button>
          <Button size="sm" variant="outline" onClick={() => moveStatus("hold")}>Hold</Button>
          {isAdmin && (
            <>
              <span className="ml-2 text-muted-foreground">reassign to:</span>
              {staffMenu("Reassign", (id) => void overPicked((ids) => setOwner(ids, id), "টি এসাইন হয়েছে"), (
                <DropdownMenuItem onClick={() => void overPicked((ids) => setOwner(ids, null), "টি আনএসাইন হয়েছে")}>Unassign</DropdownMenuItem>
              ))}
              {staffMenu("টাস্ক দিন", (id) => void makeTasks(id))}
              <Button size="sm" variant="outline" onClick={() => setSms(true)}>SMS</Button>
              <Button size="sm" variant="destructive" onClick={remove}>মুছুন</Button>
            </>
          )}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setPicked(new Map())}>Clear</Button>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-3 pb-3">
          <Tabs value={unassigned ? "all" : tab} onValueChange={(v) => { setTab(v); if (unassigned) setAssignee("all"); }} className="w-full overflow-x-auto">
            <TabsList className="h-auto flex-wrap justify-start">
              {STATUS_TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key}>{t.label} ({counts.data?.[t.key] ?? "…"})</TabsTrigger>
              ))}
              {ACTIONS.map(({ key }) => {
                const M = TELE_ACTION_META[key];
                return (
                  <TabsTrigger key={key} value={key}>
                    <M.icon className={`h-3.5 w-3.5 mr-1 ${M.cls}`} />
                    {M.label} ({counts.data?.[key] ?? "…"})
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
          <div className="flex-1 flex flex-wrap items-center gap-2 sm:justify-end">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name / phone / address" className="pl-8" />
            </div>
            {isAdmin && (
              <Select value={assignee} onValueChange={setAssignee}>
                <SelectTrigger className="w-[180px]"><SelectValue placeholder="Assignee" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All assignees</SelectItem>
                  <SelectItem value="unassigned">Unassigned</SelectItem>
                  {staffList.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Select value={String(size)} onValueChange={(v) => setSize(Number(v))}>
              <SelectTrigger className="w-[110px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[20, 50, 100, 250, 500].map((n) => <SelectItem key={n} value={String(n)}>{n} / page</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {list.isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading…</div>
          ) : list.error ? (
            <p className="text-sm text-destructive text-center py-12">{(list.error as Error).message}</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-12">No leads in this tab.</p>
          ) : (
            <div className="p-3 sm:p-4">
              <div className="flex flex-wrap items-center gap-2 px-1 pb-2 text-xs text-muted-foreground">
                <Checkbox checked={allSelected} onCheckedChange={toggleAll} />
                <span>Select page ({rows.length}) · {total.toLocaleString("en-IN")} total</span>
                {isAdmin && <button type="button" className="underline" onClick={pickAll}>সব সিলেক্ট (সর্বোচ্চ ৫০০০)</button>}
                <span className="ml-auto">Layout: <span className="font-medium text-foreground">{activeTemplate.name}</span></span>
              </div>
              <div className={isMobile ? "space-y-2 overflow-x-hidden" : activeTemplate.id === "tele-table-classic" ? "rounded-md border overflow-hidden" : "space-y-2"}>
                {rows.map((r) => {
                  const actions: TeleTemplateActions = {
                    toggleOne: () => toggle(r),
                    onAction: (id, action) => void act(id, ACTIONS.find((a) => a.key === action)!.view),
                    onOpenDetail: () => setDetail(r),
                    onOpenComplaints: () => setDetail(r),
                    onOpenReviews: () => setDetail(r),
                    onSaveNote: async (id, note) => { await act(id, null, note); },
                    onReassign: async (id, owner) => {
                      if (!isAdmin) return void toast.error("শুধু অ্যাডমিন রিএসাইন করতে পারেন");
                      const { error } = await setOwner([id], owner);
                      if (error) return void toast.error(error.message);
                      reload();
                    },
                  };
                  const fb = r.facebook_url && /facebook|fb\.|m\.me/i.test(r.facebook_url)
                    ? r.facebook_url.startsWith("http") ? r.facebook_url : `https://${r.facebook_url}` : null;
                  return (
                    <div
                      key={r.id}
                      onClickCapture={(e) => {
                        const href = (e.target as Element).closest("a")?.getAttribute("href") ?? "";
                        if (href.startsWith("tel:")) contact(r, "call");
                        else if (href.startsWith("https://wa.me/")) contact(r, "whatsapp");
                        else if (href.startsWith("/orders/new")) {
                          // a lead is not a TeleSales assignment, so open the order form without that link
                          e.preventDefault();
                          void db.rpc("lead_order_start", { _id: r.id }).then(({ error }: { error: any }) => { if (error) toast.error(error.message); });
                          void navigate({ to: "/orders/new", search: { name: r.name ?? "", phone: r.phone, address: r.address ?? "", source: "leadhub" } });
                        }
                      }}
                    >
                      {activeTemplate.render({ row: toTeleRow(r), isSelected: picked.has(r.id), staff: staffList, actions })}
                      <div className="mt-1 mb-1 flex flex-wrap items-center gap-2 px-1">
                        <Badge variant={r.is_customer ? "default" : "outline"}>{r.is_customer ? `কাস্টমার · ${r.orders}` : "লিড"}</Badge>
                        <TeleSmsButton phone={r.phone} name={r.name} />
                        <SmsHistoryButton phone={r.phone} />
                        {fb && <a href={fb} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline"><Facebook className="h-3.5 w-3.5" /> Profile</a>}
                        <ActivityBadge phone={r.phone} name={r.name} summary={activity?.[activityKey(r.phone)]} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="pt-3 flex justify-end">
                <CustomerPager page={page} totalPages={Math.max(1, Math.ceil(total / size))} onChange={setPage} />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {detail && (
        <Dialog open onOpenChange={() => setDetail(null)}>
          <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{detail.name || detail.phone}</DialogTitle></DialogHeader>
            <div className="text-sm space-y-1">
              <div className="font-mono">{detail.phone}</div>
              {[detail.address, detail.email, detail.birth_date && `জন্ম: ${new Date(detail.birth_date).toLocaleDateString()}`,
                detail.joined_at && `যোগ: ${new Date(detail.joined_at).toLocaleDateString()}`, detail.source && `সোর্স: ${detail.source}`,
                detail.facebook_url, ...Object.entries(detail.extra ?? {}).map(([k, v]) => `${k}: ${v}`)]
                .filter(Boolean).map((x, i) => <div key={i} className="break-words">{x}</div>)}
              <div className="flex gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={() => { void act(detail.id, "interested"); setDetail(null); }}>আগ্রহী</Button>
                <Button size="sm" variant="outline" onClick={() => { void act(detail.id, "not_interested"); setDetail(null); }}>আগ্রহী না</Button>
              </div>
            </div>
            <ActivityList phone={detail.phone} />
          </DialogContent>
        </Dialog>
      )}
      {importing && <LeadImportDialog onClose={() => setImporting(false)} onDone={reload} />}
      {sms && <SmsComposer title="লিডদের SMS" load={async () => [...picked.values()]} onClose={() => setSms(false)} />}
    </div>
  );
}
