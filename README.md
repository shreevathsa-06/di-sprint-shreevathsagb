# Annapoorna Tiffin Centre – Lunch Orders and Kitchen Management System

> **Digital Innovators Summer AI Internship 2027 – Brief 3**  
> A production-hardened full-stack TypeScript web application that digitises daily office lunch ordering, enforces a strict **10:00 AM IST (`Asia/Kolkata`)** server-side cutoff, prevents duplicate submissions, and computes atomic **Kitchen A / Kitchen B** preparation counts.

---

## 1. Project Overview & Client Problem

**Client:** Annapoorna Tiffin Centre (fictional tiffin service in Mysuru) preparing ~250 lunch boxes per day across two kitchens for local offices.

**Pain Points Solved:**
- **Inconsistent Cutoff:** Offices order via WhatsApp until 10:00 AM; late orders are sometimes accepted and sometimes rejected, causing complaints.
- **Manual Counting Errors:** The manager counts orders by hand and phones both kitchens. Roughly **1 day in 20**, the count is wrong.
- **Shortages & Food Waste:** On affected days, ~**15 boxes** are short or wasted at **₹80 per wasted box**.

---

## 2. Business Requirements

1. **Office Ordering:** Capture office name, same-day order date (IST), Veg & Non-Veg whole-number quantities, and auto-preview total boxes.
2. **Strict 10:00 AM IST Cutoff:** Enforced exclusively on the backend using `Asia/Kolkata` server time (`< 10:00 AM` accepted; `>= 10:00 AM` rejected).
3. **Duplicate & Concurrency Protection:** Idempotency key + normalized daily uniqueness constraint + atomic PostgreSQL transaction.
4. **Two-Kitchen Allocation:** Assign each accepted order to the less-loaded kitchen (`Kitchen A` wins ties) and exclude rejected orders from all preparation totals.
5. **Indicative 250-Box Capacity:** Warn when daily accepted boxes exceed 250 without auto-rejecting otherwise valid orders.

---

## 3. Technology Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Backend:** Node.js, Express, TypeScript (`server/app.ts` + `api/index.ts` for Vercel serverless)
- **Database:** Supabase PostgreSQL (`supabase/migrations/`) with `InMemoryOrderRepository` for local development and deterministic testing
- **Testing:** Vitest + Supertest (`tests/*.test.ts`)
- **CI/CD & Hosting:** GitHub Actions (`.github/workflows/ci-cd.yml`), Vercel (`vercel.json`)

---

## 4. Architecture Overview

```mermaid
flowchart LR
  UI["React 19 + Vite UI"] -->|REST + Idempotency-Key| API["Express API (/api/*)"]
  API --> Val["Server Validation & 10:00 AM IST Cutoff"]
  Val --> Svc["OrderService"]
  Svc -->|Production| Supa["Supabase PostgreSQL (create_order_atomic RPC + RLS)"]
  Svc -->|Local Dev / Tests| Mem["InMemoryOrderRepository (Mutex-Locked)"]
```

### Project Folder Structure

```text
d:\DIsprint\
├── .github/workflows/ci-cd.yml      # CI (typecheck, lint, test, build) + Vercel deploy
├── api/index.ts                     # Vercel serverless entry point
├── server/
│   ├── app.ts                       # Express app, CORS, auth middleware, error handler
│   ├── index.ts                     # Local & Render HTTP server entry
│   ├── db/repository.ts             # InMemory (mutex) & Supabase RPC repositories
│   ├── db/seed.ts                   # Official sample & extra demo data
│   └── services/orderService.ts     # Same-day check, cutoff, kitchen totals
├── shared/
│   ├── config.ts                    # Central 10:00 AM IST, 250 capacity, 500 max/order
│   ├── validation.ts                # IST conversion, cutoff & strict input validation
│   ├── businessValue.ts             # Waste & savings estimates
│   └── types.ts                     # Shared TypeScript interfaces
├── src/
│   ├── components/                  # Header, OrderForm, KitchenDashboard, OrderManagement, BusinessValuePanel
│   ├── lib/api.ts                   # Typed fetch wrapper with Idempotency-Key
│   └── App.tsx
├── supabase/migrations/
│   ├── 001_create_orders.sql        # Base orders table & indexes
│   ├── 002_production_hardening.sql # Idempotency, unique index, RLS, create_order_atomic RPC
│   └── 003_menu_and_order_items.sql # Menu items, order_items price snapshots, audit logs & cancellation
├── tests/                           # 35 deterministic Vitest + Supertest tests
├── .env.example
├── pitch.pdf                        # 3-slide pitch deck
├── render.yaml
└── vercel.json
```

