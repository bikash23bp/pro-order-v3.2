import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Any staff member can add a new customer or lead; it is assigned to them. */
export const addMyCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      target: z.enum(["telesales", "lead"]),
      name: z.string().trim().min(1).max(255),
      phone: z.string().trim().max(50),
      address: z.string().trim().max(1000).optional(),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { data: roles } = await context.supabase.from("user_roles").select("role").eq("user_id", userId);
    if (!roles?.length) throw new Error("অনুমতি নেই");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const phone = data.phone.replace(/\D/g, "").slice(-11);
    if (!/^01\d{9}$/.test(phone)) throw new Error("সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন");
    const like = `%${phone.slice(-10)}`;
    const address = data.address || null;
    const check = (error: { message: string } | null) => { if (error) throw new Error(error.message); };

    const { data: orders, error: oErr } = await db.from("orders").select("id").ilike("customer_phone", like).limit(1);
    check(oErr);
    if (orders?.length) throw new Error("এই নম্বরে আগে অর্ডার আছে, তাই নতুন কাস্টমার নয়");

    if (data.target === "lead") {
      const { data: found, error } = await db.from("leads").select("id").ilike("phone", like).limit(1);
      check(error);
      if (found?.length) throw new Error("এই নম্বরটি আগেই লিড হাবে আছে");
      const { error: insErr } = await db.from("leads").insert({
        name: data.name, phone, address, source: "manual",
        assigned_to: userId, assigned_at: new Date().toISOString(),
      });
      check(insErr);
      return { ok: true };
    }

    const { data: existing, error: cErr } = await db.from("imported_customers").select("id").ilike("phone", like).limit(1);
    check(cErr);
    let customerId: string | undefined = existing?.[0]?.id;
    if (customerId) {
      const { data: taken, error } = await db.from("telesales_assignments").select("id").eq("customer_id", customerId).limit(1);
      check(error);
      if (taken?.length) throw new Error("এই কাস্টমার আগেই টেলিসেলসে আছে, অ্যাডমিনকে জানান");
    } else {
      const { data: row, error } = await db.from("imported_customers")
        .insert({ name: data.name, phone, address, created_by: userId }).select("id").single();
      check(error);
      customerId = row.id;
    }
    const { error: aErr } = await db.from("telesales_assignments")
      .insert({ customer_id: customerId, assigned_to: userId, created_by: userId, status: "pending" });
    check(aErr);
    return { ok: true };
  });
