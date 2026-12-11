-- Annapoorna Tiffin Centre: RBAC, User Profiles, Contact Details, Prep Status & Admin Audit Logs
-- Non-destructive & repeatable migration.

-- 1. Extend Orders Table with Contact Person, Contact Phone & Kitchen Prep Status
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS contact_person TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS contact_phone TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS prep_status TEXT NOT NULL DEFAULT 'PENDING';

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_prep_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_prep_status_check CHECK (prep_status IN ('PENDING', 'STARTED', 'COMPLETED'));

-- 2. Extend order_audit_logs action constraint
ALTER TABLE public.order_audit_logs DROP CONSTRAINT IF EXISTS order_audit_logs_action_check;
ALTER TABLE public.order_audit_logs
  ADD CONSTRAINT order_audit_logs_action_check CHECK (action IN ('CREATED', 'CANCELLED', 'PREP_UPDATED'));

-- 3. User Profiles Table (Linked to Supabase Auth or server-verified accounts)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE CHECK (char_length(trim(username)) >= 2),
  email TEXT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'OFFICE', 'KITCHEN_A', 'KITCHEN_B')),
  office_name TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_role ON public.user_profiles (role, is_active);

-- 4. Admin Audit Logs Table (Immutable audit trail for all sensitive operations)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_record TEXT NOT NULL,
  before_value JSONB NULL,
  after_value JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON public.admin_audit_logs (created_at DESC);

-- 5. Enable RLS & Lock Down Public Access
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_profiles FROM anon, authenticated;
REVOKE ALL ON TABLE public.admin_audit_logs FROM anon, authenticated;

-- 6. Update Atomic Order Creation RPC to Store Contact Person & Contact Phone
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
  p_items JSONB DEFAULT '[]'::jsonb,
  p_contact_person TEXT DEFAULT '',
  p_contact_phone TEXT DEFAULT ''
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
    contact_person,
    contact_phone,
    order_date,
    submitted_at,
    submitted_time_ist,
    veg_qty,
    non_veg_qty,
    total_qty,
    grand_total_inr,
    status,
    prep_status,
    assigned_kitchen,
    rejection_reason,
    source,
    idempotency_key
  )
  VALUES (
    trim(p_office_name),
    trim(COALESCE(p_contact_person, '')),
    trim(COALESCE(p_contact_phone, '')),
    p_order_date,
    p_submitted_at,
    p_submitted_time_ist,
    p_veg_qty,
    p_non_veg_qty,
    p_veg_qty + p_non_veg_qty,
    COALESCE(p_grand_total_inr, 0),
    CASE WHEN p_accepted THEN 'ACCEPTED' ELSE 'REJECTED' END,
    'PENDING',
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
