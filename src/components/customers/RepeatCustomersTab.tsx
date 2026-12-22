import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import {
  Search, Crown, Send, Loader2, Download, X, Repeat, MessageCircle, PhoneCall, ListChecks,
} from "lucide-react";
import { MemberBadge } from "@/components/MemberBadge";
import { type CustomerStat, bulkCreateFollowUpTasks, listFollowUpAssignees } from "@/lib/customers.functions";
import { sendBulkCustomerSms } from "@/lib/sms.functions";
import { sendBulkWhatsapp, getWhatsappSettings } from "@/lib/marketing.functions";
import { listTelesalesStaff, assignSystemCustomersToTelesales } from "@/lib/telesales.functions";
import { ExportMenu } from "@/components/ExportMenu";
import { CustomerProfileDialog } from "@/components/customers/CustomerProfileDialog";
import { CustomerTagPicker, TagBadges } from "@/components/customers/CustomerTagPicker";
import { CUSTOMER_TAGS, TAG_LABEL, type CustomerTag } from "@/lib/tags.functions";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAllCustomers } from "@/hooks/use-all-customers";
import { LoadStatus } from "@/components/customers/LoadStatus";
import { inBatches, sumBy } from "@/lib/fetch-all";
import { PAGE_SIZES, DATE_LABEL, rangeFor, type DatePreset } from "./shared";

type Staff = { id: string; name: string };
type Assignee = { id: string; display_name: string; email: string | null; role: string };

