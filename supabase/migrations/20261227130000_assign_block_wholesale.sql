-- এসাইন ব্লক
CREATE TABLE IF NOT EXISTS public.assign_blocked_customers (
  phone text PRIMARY KEY,  -- শেষ ১০ ডিজিট
  name text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.assign_blocked_customers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assign_blocked_customers TO authenticated;
GRANT ALL ON public.assign_blocked_customers TO service_role;
CREATE POLICY "read blocked" ON public.assign_blocked_customers FOR SELECT TO authenticated USING (true);
CREATE POLICY "admin manage blocked" ON public.assign_blocked_customers FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin','business_owner')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin','business_owner')));

CREATE OR REPLACE FUNCTION public.enforce_assign_block() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN RETURN NEW; END IF;
  IF NEW.assigned_to IS NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM imported_customers c JOIN assign_blocked_customers b
      ON b.phone = right(regexp_replace(c.phone,'\D','','g'),10) WHERE c.id = NEW.customer_id) THEN
    IF TG_OP = 'INSERT' THEN RETURN NULL; END IF;  -- চুপচাপ বাদ
    RAISE EXCEPTION 'এই কাস্টমার এসাইন ব্লক করা';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_assign_block ON public.telesales_assignments;
CREATE TRIGGER trg_assign_block BEFORE INSERT OR UPDATE ON public.telesales_assignments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_assign_block();

-- এক অর্ডারে মোট ৪+ কোয়ান্টিটি = হোলসেল
CREATE OR REPLACE FUNCTION public.auto_wholesale() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE orders SET customer_type = 'wholesale'
  WHERE id = NEW.order_id AND customer_type IS DISTINCT FROM 'wholesale'
    AND (SELECT sum(quantity) FROM order_items WHERE order_id = NEW.order_id) >= 4;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_auto_wholesale ON public.order_items;
CREATE TRIGGER trg_auto_wholesale AFTER INSERT OR UPDATE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.auto_wholesale();

-- পুরোনো অর্ডারেও চাইলে নিচের কমেন্ট তুলে চালান (আগে ব্যাকআপ নিন)
-- UPDATE public.orders SET customer_type='wholesale' WHERE id IN
--   (SELECT order_id FROM public.order_items GROUP BY order_id HAVING sum(quantity) >= 4);
