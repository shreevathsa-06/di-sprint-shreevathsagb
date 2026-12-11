import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isProductionEnvironment } from '../../shared/config.js';
import type {
  AdminAuditLog,
  CreateMenuItemInput,
  KitchenName,
  MenuCategory,
  MenuItem,
  MenuSource,
  Order,
  OrderAuditLog,
  OrderItem,
  OrderSource,
  OrderStatus,
  PrepStatus,
  PublicUser,
  UpdateMenuItemInput,
  UserAccount,
  UserRole,
} from '../../shared/types.js';

export interface AtomicCreateOrderItemInput {
  menuItemId: string | null;
  itemNameSnapshot: string;
  categorySnapshot: MenuCategory;
  unitPriceSnapshot: number;
  quantity: number;
  subtotalInr: number;
}

export interface AtomicCreateOrderParams {
  officeName: string;
  contactPerson: string;
  contactPhone: string;
  orderDate: string;
  submittedAt: string;
  submittedTimeIst: string;
  vegQty: number;
  nonVegQty: number;
  grandTotalInr: number;
  accepted: boolean;
  rejectionReason: string | null;
  source: OrderSource;
  idempotencyKey?: string;
  items: AtomicCreateOrderItemInput[];
}

export type AtomicCreateOrderResult =
  | { outcome: 'CREATED'; order: Order }
  | { outcome: 'DUPLICATE_IDEMPOTENCY'; order: Order }
  | { outcome: 'DUPLICATE_ORDER'; order: Order };

export interface OrderRepository {
  listByDate(orderDate: string): Promise<Order[]>;
  listByKitchen(orderDate: string, kitchen: KitchenName): Promise<Order[]>;
  listByOffice(officeName: string): Promise<Order[]>;
  listAll(): Promise<Order[]>;
  findById(orderId: string): Promise<Order | null>;
  createOrderAtomically(params: AtomicCreateOrderParams): Promise<AtomicCreateOrderResult>;
  updatePrepStatus(orderId: string, prepStatus: PrepStatus, actor: string): Promise<Order | null>;
  cancelOrder(
    orderId: string,
    reason: string,
    actor: string,
    cancelledAt: string
  ): Promise<Order | null>;
  getAuditLogs(orderId: string): Promise<OrderAuditLog[]>;
  clearByDate(orderDate: string, sourceFilter?: OrderSource): Promise<void>;
}

export interface MenuRepository {
  listMenuItems(options?: { date?: string; onlyAvailable?: boolean }): Promise<MenuItem[]>;
  findById(id: string): Promise<MenuItem | null>;
  create(input: CreateMenuItemInput, source?: MenuSource): Promise<MenuItem>;
  update(id: string, input: UpdateMenuItemInput): Promise<MenuItem | null>;
  clearDemoItems(): Promise<void>;
}

export interface CreateUserParams {
  username: string;
  email?: string | null;
  passwordHash: string;
  role: UserRole;
  officeName?: string | null;
  isActive?: boolean;
}

export interface UpdateUserParams {
  role?: UserRole;
  isActive?: boolean;
  passwordHash?: string;
  officeName?: string | null;
}

export interface UserRepository {
  listUsers(): Promise<PublicUser[]>;
  findById(id: string): Promise<UserAccount | null>;
  findByUsername(username: string): Promise<UserAccount | null>;
  createUser(params: CreateUserParams): Promise<PublicUser>;
  updateUser(id: string, params: UpdateUserParams): Promise<PublicUser | null>;
}

export interface AuditLogRepository {
  record(entry: Omit<AdminAuditLog, 'id' | 'createdAt'>): Promise<AdminAuditLog>;
  listRecent(limit?: number): Promise<AdminAuditLog[]>;
}

export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

function normalizeOfficeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function toPublicUser(user: UserAccount): PublicUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    officeName: user.officeName,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

export class InMemoryOrderRepository implements OrderRepository {
  private orders: Order[] = [];
  private auditLogs: OrderAuditLog[] = [];
  private counter = 1;
  private itemCounter = 1;
  private auditCounter = 1;
  private mutex: Promise<void> = Promise.resolve();

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.mutex;
    this.mutex = prev.then(() => next);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async listByDate(orderDate: string): Promise<Order[]> {
    return this.orders
      .filter((o) => o.orderDate === orderDate)
      .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  }