---

## 5. Frontend & Backend Explanation

- **Frontend (`src/`):**
  - `OrderForm.tsx`: Locks to today's IST date, shows live total boxes, disables submission after 10:00 AM IST, and sends a per-attempt `Idempotency-Key` header.
  - `KitchenDashboard.tsx`: Displays server-computed totals, `250`-box indicative capacity bar with over-capacity warning, manual refresh button, and separated **Kitchen A** / **Kitchen B** cards.
  - `OrderManagement.tsx`: Searchable, filterable order log; admin demo/reset buttons are hidden in production.
  - `BusinessValuePanel.tsx`: Transparent baseline vs. estimated potential savings breakdown.
- **Backend (`server/` + `shared/`):**
  - Enforces same-day IST ordering, configurable max boxes per order (`500`), strict integer validation, server-side `totalQty` calculation, and `Asia/Kolkata` cutoff.
  - Production mode **never** falls back to in-memory storage—missing `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` fails fast at startup.

---

## 6. Database Schema & Migrations

1. [`001_create_orders.sql`](supabase/migrations/001_create_orders.sql): Creates `public.orders` with check constraints (`veg_qty >= 0`, `non_veg_qty >= 0`, `total_qty >= 1`, `status IN ('ACCEPTED', 'REJECTED')`, `assigned_kitchen IN ('Kitchen A', 'Kitchen B')`) and indexes.
2. [`002_production_hardening.sql`](supabase/migrations/002_production_hardening.sql):
   - Adds `idempotency_key` + partial unique index.
   - Adds `idx_orders_unique_daily_submission` on `(order_date, normalized office_name, veg_qty, non_veg_qty)`.
   - Enables **Row Level Security (RLS)** and revokes `anon`/`authenticated` access so only the server-side `service_role` key accesses `public.orders`.
   - Defines `public.create_order_atomic(...)` using `pg_advisory_xact_lock(hashtext(p_order_date::text))` for concurrency-safe kitchen assignment.

---

## 7. Order Submission Flow, Kitchen Allocation & Cutoff

1. Client submits `{ officeName, orderDate, vegQty, nonVegQty }` with `Idempotency-Key`.
2. Backend validates types, positive whole numbers, max order limit (`500`), and **same-day IST date**.
3. Backend evaluates `evaluateCutoff(serverNow)` in `Asia/Kolkata` (`UTC+05:30`):
   - `< 10:00 AM IST` → `ACCEPTED`, atomically assigned to `Kitchen A` or `Kitchen B` (whichever has fewer accepted boxes for that date; ties go to `Kitchen A`).
   - `>= 10:00 AM IST` (including `10:00 AM` sharp) → `REJECTED`, `assignedKitchen = null`, excluded from all kitchen totals, returns HTTP `422`.
4. Duplicate `Idempotency-Key` or identical `(date, office, vegQty, nonVegQty)` returns HTTP `409`.

---

## 8. API Documentation

| Method | Endpoint | Description | Status Codes |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Server UTC/IST clock, cutoff status, config | `200` |
| `GET` | `/api/menu?date=YYYY-MM-DD` | Available menu items for date | `200`, `400`, `500` |
| `GET` | `/api/orders?date=YYYY-MM-DD` | Orders list & server-computed kitchen summary | `200`, `400`, `500` |
| `GET` | `/api/orders/:id` | Full order details, item snapshots & audit logs | `200`, `404`, `500` |
| `POST` | `/api/orders` | Submit same-day order (menu items or legacy quantities) | `201`, `400`, `409`, `422`, `500` |
| `GET` | `/api/analytics/trends` | Daily order & revenue trends across recorded dates | `200`, `500` |
| `GET` | `/api/business-value?date=YYYY-MM-DD` | Actual operational metrics + projected savings | `200`, `500` |
| `POST` | `/api/admin/verify` | Verify `ADMIN_API_KEY` | `200`, `401`, `403` |
| `GET/POST` | `/api/admin/menu` | List all / create menu items (Admin) | `200`, `201`, `400`, `401`, `403` |
| `PATCH` | `/api/admin/menu/:id` | Edit price, details, or availability (Admin) | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/api/admin/orders/:id/cancel` | Cancel accepted order & recalculate totals (Admin) | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/api/orders/reset-official-sample` | Reset to 4 official sample orders (disabled in prod) | `200`, `401`, `403` |
| `POST` | `/api/orders/seed-extra-demo` | Add extra demo orders (disabled in prod) | `200`, `401`, `403` |

