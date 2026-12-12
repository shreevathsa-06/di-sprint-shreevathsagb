import type { BusinessValueBreakdown } from '../../shared/businessValue';
import type {
  AdminAuditLog,
  CreateMenuItemInput,
  CreateOrderInput,
  DailySummary,
  DailyTrendPoint,
  KitchenName,
  KitchenTotals,
  MenuItem,
  Order,
  OrderAuditLog,
  PrepStatus,
  PublicUser,
  ServerClockInfo,
  UpdateMenuItemInput,
  UserRole,
} from '../../shared/types';

export interface OrdersResponse {
  orders: Order[];
  summary: DailySummary;
  message?: string;
}

export interface OrderDetailsResponse {
  order: Order;
  auditLogs: OrderAuditLog[];
}

export interface SubmitOrderResponse {
  accepted: boolean;
  message?: string;
  error?: string;
  order?: Order;
  duplicate?: boolean;
  existingOrder?: Order;
  errors?: Record<string, string>;
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Unexpected server response (${res.status})`);
  }
}

function authHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

// ==================== PUBLIC ENDPOINTS ====================

export async function fetchServerHealth(): Promise<ServerClockInfo> {
  const res = await fetch('/api/health');
  const data = await parseJson<ServerClockInfo & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? `Failed to fetch server clock (${res.status})`);
  return data;
}

export async function fetchMenu(orderDate: string): Promise<MenuItem[]> {
  const res = await fetch(`/api/menu?date=${encodeURIComponent(orderDate)}`);
  const data = await parseJson<{ items: MenuItem[]; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load menu');
  return data.items;
}

export async function submitOrder(
  input: CreateOrderInput,
  idempotencyKey?: string
): Promise<{ status: number; data: SubmitOrderResponse }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

  const res = await fetch('/api/orders', {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseJson<SubmitOrderResponse>(res);
  return { status: res.status, data };
}

// ==================== AUTH ENDPOINTS ====================

export async function login(
  username: string,
  password: string
): Promise<{ token: string; user: PublicUser }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await parseJson<{ token: string; user: PublicUser; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Login failed');
  return data;
}

export async function logout(token: string): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function fetchCurrentUser(token: string): Promise<PublicUser> {
  const res = await fetch('/api/auth/me', { headers: authHeaders(token) });
  const data = await parseJson<{ user: PublicUser; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Session expired');
  return data.user;
}

// ==================== OFFICE ENDPOINTS ====================

export async function fetchOfficeOrders(token: string): Promise<{ orders: Order[]; officeName: string }> {
  const res = await fetch('/api/office/orders', { headers: authHeaders(token) });
  const data = await parseJson<{ orders: Order[]; officeName: string; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load office orders');
  return data;
}

// ==================== KITCHEN STAFF ENDPOINTS ====================

export async function fetchKitchenOrders(
  kitchenSlug: 'a' | 'b',
  orderDate: string,
  token: string
): Promise<{ orders: Order[]; totals: KitchenTotals; kitchen: KitchenName; orderDate: string }> {
  const res = await fetch(`/api/kitchen/${kitchenSlug}/orders?date=${encodeURIComponent(orderDate)}`, {
    headers: authHeaders(token),
  });
  const data = await parseJson<{
    orders: Order[];
    totals: KitchenTotals;
    kitchen: KitchenName;
    orderDate: string;
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load kitchen orders');
  return data;
}

export async function updateKitchenPrepStatus(
  kitchenSlug: 'a' | 'b',
  orderId: string,
  prepStatus: PrepStatus,
  token: string
): Promise<Order> {
  const res = await fetch(
    `/api/kitchen/${kitchenSlug}/orders/${encodeURIComponent(orderId)}/prep`,
    {
      method: 'PATCH',
      headers: authHeaders(token),
      body: JSON.stringify({ prepStatus }),
    }
  );
  const data = await parseJson<{ order: Order; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to update preparation status');
  return data.order;
}

// ==================== ADMIN ENDPOINTS ====================

export async function fetchOrders(orderDate: string, token: string): Promise<OrdersResponse> {
  const res = await fetch(`/api/orders?date=${encodeURIComponent(orderDate)}`, {
    headers: authHeaders(token),
  });
  const data = await parseJson<OrdersResponse & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load orders');
  return data;
}

export async function fetchOrderDetails(
  orderId: string,
  token: string
): Promise<OrderDetailsResponse> {
  const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
    headers: authHeaders(token),
  });
  const data = await parseJson<OrderDetailsResponse & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load order details');
  return data;
}

export async function fetchDailyTrends(token: string): Promise<DailyTrendPoint[]> {
  const res = await fetch('/api/analytics/trends', { headers: authHeaders(token) });
  const data = await parseJson<{ trends: DailyTrendPoint[]; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load daily trends');
  return data.trends;
}

export async function fetchBusinessValue(
  orderDate: string,
  token: string
): Promise<BusinessValueBreakdown> {
  const res = await fetch(`/api/business-value?date=${encodeURIComponent(orderDate)}`, {
    headers: authHeaders(token),
  });
  const data = await parseJson<BusinessValueBreakdown & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load business value metrics');
  return data;
}

export async function fetchAdminMenu(token: string): Promise<MenuItem[]> {
  const res = await fetch('/api/admin/menu', { headers: authHeaders(token) });
  const data = await parseJson<{ items: MenuItem[]; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load admin menu');
  return data.items;
}

export async function createMenuItem(input: CreateMenuItemInput, token: string): Promise<MenuItem> {
  const res = await fetch('/api/admin/menu', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ item: MenuItem; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to create menu item');
  return data.item;
}

export async function updateMenuItem(
  id: string,
  input: UpdateMenuItemInput,
  token: string
): Promise<MenuItem> {
  const res = await fetch(`/api/admin/menu/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ item: MenuItem; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to update menu item');
  return data.item;
}

export async function cancelOrder(
  orderId: string,
  reason: string,
  token: string
): Promise<OrdersResponse & { order: Order }> {
  const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ reason }),
  });
  const data = await parseJson<{ order: Order; summary: DailySummary; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to cancel order');
  return { orders: [], summary: data.summary, order: data.order };
}

export async function fetchAdminUsers(token: string): Promise<PublicUser[]> {
  const res = await fetch('/api/admin/users', { headers: authHeaders(token) });
  const data = await parseJson<{ users: PublicUser[]; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load users');
  return data.users;
}

export async function createAdminUser(
  input: {
    username: string;
    password: string;
    role: UserRole;
    officeName?: string;
    email?: string;
  },
  token: string
): Promise<PublicUser> {
  const res = await fetch('/api/admin/users', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ user: PublicUser; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to create user');
  return data.user;
}

export async function updateAdminUser(
  id: string,
  patch: { role?: UserRole; isActive?: boolean; password?: string; officeName?: string | null },
  token: string
): Promise<PublicUser> {
  const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{ user: PublicUser; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to update user');
  return data.user;
}

export async function fetchAuditLogs(token: string): Promise<AdminAuditLog[]> {
  const res = await fetch('/api/admin/audit-logs', { headers: authHeaders(token) });
  const data = await parseJson<{ logs: AdminAuditLog[]; error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? 'Failed to load audit logs');
  return data.logs;
}
