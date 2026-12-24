import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTIVITY_LABEL } from "@/lib/customer-activity";
import { getTeleActionLog } from "@/lib/telesales-report.functions";

/** Every logged action of the selected dates, newest first. */
export function TelesalesActionLog({ from, to, staffId }: { from: string; to: string; staffId?: string }) {
  const fn = useServerFn(getTeleActionLog);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [from, to, staffId]);
  const q = useQuery({
    queryKey: ["tele-action-log-v2", from, to, staffId ?? "all", page],
    queryFn: () => fn({ data: { from, to, page, staffId } }),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 50));

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">লিড একশন লগ ({total})</CardTitle></CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        {q.error ? (
          <p className="p-4 text-sm text-destructive">{(q.error as Error).message}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>সময়</TableHead><TableHead>স্টাফ</TableHead><TableHead>কাস্টমার</TableHead>
                <TableHead>ফোন</TableHead><TableHead>একশন</TableHead><TableHead>নোট</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(q.data?.rows ?? []).map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="text-xs whitespace-nowrap">{new Date(e.created_at).toLocaleString()}</TableCell>
                  <TableCell>{e.staff_name}</TableCell>
                  <TableCell>{e.name ?? "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{e.phone}</TableCell>
                  <TableCell>{ACTIVITY_LABEL[e.action] ?? e.action}</TableCell>
                  <TableCell className="text-xs">{e.note ?? ""}</TableCell>
                </TableRow>
              ))}
              {!total && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-6">{q.isLoading ? "লোড হচ্ছে…" : "কোনো একশন নেই।"}</TableCell></TableRow>}
            </TableBody>
          </Table>
        )}
        <div className="flex items-center justify-end gap-2 p-3 text-xs">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {pages}</span>
          <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      </CardContent>
    </Card>
  );
}
