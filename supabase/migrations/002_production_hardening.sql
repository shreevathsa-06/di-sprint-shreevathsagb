-- Annapoorna Tiffin Centre: Production Hardening Migration
-- Non-destructive & repeatable: adds idempotency, duplicate protection, RLS, and atomic kitchen allocation RPC.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency_key
  ON public.orders (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_unique_daily_submission
  ON public.orders (
    order_date,
    lower(regexp_replace(trim(office_name), '\s+', ' ', 'g')),
    veg_qty,
    non_veg_qty
  );

-- Enable Row Level Security and lock down public roles; backend uses service_role exclusively.
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.orders FROM anon, authenticated;

-- Atomic order creation & least-loaded kitchen assignment inside a single transaction.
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
  p_idempotency_key TEXT DEFAULT NULL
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
BEGIN
  -- Serialize concurrent submissions for the same order_date to prevent stale kitchen totals.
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
    CASE WHEN p_accepted THEN 'ACCEPTED' ELSE 'REJECTED' END,
    v_assigned_kitchen,
    p_rejection_reason,
    p_source,
    NULLIF(trim(COALESCE(p_idempotency_key, '')), '')
  )
  RETURNING * INTO v_created;

  RETURN jsonb_build_object('outcome', 'CREATED', 'order', to_jsonb(v_created));
END;
$$;
