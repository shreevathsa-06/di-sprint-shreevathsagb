-- Annapoorna Tiffin Centre: Orders Table Migration
-- Run this in your Supabase SQL Editor when using Supabase PostgreSQL persistence.

CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  office_name TEXT NOT NULL CHECK (char_length(trim(office_name)) >= 2),
  order_date DATE NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_time_ist TEXT NOT NULL,
  veg_qty INTEGER NOT NULL CHECK (veg_qty >= 0),
  non_veg_qty INTEGER NOT NULL CHECK (non_veg_qty >= 0),
  total_qty INTEGER NOT NULL CHECK (total_qty >= 1),
  status TEXT NOT NULL CHECK (status IN ('ACCEPTED', 'REJECTED')),
  assigned_kitchen TEXT NULL CHECK (assigned_kitchen IN ('Kitchen A', 'Kitchen B')),
  rejection_reason TEXT NULL,
  source TEXT NOT NULL DEFAULT 'LIVE' CHECK (source IN ('OFFICIAL_SAMPLE', 'DEMO_EXTRA', 'LIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_order_date ON public.orders (order_date);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders (status);