export function RepeatCustomersTab() {
  const source = useAllCustomers();
  const rows = source.rows;
  const sendSms = useServerFn(sendBulkCustomerSms);
  const sendWa = useServerFn(sendBulkWhatsapp);
  const fetchWaSettings = useServerFn(getWhatsappSettings);
  const fetchTeleStaff = useServerFn(listTelesalesStaff);
  const assignTele = useServerFn(assignSystemCustomersToTelesales);
  const fetchAssignees = useServerFn(listFollowUpAssignees);
  const createTasks = useServerFn(bulkCreateFollowUpTasks);

  const loading = source.loading && source.rows.length === 0;
  const [waConfigured, setWaConfigured] = useState<boolean | null>(null);
  const [teleStaff, setTeleStaff] = useState<Staff[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);

  // Filters
  const [q, setQ] = useState("");
  const [minOrders, setMinOrders] = useState<number>(2);
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [productFilter, setProductFilter] = useState<string>("all");
  const [productSearch, setProductSearch] = useState("");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [discountFilter, setDiscountFilter] = useState<string>("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [vipOnly, setVipOnly] = useState(false);

  // Pagination
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  // Selection
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [profilePhone, setProfilePhone] = useState<string | null>(null);

  // Dialogs
  const [smsOpen, setSmsOpen] = useState(false);
  const [smsMsg, setSmsMsg] = useState("");
  const [smsSending, setSmsSending] = useState(false);

  const [waOpen, setWaOpen] = useState(false);
  const [waMsg, setWaMsg] = useState("");
  const [waSending, setWaSending] = useState(false);

  const [teleOpen, setTeleOpen] = useState(false);
  const [teleAssignee, setTeleAssignee] = useState<string>("");
  const [teleSaving, setTeleSaving] = useState(false);

  const [taskOpen, setTaskOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("Follow up with repeat customer");
  const [taskDesc, setTaskDesc] = useState("");
  const [taskAssignee, setTaskAssignee] = useState<string>("");
  const [taskSaving, setTaskSaving] = useState(false);

  const load = source.reload;

  useEffect(() => {
    fetchWaSettings()
      .then((s: any) => setWaConfigured(!!(s?.enabled && s?.api_url && s?.api_token)))
      .catch(() => setWaConfigured(false));
    fetchTeleStaff().then((s: any) => setTeleStaff(s ?? [])).catch(() => {});
    fetchAssignees().then((a: any) => setAssignees(a ?? [])).catch(() => {});
  }, []);

  const repeatRows = useMemo(() => rows.filter((r) => Number(r.total_orders) >= 2), [rows]);

  const allSources = useMemo(() => {
    const s = new Set<string>();
    repeatRows.forEach((r) => r.sources.forEach((x) => s.add(x)));
    return Array.from(s).sort();
  }, [repeatRows]);

  const allProducts = useMemo(() => {
    const s = new Set<string>();
    repeatRows.forEach((r) => r.products.forEach((x) => s.add(x)));
    return Array.from(s).sort();
  }, [repeatRows]);

  const filteredProducts = useMemo(() => {
    const s = productSearch.toLowerCase();
    return allProducts.filter((p) => p.toLowerCase().includes(s)).slice(0, 200);
  }, [allProducts, productSearch]);

  const filtered = useMemo(() => {
    const [from, to] = rangeFor(datePreset, customFrom, customTo);
    return repeatRows.filter((r) => {
      if (Number(r.total_orders) < minOrders) return false;
      if (vipOnly && !r.is_vip) return false;
      if (q) {
        const s = q.toLowerCase();
        const hit = (r.name ?? "").toLowerCase().includes(s)
          || r.phone.includes(q)
          || (r.email ?? "").toLowerCase().includes(s);
        if (!hit) return false;
      }
      if (sourceFilter !== "all" && !r.sources.includes(sourceFilter)) return false;
      if (productFilter !== "all" && !r.products.includes(productFilter)) return false;
      if (discountFilter === "with" && !r.has_discount) return false;
      if (discountFilter === "without" && r.has_discount) return false;
      if (tagFilter !== "all" && !(r.tags ?? []).includes(tagFilter as CustomerTag)) return false;
      if (from || to) {
        if (!r.last_order_at) return false;
        const d = new Date(r.last_order_at);
        if (from && d < from) return false;
        if (to && d > to) return false;
      }
      return true;
    });
  }, [repeatRows, q, minOrders, vipOnly, sourceFilter, productFilter, discountFilter, tagFilter, datePreset, customFrom, customTo]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  useEffect(() => { if (page > totalPages && source.complete) setPage(1); }, [totalPages, page, source.complete]);
  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);

  const pageAllSelected = paged.length > 0 && paged.every((r) => selected.has(r.phone));
  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (pageAllSelected) paged.forEach((r) => next.delete(r.phone));
      else paged.forEach((r) => next.add(r.phone));
      return next;
    });
  };
  const toggleOne = (phone: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(phone)) next.delete(phone); else next.add(phone);
      return next;
    });
  };

  const selectedContacts = useMemo(
    () => repeatRows.filter((r) => selected.has(r.phone)).map((r) => ({ phone: r.phone, name: r.name })),
    [repeatRows, selected],
  );

  const resetFilters = () => {
    setSourceFilter("all"); setProductFilter("all"); setDatePreset("all");
    setCustomFrom(""); setCustomTo(""); setDiscountFilter("all"); setQ("");
    setMinOrders(2); setVipOnly(false); setTagFilter("all");
  };

  const getExportRows = () => filtered.map((r) => ({
    Name: r.name ?? "",
    Phone: r.phone,
    Email: r.email ?? "",
    Address: r.address ?? "",
    "Repeat Count": r.total_orders,
    "Completed Orders": r.completed_orders,
    "Cancelled Orders": r.cancelled_orders,
    "Lifetime Value": Number(r.total_spent).toFixed(2),
    "Last Order": r.last_order_at ?? "",
    VIP: r.is_vip ? "Yes" : "No",
    Sources: r.sources.join("; "),
  }));

  const submitSms = async () => {
    if (selectedContacts.length === 0 || !smsMsg.trim()) return;
    setSmsSending(true);
    try {
      const list = selectedContacts;
      const parts: any[] = await inBatches(list, 200, (slice) => sendSms({ data: { contacts: slice, message: smsMsg.trim() } }));
      const res = { sent: sumBy(parts, (p) => p.sent), total: sumBy(parts, (p) => p.total), failed: sumBy(parts, (p) => p.failed) };
      toast.success(`Sent ${res.sent} / ${res.total} (${res.failed} failed)`);
      setSmsOpen(false); setSmsMsg(""); setSelected(new Set());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
    finally { setSmsSending(false); }
  };

  const submitWa = async () => {
    if (selectedContacts.length === 0 || !waMsg.trim()) return;
    setWaSending(true);
    try {
      const parts: any[] = await inBatches(selectedContacts, 200, (slice) => sendWa({ data: { recipients: slice, message: waMsg.trim() } }));
      const res = { sent: sumBy(parts, (p) => p.sent), total: sumBy(parts, (p) => p.total), failed: sumBy(parts, (p) => p.failed) };
      toast.success(`Sent ${res.sent} / ${res.total} (${res.failed} failed)`);
      setWaOpen(false); setWaMsg(""); setSelected(new Set());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
    finally { setWaSending(false); }
  };

  const submitTele = async () => {
    if (selectedContacts.length === 0) return;
    setTeleSaving(true);
    try {
      const list = repeatRows.filter((r) => selected.has(r.phone)).map((r) => ({ name: r.name, phone: r.phone, address: r.address }));
      const parts: any[] = await inBatches(list, 1000, (slice) =>
        assignTele({ data: { customers: slice, assignedTo: teleAssignee || null } }));
      const res = { created: sumBy(parts, (p) => p.created), updated: sumBy(parts, (p) => p.updated) };
      toast.success(`Telesales: ${res.created} created, ${res.updated} updated`);
      setTeleOpen(false); setTeleAssignee(""); setSelected(new Set());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
    finally { setTeleSaving(false); }
  };

  const submitTask = async () => {
    if (selectedContacts.length === 0 || !taskTitle.trim() || !taskAssignee) {
      return toast.error("Title ও assignee দরকার");
    }
    setTaskSaving(true);
    try {
      const parts: any[] = await inBatches(selectedContacts, 500, (slice) =>
        createTasks({ data: { title: taskTitle.trim(), description: taskDesc.trim() || null, assigned_to: taskAssignee, customers: slice } }));
      const res = { created: sumBy(parts, (p) => p.created) };
      toast.success(`${res.created} টি follow-up task তৈরি হয়েছে`);
      setTaskOpen(false); setTaskDesc(""); setSelected(new Set());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
    finally { setTaskSaving(false); }
  };

  return (
    <div className="space-y-4">
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="rounded-md bg-primary/10 p-2 text-primary"><Repeat className="h-5 w-5" /></div>
          <div>
            <div className="font-semibold leading-tight">Repeat Customers</div>
            <div className="text-xs text-muted-foreground">
              একাধিকবার অর্ডার করা কাস্টমার · <strong>{repeatRows.length}</strong> / {rows.length} মোট কাস্টমার (<strong>{rows.length > 0 ? ((repeatRows.length / rows.length) * 100).toFixed(1) : "0"}%</strong>) · ফিল্টারে <strong>{filtered.length}</strong>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ExportMenu filenameBase="repeat-customers" getRows={getExportRows} count={filtered.length} />
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground">Min orders</Label>
              <Input
                type="number" min={2} max={50} value={minOrders}
                onChange={(e) => setMinOrders(Math.max(2, Number(e.target.value) || 2))}
                className="w-20 h-9"
              />
            </div>

            <Select value={sourceFilter} onValueChange={setSourceFilter}>
              <SelectTrigger className="w-[170px] h-9"><SelectValue placeholder="Order Source" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All sources</SelectItem>
                {allSources.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>

            <Select value={productFilter} onValueChange={setProductFilter}>
              <SelectTrigger className="w-[200px] h-9"><SelectValue placeholder="Product" /></SelectTrigger>
              <SelectContent>
                <div className="p-2">
                  <Input placeholder="Search products…" value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)} className="h-8"
                    onKeyDown={(e) => e.stopPropagation()} />
                </div>
                <SelectItem value="all">All products</SelectItem>
                {filteredProducts.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>

            <Select value={datePreset} onValueChange={(v) => setDatePreset(v as DatePreset)}>
              <SelectTrigger className="w-[150px] h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(DATE_LABEL) as DatePreset[]).map((k) =>
                  <SelectItem key={k} value={k}>{DATE_LABEL[k]}</SelectItem>)}
              </SelectContent>
            </Select>

            {datePreset === "custom" && (
              <>
                <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="h-9 w-[150px]" />
                <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="h-9 w-[150px]" />
              </>
            )}

            <Select value={discountFilter} onValueChange={setDiscountFilter}>
              <SelectTrigger className="w-[170px] h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All discounts</SelectItem>
                <SelectItem value="with">With discount</SelectItem>
                <SelectItem value="without">No discount</SelectItem>
              </SelectContent>
            </Select>

            <Select value={tagFilter} onValueChange={setTagFilter}>
              <SelectTrigger className="w-[160px] h-9"><SelectValue placeholder="Tag" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All tags</SelectItem>
                {CUSTOMER_TAGS.map((t) => (
                  <SelectItem key={t} value={t}>{TAG_LABEL[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-2 px-2">
              <Switch id="vip" checked={vipOnly} onCheckedChange={setVipOnly} />
              <Label htmlFor="vip" className="text-sm">VIP only</Label>
            </div>

            <Button variant="ghost" size="sm" onClick={resetFilters}>Reset</Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <Search className="h-4 w-4 text-muted-foreground" />
              <Input placeholder="Search name, phone, email…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" />
            </div>
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground">Rows</Label>
              <Select value={String(pageSize)} onValueChange={(v) => { setPageSize(Number(v)); setPage(1); }}>
                <SelectTrigger className="w-24 h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {selected.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2">
              <div className="text-sm"><strong>{selected.size}</strong> selected</div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => { setSmsOpen(true); setSmsMsg(""); }}>
                  <Send className="h-4 w-4" /> SMS
                </Button>
                <Button size="sm" variant="outline" onClick={() => { setWaOpen(true); setWaMsg(""); }} disabled={waConfigured === false}>
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </Button>
                <Button size="sm" variant="outline" onClick={() => setTeleOpen(true)}>
                  <PhoneCall className="h-4 w-4" /> Assign to Telesales
                </Button>
                <Button size="sm" variant="outline" onClick={() => setTaskOpen(true)}>
                  <ListChecks className="h-4 w-4" /> Assign Follow-up Task
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  <X className="h-4 w-4" /> Clear
                </Button>
              </div>
            </div>
          )}
          {waConfigured === false && (
            <div className="text-xs text-muted-foreground">
              WhatsApp পাঠাতে আগে <Link to="/marketing/settings" className="underline">settings</Link> এ API configure করুন।
            </div>
          )}
          <LoadStatus loaded={source.rows.length} total={source.total} loading={source.loading} complete={source.complete} error={source.error} onRetry={source.reload} />
          {filtered.length > paged.length && (
            <Button size="sm" variant="link" className="px-0" onClick={() => setSelected(new Set(filtered.map((r) => r.phone)))}>
              ফিল্টার করা সব {filtered.length} জনকে সিলেক্ট করুন
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox checked={pageAllSelected} onCheckedChange={toggleAll} aria-label="Select all" />
                </TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead className="text-right">Repeat</TableHead>
                <TableHead className="text-right">Completed</TableHead>
                <TableHead className="text-right">Lifetime Value</TableHead>
                <TableHead className="hidden md:table-cell">Last Order</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">Loading…</TableCell></TableRow>
              ) : paged.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No repeat customers.</TableCell></TableRow>
              ) : paged.map((r) => (
                <TableRow key={r.phone} data-state={selected.has(r.phone) ? "selected" : undefined}>
                  <TableCell>
                    <Checkbox checked={selected.has(r.phone)} onCheckedChange={() => toggleOne(r.phone)} aria-label={`Select ${r.name ?? r.phone}`} />
                  </TableCell>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button className="text-primary hover:underline text-left" onClick={() => setProfilePhone(r.phone)}>
                        {r.name ?? "—"}
                      </button>
                      <MemberBadge phone={r.phone} />
                      {r.is_vip && (
                        <Badge variant="outline" className="bg-amber-500/15 text-amber-400 border-amber-500/30">
                          <Crown className="h-3 w-3" /> VIP
                        </Badge>
                      )}
                      <TagBadges tags={(r as any).tags} details={(r as any).tag_details} size="xs" />
                      <CustomerTagPicker phone={r.phone} initialTags={(r as any).tags ?? []} buttonSize="xs" buttonLabel="Tag" showBadgesInline={false} />
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.phone}</TableCell>
                  <TableCell className="text-right">
                    <Badge variant="secondary">×{r.total_orders}</Badge>
                  </TableCell>
                  <TableCell className="text-right">{r.completed_orders}</TableCell>
                  <TableCell className="text-right font-medium">৳ {Number(r.total_spent).toFixed(2)}</TableCell>
                  <TableCell className="hidden md:table-cell text-muted-foreground">
                    {r.last_order_at ? new Date(r.last_order_at).toLocaleDateString() : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t text-sm">
          <div className="text-muted-foreground">
            {filtered.length === 0 ? "0 results" : `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filtered.length)} of ${filtered.length}`}
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>Previous</Button>
            <span className="text-xs text-muted-foreground">Page {page} of {totalPages}</span>
            <Button size="sm" variant="outline" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>Next</Button>
          </div>
        </div>
      </Card>

      {/* Bulk SMS */}
      <Dialog open={smsOpen} onOpenChange={setSmsOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>SMS to {selected.size} customer(s)</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="text-xs text-muted-foreground">Use <code>{`{{name}}`}</code> to personalize.</div>
            <Textarea value={smsMsg} onChange={(e) => setSmsMsg(e.target.value)} rows={5} maxLength={1000} placeholder="Hi {{name}}, …" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSmsOpen(false)}>Cancel</Button>
            <Button onClick={submitSms} disabled={smsSending || !smsMsg.trim()}>
              {smsSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk WhatsApp */}
      <Dialog open={waOpen} onOpenChange={setWaOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>WhatsApp to {selected.size} customer(s)</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="text-xs text-muted-foreground">Use <code>{`{{name}}`}</code> to personalize.</div>
            <Textarea value={waMsg} onChange={(e) => setWaMsg(e.target.value)} rows={5} maxLength={1000} placeholder="Hi {{name}}, …" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setWaOpen(false)}>Cancel</Button>
            <Button onClick={submitWa} disabled={waSending || !waMsg.trim()}>
              {waSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign to Telesales */}
      <Dialog open={teleOpen} onOpenChange={setTeleOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Assign {selected.size} to Telesales</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs text-muted-foreground">Telesales staff</Label>
              <Select value={teleAssignee} onValueChange={setTeleAssignee}>
                <SelectTrigger className="h-9"><SelectValue placeholder="Unassigned (pool)" /></SelectTrigger>
                <SelectContent>
                  {teleStaff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">
              Empty রাখলে unassigned pool-এ যাবে। বিদ্যমান assignment থাকলে reassign হবে।
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTeleOpen(false)}>Cancel</Button>
            <Button onClick={submitTele} disabled={teleSaving}>
              {teleSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />}
              Assign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Follow-up Task */}
      <Dialog open={taskOpen} onOpenChange={setTaskOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create follow-up task for {selected.size} customer(s)</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Title</Label>
              <Input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} maxLength={255} />
            </div>
            <div className="space-y-1">
              <Label>Description (optional)</Label>
              <Textarea value={taskDesc} onChange={(e) => setTaskDesc(e.target.value)} rows={3} maxLength={2000} />
            </div>
            <div className="space-y-1">
              <Label>Assign to</Label>
              <Select value={taskAssignee} onValueChange={setTaskAssignee}>
                <SelectTrigger className="h-9"><SelectValue placeholder="Select assignee" /></SelectTrigger>
                <SelectContent>
                  {assignees.map((a) => (
                    <SelectItem key={a.id} value={a.id}>{a.display_name} <span className="text-muted-foreground text-xs">({a.role})</span></SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">
              প্রতিটি সিলেক্টেড কাস্টমারের জন্য আলাদা task তৈরি হবে।
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTaskOpen(false)}>Cancel</Button>
            <Button onClick={submitTask} disabled={taskSaving || !taskTitle.trim() || !taskAssignee}>
              {taskSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListChecks className="h-4 w-4" />}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {profilePhone && (
        <CustomerProfileDialog
          phone={profilePhone}
          open={!!profilePhone}
          onClose={() => setProfilePhone(null)}
          onUpdated={load}
        />
      )}
    </div>
  );
}