---

## 9. Environment Variables & Supabase Setup

Copy `.env.example` to `.env`:
- `PORT`: Local HTTP port (default `3001`)
- `SUPABASE_URL`: Supabase project URL (**required in production**)
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase service-role key (**required in production; server-side only, never `VITE_`**)
- `ORDER_CUTOFF_HOUR` / `ORDER_CUTOFF_MINUTE`: Cutoff in 24h IST (default `10` / `0`)
- `MAX_BOXES_PER_ORDER`: Max combined boxes per order (default `500`)
- `ALLOWED_ORIGIN`: Comma-separated allowed CORS origins in production
- `ENABLE_ADMIN_ENDPOINTS` / `ADMIN_API_KEY`: Disabled in production by default; requires Bearer token if enabled

**Supabase Migration Steps:**
1. Open your Supabase project → **SQL Editor**.
2. Run `supabase/migrations/001_create_orders.sql`.
3. Run `supabase/migrations/002_production_hardening.sql`.

---

## 10. Local Development, Testing & Production Build

```bash
# Install dependencies (using lockfile)
npm ci

# Start local API (3001) + Vite frontend (5173)
npm run dev

# Run TypeScript checks, ESLint, and all 35 automated tests
npm run typecheck
npm run lint
npm test

# Build production frontend (dist/) and server (dist-server/)
npm run build
```

---

## 11. GitHub Actions & Vercel Deployment

- **GitHub Actions (`.github/workflows/ci-cd.yml`):** On every `push` and `pull_request` to `main`, runs `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`. On `push` to `main`, deploys to Vercel only if `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` secrets are configured.
- **Vercel (`vercel.json` + `api/index.ts`):** Builds `dist/` and routes `/api/*` to the Express serverless function while rewriting SPA routes to `/index.html`. Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `ALLOWED_ORIGIN` in Vercel Environment Variables.

---

## 12. Security Considerations

- Administrative demo/reset endpoints are disabled in production (`403 Forbidden`) and require timing-safe `ADMIN_API_KEY` verification when enabled.
- Supabase RLS is enabled on `public.orders` with `anon`/`authenticated` access revoked; only the server-side `service_role` key interacts with the database.
- Production `500` responses hide internal error details and stack traces; request logs never print secrets or authorization headers.

---

## 13. Business-Value Calculation & Assumptions

| Metric | Value | Basis |
| --- | --- | --- |
| Daily lunch boxes | 250 | Official brief |
| Wrong-count frequency | ~1 in 20 days (5%) | Official brief |
| Boxes short/wasted per affected day | ~15 boxes | Official brief |
| Cost per wasted box | ₹80 | Official brief |
| **Potential max saving / affected day** | **₹1,200** (`15 × ₹80`) | Calculated |
| **Expected average daily waste** | **₹60/day** (`₹1,200 ÷ 20`) | Calculated |
| **Estimated monthly potential saving** | **₹1,320/month** (`₹60 × 22`) | Assumed 22 working days/month |
| **Estimated annual projection** | **₹15,840/year** (`₹1,320 × 12`) | Calculated |

**Assumptions & Limitations:** These are estimated potential savings based on the internship brief, not measured actual savings. Actual savings depend on reducing manual counting errors in daily operations.

---

## 14. AI Tools Used

ChatGPT-Understand requirements, design actors, explain code and prepare for demo questions.
Google-Gemini	Get another perspective on errors and possible improvements.
GitHub-Copilot Generate code suggestions and complete repetitive code.
Claude-Review larger code sections and suggest improvements.


## 15. Admin pannel login
 User name: Admin
 Password: Admin@123
 