  async listByKitchen(orderDate: string, kitchen: KitchenName): Promise<Order[]> {
    return this.orders
      .filter(
        (o) =>
          o.orderDate === orderDate &&
          o.assignedKitchen === kitchen &&
          o.status === 'ACCEPTED'
      )
      .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  }

  async listByOffice(officeName: string): Promise<Order[]> {
    const target = normalizeOfficeName(officeName);
    return this.orders
      .filter((o) => normalizeOfficeName(o.officeName) === target)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  async listAll(): Promise<Order[]> {
    return [...this.orders].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  }

  async findById(orderId: string): Promise<Order | null> {
    return this.orders.find((o) => o.id === orderId) ?? null;
  }

  async createOrderAtomically(params: AtomicCreateOrderParams): Promise<AtomicCreateOrderResult> {
    return this.withLock(async () => {
      const trimmedKey = params.idempotencyKey?.trim();
      if (trimmedKey) {
        const existingByKey = this.orders.find((o) => o.idempotencyKey === trimmedKey);
        if (existingByKey) {
          return { outcome: 'DUPLICATE_IDEMPOTENCY', order: existingByKey };
        }
      }

      const targetOffice = normalizeOfficeName(params.officeName);
      const existingDuplicate = this.orders.find(
        (o) =>
          o.orderDate === params.orderDate &&
          o.status !== 'CANCELLED' &&
          normalizeOfficeName(o.officeName) === targetOffice &&
          o.vegQty === params.vegQty &&
          o.nonVegQty === params.nonVegQty
      );
      if (existingDuplicate) {
        return { outcome: 'DUPLICATE_ORDER', order: existingDuplicate };
      }

      let assignedKitchen: KitchenName | null = null;
      if (params.accepted) {
        let kitchenATotal = 0;
        let kitchenBTotal = 0;
        for (const order of this.orders) {
          if (order.orderDate === params.orderDate && order.status === 'ACCEPTED') {
            if (order.assignedKitchen === 'Kitchen A') kitchenATotal += order.totalQty;
            if (order.assignedKitchen === 'Kitchen B') kitchenBTotal += order.totalQty;
          }
        }
        assignedKitchen = kitchenATotal <= kitchenBTotal ? 'Kitchen A' : 'Kitchen B';
      }

      const orderId = `ord-${String(this.counter++).padStart(4, '0')}`;
      const items: OrderItem[] = params.items.map((item) => ({
        id: `oi-${String(this.itemCounter++).padStart(4, '0')}`,
        orderId,
        menuItemId: item.menuItemId,
        itemNameSnapshot: item.itemNameSnapshot,
        categorySnapshot: item.categorySnapshot,
        unitPriceSnapshot: item.unitPriceSnapshot,
        quantity: item.quantity,
        subtotalInr: item.subtotalInr,
      }));

      const created: Order = {
        id: orderId,
        officeName: params.officeName.trim(),
        contactPerson: params.contactPerson.trim(),
        contactPhone: params.contactPhone.trim(),
        orderDate: params.orderDate,
        submittedAt: params.submittedAt,
        submittedTimeIst: params.submittedTimeIst,
        vegQty: params.vegQty,
        nonVegQty: params.nonVegQty,
        totalQty: params.vegQty + params.nonVegQty,
        grandTotalInr: params.grandTotalInr,
        status: params.accepted ? 'ACCEPTED' : 'REJECTED',
        prepStatus: 'PENDING',
        assignedKitchen,
        rejectionReason: params.rejectionReason,
        cancelledAt: null,
        cancellationReason: null,
        source: params.source,
        idempotencyKey: trimmedKey ?? null,
        items,
      };
      this.orders.push(created);

      this.auditLogs.push({
        id: `aud-${String(this.auditCounter++).padStart(4, '0')}`,
        orderId,
        action: 'CREATED',
        actor: 'SYSTEM',
        reason: params.accepted ? 'Order accepted' : params.rejectionReason,
        createdAt: params.submittedAt,
      });

      return { outcome: 'CREATED', order: created };
    });
  }

  async updatePrepStatus(
    orderId: string,
    prepStatus: PrepStatus,
    actor: string
  ): Promise<Order | null> {
    return this.withLock(async () => {
      const idx = this.orders.findIndex((o) => o.id === orderId);
      if (idx === -1) return null;

      const updated: Order = {
        ...this.orders[idx],
        prepStatus,
      };
      this.orders[idx] = updated;

      this.auditLogs.push({
        id: `aud-${String(this.auditCounter++).padStart(4, '0')}`,
        orderId,
        action: 'PREP_UPDATED',
        actor,
        reason: `Preparation status set to ${prepStatus}`,
        createdAt: new Date().toISOString(),
      });

      return updated;
    });
  }

  async cancelOrder(
    orderId: string,
    reason: string,
    actor: string,
    cancelledAt: string
  ): Promise<Order | null> {
    return this.withLock(async () => {
      const idx = this.orders.findIndex((o) => o.id === orderId);
      if (idx === -1) return null;

      const updated: Order = {
        ...this.orders[idx],
        status: 'CANCELLED',
        cancelledAt,
        cancellationReason: reason,
      };
      this.orders[idx] = updated;

      this.auditLogs.push({
        id: `aud-${String(this.auditCounter++).padStart(4, '0')}`,
        orderId,
        action: 'CANCELLED',
        actor,
        reason,
        createdAt: cancelledAt,
      });

      return updated;
    });
  }

  async getAuditLogs(orderId: string): Promise<OrderAuditLog[]> {
    return this.auditLogs
      .filter((l) => l.orderId === orderId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async clearByDate(orderDate: string, sourceFilter?: OrderSource): Promise<void> {
    await this.withLock(async () => {
      this.orders = this.orders.filter((o) => {
        if (o.orderDate !== orderDate) return true;
        if (sourceFilter) return o.source !== sourceFilter;
        return false;
      });
    });
  }
}

export class InMemoryMenuRepository implements MenuRepository {
  private items: MenuItem[] = [];
  private counter = 1;

  async listMenuItems(options: { date?: string; onlyAvailable?: boolean } = {}): Promise<MenuItem[]> {
    return this.items
      .filter((item) => {
        if (options.onlyAvailable && !item.isAvailable) return false;
        if (options.date && item.menuDate !== null && item.menuDate !== options.date) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async findById(id: string): Promise<MenuItem | null> {
    return this.items.find((i) => i.id === id) ?? null;
  }

  async create(input: CreateMenuItemInput, source: MenuSource = 'ADMIN'): Promise<MenuItem> {
    const now = new Date().toISOString();
    const created: MenuItem = {
      id: `menu-${String(this.counter++).padStart(4, '0')}`,
      name: input.name.trim(),
      description: (input.description ?? '').trim(),
      category: input.category,
      priceInr: Number(input.priceInr),
      isAvailable: input.isAvailable ?? true,
      menuDate: input.menuDate ?? null,
      source,
      createdAt: now,
      updatedAt: now,
    };
    this.items.push(created);
    return created;
  }

  async update(id: string, input: UpdateMenuItemInput): Promise<MenuItem | null> {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) return null;

    const current = this.items[idx];
    const updated: MenuItem = {
      ...current,
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.priceInr !== undefined ? { priceInr: Number(input.priceInr) } : {}),
      ...(input.isAvailable !== undefined ? { isAvailable: input.isAvailable } : {}),
      ...(input.menuDate !== undefined ? { menuDate: input.menuDate } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.items[idx] = updated;
    return updated;
  }

  async clearDemoItems(): Promise<void> {
    this.items = this.items.filter((i) => i.source !== 'DEMO');
  }
}

export class InMemoryUserRepository implements UserRepository {
  private users: UserAccount[] = [];
  private counter = 1;

  async listUsers(): Promise<PublicUser[]> {
    return this.users.map(toPublicUser);
  }

  async findById(id: string): Promise<UserAccount | null> {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async findByUsername(username: string): Promise<UserAccount | null> {
    const target = username.trim().toLowerCase();
    return this.users.find((u) => u.username.toLowerCase() === target) ?? null;
  }

  async createUser(params: CreateUserParams): Promise<PublicUser> {
    const existing = await this.findByUsername(params.username);
    if (existing) {
      throw new Error(`Username "${params.username}" already exists.`);
    }

    const created: UserAccount = {
      id: `usr-${String(this.counter++).padStart(4, '0')}`,
      username: params.username.trim(),
      email: params.email?.trim() || null,
      passwordHash: params.passwordHash,
      role: params.role,
      officeName: params.officeName?.trim() || null,
      isActive: params.isActive ?? true,
      createdAt: new Date().toISOString(),
    };
    this.users.push(created);
    return toPublicUser(created);
  }

  async updateUser(id: string, params: UpdateUserParams): Promise<PublicUser | null> {
    const idx = this.users.findIndex((u) => u.id === id);
    if (idx === -1) return null;

    const current = this.users[idx];
    const updated: UserAccount = {
      ...current,
      ...(params.role !== undefined ? { role: params.role } : {}),
      ...(params.isActive !== undefined ? { isActive: params.isActive } : {}),
      ...(params.passwordHash !== undefined ? { passwordHash: params.passwordHash } : {}),
      ...(params.officeName !== undefined
        ? { officeName: params.officeName?.trim() || null }
        : {}),
    };
    this.users[idx] = updated;
    return toPublicUser(updated);
  }
}

export class InMemoryAuditLogRepository implements AuditLogRepository {
  private logs: AdminAuditLog[] = [];
  private counter = 1;

  async record(entry: Omit<AdminAuditLog, 'id' | 'createdAt'>): Promise<AdminAuditLog> {
    const created: AdminAuditLog = {
      ...entry,
      id: `admaud-${String(this.counter++).padStart(4, '0')}`,
      createdAt: new Date().toISOString(),
    };
    this.logs.unshift(created);
    return created;
  }

  async listRecent(limit = 100): Promise<AdminAuditLog[]> {
    return this.logs.slice(0, limit);
  }
}

// ==================== SUPABASE REPOSITORIES ====================

interface SupabaseOrderItemRow {
  id: string;
  order_id: string;
  menu_item_id: string | null;
  item_name_snapshot: string;
  category_snapshot: MenuCategory;
  unit_price_snapshot: number | string;
  quantity: number;
  subtotal_inr: number | string;
}

interface SupabaseOrderRow {
  id: string;
  office_name: string;
  contact_person?: string | null;
  contact_phone?: string | null;
  order_date: string;
  submitted_at: string;
  submitted_time_ist: string;
  veg_qty: number;
  non_veg_qty: number;
  total_qty: number;
  grand_total_inr?: number | string | null;
  status: OrderStatus;
  prep_status?: PrepStatus | null;
  assigned_kitchen: KitchenName | null;
  rejection_reason: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  source: OrderSource;
  idempotency_key?: string | null;
  order_items?: SupabaseOrderItemRow[] | null;
}

interface SupabaseMenuRow {
  id: string;
  name: string;
  description: string;
  category: MenuCategory;
  price_inr: number | string;
  is_available: boolean;
  menu_date: string | null;
  source: MenuSource;
  created_at: string;
  updated_at: string;
}

interface SupabaseAuditRow {
  id: string;
  order_id: string;
  action: 'CREATED' | 'CANCELLED' | 'PREP_UPDATED';
  actor: string;
  reason: string | null;
  created_at: string;
}

interface SupabaseUserRow {
  id: string;
  username: string;
  email: string | null;
  password_hash: string;
  role: UserRole;
  office_name: string | null;
  is_active: boolean;
  created_at: string;
}

interface SupabaseAdminAuditRow {
  id: string;
  actor_id: string;
  actor_role: UserRole | 'SYSTEM';
  action: string;
  target_record: string;
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown> | null;
  created_at: string;
}

function mapOrderItemRow(row: SupabaseOrderItemRow): OrderItem {
  return {
    id: row.id,
    orderId: row.order_id,
    menuItemId: row.menu_item_id,
    itemNameSnapshot: row.item_name_snapshot,
    categorySnapshot: row.category_snapshot,
    unitPriceSnapshot: Number(row.unit_price_snapshot),
    quantity: row.quantity,
    subtotalInr: Number(row.subtotal_inr),
  };
}

function mapRowToOrder(row: SupabaseOrderRow): Order {
  return {
    id: row.id,
    officeName: row.office_name,
    contactPerson: row.contact_person ?? '',
    contactPhone: row.contact_phone ?? '',
    orderDate: row.order_date,
    submittedAt: row.submitted_at,
    submittedTimeIst: row.submitted_time_ist,
    vegQty: row.veg_qty,
    nonVegQty: row.non_veg_qty,
    totalQty: row.total_qty,
    grandTotalInr: Number(row.grand_total_inr ?? 0),
    status: row.status,
    prepStatus: row.prep_status ?? 'PENDING',
    assignedKitchen: row.assigned_kitchen,
    rejectionReason: row.rejection_reason,
    cancelledAt: row.cancelled_at ?? null,
    cancellationReason: row.cancellation_reason ?? null,
    source: row.source,
    idempotencyKey: row.idempotency_key ?? null,
    items: (row.order_items ?? []).map(mapOrderItemRow),
  };
}

function mapMenuRow(row: SupabaseMenuRow): MenuItem {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    priceInr: Number(row.price_inr),
    isAvailable: row.is_available,
    menuDate: row.menu_date,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapUserRow(row: SupabaseUserRow): UserAccount {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    officeName: row.office_name,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

export class SupabaseOrderRepository implements OrderRepository {
  private client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
  }

  async listByDate(orderDate: string): Promise<Order[]> {
    const { data, error } = await this.client
      .from('orders')
      .select('*, order_items(*)')
      .eq('order_date', orderDate)
      .order('submitted_at', { ascending: true });

    if (error) {
      throw new Error(`Database query failed: ${error.message}`);
    }
    return ((data ?? []) as SupabaseOrderRow[]).map(mapRowToOrder);
  }

  async listByKitchen(orderDate: string, kitchen: KitchenName): Promise<Order[]> {
    const { data, error } = await this.client
      .from('orders')
      .select('*, order_items(*)')
      .eq('order_date', orderDate)
      .eq('assigned_kitchen', kitchen)
      .eq('status', 'ACCEPTED')
      .order('submitted_at', { ascending: true });

    if (error) {
      throw new Error(`Database query failed: ${error.message}`);
    }
    return ((data ?? []) as SupabaseOrderRow[]).map(mapRowToOrder);
  }

  async listByOffice(officeName: string): Promise<Order[]> {
    const { data, error } = await this.client
      .from('orders')
      .select('*, order_items(*)')
      .ilike('office_name', officeName.trim())
      .order('submitted_at', { ascending: false });

    if (error) {
      throw new Error(`Database query failed: ${error.message}`);
    }
    return ((data ?? []) as SupabaseOrderRow[]).map(mapRowToOrder);
  }

  async listAll(): Promise<Order[]> {
    const { data, error } = await this.client
      .from('orders')
      .select('*, order_items(*)')
      .order('submitted_at', { ascending: true });

    if (error) {
      throw new Error(`Database query failed: ${error.message}`);
    }
    return ((data ?? []) as SupabaseOrderRow[]).map(mapRowToOrder);
  }

  async findById(orderId: string): Promise<Order | null> {
    const { data, error } = await this.client
      .from('orders')
      .select('*, order_items(*)')
      .eq('id', orderId)
      .maybeSingle();

    if (error) {
      throw new Error(`Database query failed: ${error.message}`);
    }
    return data ? mapRowToOrder(data as SupabaseOrderRow) : null;
  }

  async createOrderAtomically(params: AtomicCreateOrderParams): Promise<AtomicCreateOrderResult> {
    const { data, error } = await this.client.rpc('create_order_atomic', {
      p_office_name: params.officeName.trim(),
      p_order_date: params.orderDate,
      p_submitted_at: params.submittedAt,
      p_submitted_time_ist: params.submittedTimeIst,
      p_veg_qty: params.vegQty,
      p_non_veg_qty: params.nonVegQty,
      p_accepted: params.accepted,
      p_rejection_reason: params.rejectionReason,
      p_source: params.source,
      p_idempotency_key: params.idempotencyKey?.trim() || null,
      p_grand_total_inr: params.grandTotalInr,
      p_items: params.items,
      p_contact_person: params.contactPerson.trim(),
      p_contact_phone: params.contactPhone.trim(),
    });

    if (error || !data) {
      throw new Error(`Atomic order creation failed: ${error?.message ?? 'Empty RPC response'}`);
    }

    const payload = data as {
      outcome: 'CREATED' | 'DUPLICATE_IDEMPOTENCY' | 'DUPLICATE_ORDER';
      order: SupabaseOrderRow;
    };

    return {
      outcome: payload.outcome,
      order: mapRowToOrder(payload.order),
    };
  }

  async updatePrepStatus(
    orderId: string,
    prepStatus: PrepStatus,
    actor: string
  ): Promise<Order | null> {
    const { data, error } = await this.client
      .from('orders')
      .update({ prep_status: prepStatus })
      .eq('id', orderId)
      .select('*, order_items(*)')
      .maybeSingle();

    if (error) {
      throw new Error(`Database update failed: ${error.message}`);
    }
    if (!data) return null;

    await this.client.from('order_audit_logs').insert({
      order_id: orderId,
      action: 'PREP_UPDATED',
      actor,
      reason: `Preparation status set to ${prepStatus}`,
    });

    return mapRowToOrder(data as SupabaseOrderRow);
  }

  async cancelOrder(
    orderId: string,
    reason: string,
    actor: string,
    cancelledAt: string
  ): Promise<Order | null> {
    const { data, error } = await this.client
      .from('orders')
      .update({
        status: 'CANCELLED',
        cancelled_at: cancelledAt,
        cancellation_reason: reason,
      })
      .eq('id', orderId)
      .select('*, order_items(*)')
      .maybeSingle();

    if (error) {
      throw new Error(`Database update failed: ${error.message}`);
    }
    if (!data) return null;

    await this.client.from('order_audit_logs').insert({
      order_id: orderId,
      action: 'CANCELLED',
      actor,
      reason,
      created_at: cancelledAt,
    });

    return mapRowToOrder(data as SupabaseOrderRow);
  }

  async getAuditLogs(orderId: string): Promise<OrderAuditLog[]> {
    const { data, error } = await this.client
      .from('order_audit_logs')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true });

    if (error) {
      throw new Error(`Database query failed: ${error.message}`);
    }

    return ((data ?? []) as SupabaseAuditRow[]).map((r) => ({
      id: r.id,
      orderId: r.order_id,
      action: r.action,
      actor: r.actor,
      reason: r.reason,
      createdAt: r.created_at,
    }));
  }

  async clearByDate(orderDate: string, sourceFilter?: OrderSource): Promise<void> {
    let query = this.client.from('orders').delete().eq('order_date', orderDate);
    if (sourceFilter) {
      query = query.eq('source', sourceFilter);
    }
    const { error } = await query;
    if (error) {
      throw new Error(`Database delete failed: ${error.message}`);
    }
  }
}

export class SupabaseMenuRepository implements MenuRepository {
  private client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
  }

  async listMenuItems(options: { date?: string; onlyAvailable?: boolean } = {}): Promise<MenuItem[]> {
    let query = this.client.from('menu_items').select('*').order('created_at', { ascending: true });
    if (options.onlyAvailable) {
      query = query.eq('is_available', true);
    }
    if (options.date) {
      query = query.or(`menu_date.is.null,menu_date.eq.${options.date}`);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Menu query failed: ${error.message}`);
    }
    return ((data ?? []) as SupabaseMenuRow[]).map(mapMenuRow);
  }

  async findById(id: string): Promise<MenuItem | null> {
    const { data, error } = await this.client
      .from('menu_items')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new Error(`Menu query failed: ${error.message}`);
    }
    return data ? mapMenuRow(data as SupabaseMenuRow) : null;
  }

  async create(input: CreateMenuItemInput, source: MenuSource = 'ADMIN'): Promise<MenuItem> {
    const { data, error } = await this.client
      .from('menu_items')
      .insert({
        name: input.name.trim(),
        description: (input.description ?? '').trim(),
        category: input.category,
        price_inr: input.priceInr,
        is_available: input.isAvailable ?? true,
        menu_date: input.menuDate ?? null,
        source,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`Menu insert failed: ${error?.message ?? 'No row returned'}`);
    }
    return mapMenuRow(data as SupabaseMenuRow);
  }

  async update(id: string, input: UpdateMenuItemInput): Promise<MenuItem | null> {
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.description !== undefined) patch.description = input.description.trim();
    if (input.category !== undefined) patch.category = input.category;
    if (input.priceInr !== undefined) patch.price_inr = input.priceInr;
    if (input.isAvailable !== undefined) patch.is_available = input.isAvailable;
    if (input.menuDate !== undefined) patch.menu_date = input.menuDate;

    const { data, error } = await this.client
      .from('menu_items')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new Error(`Menu update failed: ${error.message}`);
    }
    return data ? mapMenuRow(data as SupabaseMenuRow) : null;
  }

  async clearDemoItems(): Promise<void> {
    const { error } = await this.client.from('menu_items').delete().eq('source', 'DEMO');
    if (error) {
      throw new Error(`Menu delete failed: ${error.message}`);
    }
  }
}

export class SupabaseUserRepository implements UserRepository {
  private client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
  }

  async listUsers(): Promise<PublicUser[]> {
    const { data, error } = await this.client
      .from('user_profiles')
      .select('*')
      .order('created_at', { ascending: true });

    if (error) {
      throw new Error(`User query failed: ${error.message}`);
    }
    return ((data ?? []) as SupabaseUserRow[]).map(mapUserRow).map(toPublicUser);
  }

  async findById(id: string): Promise<UserAccount | null> {
    const { data, error } = await this.client
      .from('user_profiles')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new Error(`User query failed: ${error.message}`);
    }
    return data ? mapUserRow(data as SupabaseUserRow) : null;
  }

  async findByUsername(username: string): Promise<UserAccount | null> {
    const { data, error } = await this.client
      .from('user_profiles')
      .select('*')
      .ilike('username', username.trim())
      .maybeSingle();

    if (error) {
      throw new Error(`User query failed: ${error.message}`);
    }
    return data ? mapUserRow(data as SupabaseUserRow) : null;
  }

  async createUser(params: CreateUserParams): Promise<PublicUser> {
    const { data, error } = await this.client
      .from('user_profiles')
      .insert({
        username: params.username.trim(),
        email: params.email?.trim() || null,
        password_hash: params.passwordHash,
        role: params.role,
        office_name: params.officeName?.trim() || null,
        is_active: params.isActive ?? true,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`User creation failed: ${error?.message ?? 'No row returned'}`);
    }
    return toPublicUser(mapUserRow(data as SupabaseUserRow));
  }

  async updateUser(id: string, params: UpdateUserParams): Promise<PublicUser | null> {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (params.role !== undefined) patch.role = params.role;
    if (params.isActive !== undefined) patch.is_active = params.isActive;
    if (params.passwordHash !== undefined) patch.password_hash = params.passwordHash;
    if (params.officeName !== undefined) patch.office_name = params.officeName?.trim() || null;

    const { data, error } = await this.client
      .from('user_profiles')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new Error(`User update failed: ${error.message}`);
    }
    return data ? toPublicUser(mapUserRow(data as SupabaseUserRow)) : null;
  }
}

export class SupabaseAuditLogRepository implements AuditLogRepository {
  private client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
  }

  async record(entry: Omit<AdminAuditLog, 'id' | 'createdAt'>): Promise<AdminAuditLog> {
    const { data, error } = await this.client
      .from('admin_audit_logs')
      .insert({
        actor_id: entry.actorId,
        actor_role: entry.actorRole,
        action: entry.action,
        target_record: entry.targetRecord,
        before_value: entry.beforeValue,
        after_value: entry.afterValue,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`Audit log insert failed: ${error?.message ?? 'No row returned'}`);
    }
    const r = data as SupabaseAdminAuditRow;
    return {
      id: r.id,
      actorId: r.actor_id,
      actorRole: r.actor_role,
      action: r.action,
      targetRecord: r.target_record,
      beforeValue: r.before_value,
      afterValue: r.after_value,
      createdAt: r.created_at,
    };
  }

  async listRecent(limit = 100): Promise<AdminAuditLog[]> {
    const { data, error } = await this.client
      .from('admin_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw new Error(`Audit log query failed: ${error.message}`);
    }
    return ((data ?? []) as SupabaseAdminAuditRow[]).map((r) => ({
      id: r.id,
      actorId: r.actor_id,
      actorRole: r.actor_role,
      action: r.action,
      targetRecord: r.target_record,
      beforeValue: r.before_value,
      afterValue: r.after_value,
      createdAt: r.created_at,
    }));
  }
}

function getSupabaseCreds(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && key) return { url, key };

  if (isProductionEnvironment()) {
    throw new ConfigurationError(
      'Production database configuration is missing: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in production.'
    );
  }
  return null;
}

export function createDefaultRepository(): OrderRepository {
  const creds = getSupabaseCreds();
  return creds ? new SupabaseOrderRepository(creds.url, creds.key) : new InMemoryOrderRepository();
}

export function createDefaultMenuRepository(): MenuRepository {
  const creds = getSupabaseCreds();
  return creds ? new SupabaseMenuRepository(creds.url, creds.key) : new InMemoryMenuRepository();
}

export function createDefaultUserRepository(): UserRepository {
  const creds = getSupabaseCreds();
  return creds ? new SupabaseUserRepository(creds.url, creds.key) : new InMemoryUserRepository();
}

export function createDefaultAuditRepository(): AuditLogRepository {
  const creds = getSupabaseCreds();
  return creds
    ? new SupabaseAuditLogRepository(creds.url, creds.key)
    : new InMemoryAuditLogRepository();
}
