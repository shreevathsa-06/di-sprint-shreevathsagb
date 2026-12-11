-- Annapoorna Tiffin Centre: Menu Management, Order Items (Price Snapshots), Cancellation & Audit History
-- Non-destructive & repeatable migration.

-- 1. Menu Items Table
CREATE TABLE IF NOT EXISTS public.menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('VEG', 'NON_VEG')),
  price_inr NUMERIC(10, 2) NOT NULL CHECK (price_inr > 0 AND price_inr <= 50000),
  is_available BOOLEAN NOT NULL DEFAULT true,
  menu_date DATE NULL,
  source TEXT NOT NULL DEFAULT 'ADMIN' CHECK (source IN ('DEMO', 'ADMIN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_menu_items_available ON public.menu_items (is_available, menu_date);

-- 2. Extend Orders Table for Grand Total & Cancellation
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS grand_total_inr NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NULL;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_status_check CHECK (status IN ('ACCEPTED', 'REJECTED', 'CANCELLED'));

-- 3. Order Items Table (Immutable Price & Name Snapshots)
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  menu_item_id UUID NULL REFERENCES public.menu_items(id) ON DELETE SET NULL,
  item_name_snapshot TEXT NOT NULL,
  category_snapshot TEXT NOT NULL CHECK (category_snapshot IN ('VEG', 'NON_VEG')),
  unit_price_snapshot NUMERIC(10, 2) NOT NULL CHECK (unit_price_snapshot >= 0),
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  subtotal_inr NUMERIC(10, 2) NOT NULL CHECK (subtotal_inr >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items (order_id);

-- 4. Order Audit Logs
CREATE TABLE IF NOT EXISTS public.order_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('CREATED', 'CANCELLED')),
  actor TEXT NOT NULL,
  reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_audit_logs_order_id ON public.order_audit_logs (order_id);

-- 5. Enable RLS & Lock Down Public Access
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.menu_items FROM anon, authenticated;
REVOKE ALL ON TABLE public.order_items FROM anon, authenticated;
REVOKE ALL ON TABLE public.order_audit_logs FROM anon, authenticated;

-- 6. Update Atomic Order Creation RPC to Support Order Items & Grand Total
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_office_name TEXT,
  p_order_date DATE,
  p_submitted_at TIMESTAMPTZ,
  p_submitted_time_ist TEXT,
  p_veg_qty INTEGER,
  p_non_veg_qty INTEGER,
  p_accepted BOOLEAN,
  p_rejection_reason TEXT,
  p_source TEXT,
  p_idempotency_key TEXT DEFAULT NULL,
  p_grand_total_inr NUMERIC DEFAULT 0,
  p_items JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.orders%ROWTYPE;
  v_normalized_office TEXT;
  v_kitchen_a_total INTEGER := 0;
  v_kitchen_b_total INTEGER := 0;
  v_assigned_kitchen TEXT := NULL;
  v_created public.orders%ROWTYPE;
  v_item JSONB;
  v_items_json JSONB := '[]'::jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_order_date::text));

  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE idempotency_key = trim(p_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object('outcome', 'DUPLICATE_IDEMPOTENCY', 'order', to_jsonb(v_existing));
    END IF;
  END IF;

  v_normalized_office := lower(regexp_replace(trim(p_office_name), '\s+', ' ', 'g'));

  SELECT * INTO v_existing
  FROM public.orders
  WHERE order_date = p_order_date
    AND lower(regexp_replace(trim(office_name), '\s+', ' ', 'g')) = v_normalized_office
    AND veg_qty = p_veg_qty
    AND non_veg_qty = p_non_veg_qty
    AND status <> 'CANCELLED'
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object('outcome', 'DUPLICATE_ORDER', 'order', to_jsonb(v_existing));
  END IF;

  IF p_accepted THEN
    SELECT
      COALESCE(SUM(total_qty) FILTER (WHERE assigned_kitchen = 'Kitchen A'), 0),
      COALESCE(SUM(total_qty) FILTER (WHERE assigned_kitchen = 'Kitchen B'), 0)
    INTO v_kitchen_a_total, v_kitchen_b_total
    FROM public.orders
    WHERE order_date = p_order_date
      AND status = 'ACCEPTED';

    IF v_kitchen_a_total <= v_kitchen_b_total THEN
      v_assigned_kitchen := 'Kitchen A';
    ELSE
      v_assigned_kitchen := 'Kitchen B';
    END IF;
  END IF;

  INSERT INTO public.orders (
    office_name,
    order_date,
    submitted_at,
    submitted_time_ist,
    veg_qty,
    non_veg_qty,
    total_qty,
    grand_total_inr,
    status,
    assigned_kitchen,
    rejection_reason,
    source,
    idempotency_key
  )
  VALUES (
    trim(p_office_name),
    p_order_date,
    p_submitted_at,
    p_submitted_time_ist,
    p_veg_qty,
    p_non_veg_qty,
    p_veg_qty + p_non_veg_qty,
    COALESCE(p_grand_total_inr, 0),
    CASE WHEN p_accepted THEN 'ACCEPTED' ELSE 'REJECTED' END,
    v_assigned_kitchen,
    p_rejection_reason,
    p_source,
    NULLIF(trim(COALESCE(p_idempotency_key, '')), '')
  )
  RETURNING * INTO v_created;

  IF p_items IS NOT NULL AND jsonb_array_length(p_items) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
      INSERT INTO public.order_items (
        order_id,
        menu_item_id,
        item_name_snapshot,
        category_snapshot,
        unit_price_snapshot,
        quantity,
        subtotal_inr
      )
      VALUES (
        v_created.id,
        NULLIF(v_item->>'menuItemId', '')::UUID,
        v_item->>'itemNameSnapshot',
        v_item->>'categorySnapshot',
        (v_item->>'unitPriceSnapshot')::NUMERIC,
        (v_item->>'quantity')::INTEGER,
        (v_item->>'subtotalInr')::NUMERIC
      );
    END LOOP;

    SELECT COALESCE(jsonb_agg(to_jsonb(oi)), '[]'::jsonb)
    INTO v_items_json
    FROM public.order_items oi
    WHERE oi.order_id = v_created.id;
  END IF;

  INSERT INTO public.order_audit_logs (order_id, action, actor, reason)
  VALUES (
    v_created.id,
    'CREATED',
    'SYSTEM',
    CASE WHEN p_accepted THEN 'Order accepted' ELSE p_rejection_reason END
  );

  RETURN jsonb_build_object(
    'outcome', 'CREATED',
    'order', to_jsonb(v_created) || jsonb_build_object('order_items', v_items_json)
  );
END;
$$;
