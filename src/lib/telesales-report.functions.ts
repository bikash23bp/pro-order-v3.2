import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { TeleDrilldownItem, TeleStaffReportRow } from "@/lib/telesales.functions";

export type ReportRow = TeleStaffReportRow & { call: number; whatsapp: number; all: number; call_leads: number; whatsapp_leads: number };
export type ActionEvent = {
  id: string; staff_id: string | null; staff_name: string; name: string | null; phone: string;
  address: string | null; action: string; note: string | null; created_at: string;
};

// Everything is calculated by SQL functions: one request per call, so the
// Cloudflare "too many subrequests" limit cannot be hit however big the data is.
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const range = { from: day, to: day };

async function rpc<T>(supabase: any, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (error.code === "PGRST202") throw new Error("Supabase এ telesales-report.sql রান করা হয়নি");
    throw new Error(error.message);
  }
  return data as T;
}

type Detail<T> = { total: number; rows: T[] };

export const getTeleReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object(range).parse(v))
  .handler(async ({ data, context }) =>
    rpc<ReportRow[]>(context.supabase, "telesales_report", { _from: data.from, _to: data.to }),
  );

export const getTeleReportDrill = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ ...range, staffId: z.string().uuid(), metric: z.string().max(30) }).parse(v))
  .handler(async ({ data, context }) => {
    const res = await rpc<Detail<TeleDrilldownItem>>(context.supabase, "telesales_report_detail", {
      _from: data.from, _to: data.to, _staff: data.staffId, _metric: data.metric, _limit: 1000, _offset: 0,
    });
    return res.rows;
  });

export const getTeleActionLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ ...range, page: z.number().int().min(1), staffId: z.string().uuid().optional() }).parse(v))
  .handler(async ({ data, context }) =>
    rpc<Detail<ActionEvent>>(context.supabase, "telesales_report_detail", {
      _from: data.from, _to: data.to, _staff: data.staffId ?? null, _metric: "log", _limit: 50, _offset: (data.page - 1) * 50,
    }),
  );
