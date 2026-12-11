export type OrderStatus = 'ACCEPTED' | 'REJECTED' | 'CANCELLED';

export type PrepStatus = 'PENDING' | 'STARTED' | 'COMPLETED';

export type KitchenName = 'Kitchen A' | 'Kitchen B';

export type OrderSource = 'OFFICIAL_SAMPLE' | 'DEMO_EXTRA' | 'LIVE';

export type MenuCategory = 'VEG' | 'NON_VEG';

export type MenuSource = 'DEMO' | 'ADMIN';

export type UserRole = 'ADMIN' | 'OFFICE' | 'KITCHEN_A' | 'KITCHEN_B';

export interface PublicUser {
  id: string;
  username: string;
  email: string | null;
  role: UserRole;
  officeName: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface UserAccount extends PublicUser {
  passwordHash: string;
}

export interface AdminAuditLog {
  id: string;
  actorId: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  targetRecord: string;
  beforeValue: Record<string, unknown> | null;
  afterValue: Record<string, unknown> | null;
  createdAt: string;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  category: MenuCategory;
  priceInr: number;
  isAvailable: boolean;
  menuDate: string | null; // YYYY-MM-DD for daily-specific menu, or null for all dates
  source: MenuSource;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMenuItemInput {
  name: string;
  description?: string;
  category: MenuCategory;
  priceInr: number;
  isAvailable?: boolean;
  menuDate?: string | null;
}

export interface UpdateMenuItemInput {
  name?: string;
  description?: string;
  category?: MenuCategory;
  priceInr?: number;
  isAvailable?: boolean;
  menuDate?: string | null;
}

export interface OrderItem {
  id: string;
  orderId: string;
  menuItemId: string | null;
  itemNameSnapshot: string;
  categorySnapshot: MenuCategory;
  unitPriceSnapshot: number;
  quantity: number;
  subtotalInr: number;
}

export interface OrderAuditLog {
  id: string;
  orderId: string;
  action: 'CREATED' | 'CANCELLED' | 'PREP_UPDATED';
  actor: string;
  reason: string | null;
  createdAt: string;
}

export interface Order {
  id: string;
  officeName: string;
  contactPerson: string;
  contactPhone: string;
  orderDate: string; // YYYY-MM-DD (Asia/Kolkata)
  submittedAt: string; // ISO 8601 UTC timestamp
  submittedTimeIst: string; // e.g. "9:12 AM"
  vegQty: number;
  nonVegQty: number;
  totalQty: number;
  grandTotalInr: number;
  status: OrderStatus;
  prepStatus: PrepStatus;
  assignedKitchen: KitchenName | null;
  rejectionReason: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  source: OrderSource;
  idempotencyKey?: string | null;
  items: OrderItem[];
}

export interface OrderItemRequest {
  menuItemId: string;
  quantity: number;
}

export interface CreateOrderInput {
  officeName: string;
  contactPerson?: string;
  contactPhone?: string;
  orderDate: string;
  vegQty?: number;
  nonVegQty?: number;
  items?: OrderItemRequest[];
  idempotencyKey?: string;
}

export interface KitchenTotals {
  kitchen: KitchenName;
  vegBoxes: number;
  nonVegBoxes: number;
  totalBoxes: number;
  orderCount: number;
  revenueInr: number;
}

export interface DailySummary {
  orderDate: string;
  totalOrdersReceived: number;
  acceptedOrdersCount: number;
  rejectedOrdersCount: number;
  cancelledOrdersCount: number;
  acceptedVegBoxes: number;
  acceptedNonVegBoxes: number;
  totalAcceptedBoxes: number;
  actualRevenueInr: number;
  dailyCapacity: number;
  remainingCapacity: number;
  overCapacityBy: number;
  kitchens: Record<KitchenName, KitchenTotals>;
}

export interface DailyTrendPoint {
  orderDate: string;
  acceptedOrdersCount: number;
  rejectedOrdersCount: number;
  cancelledOrdersCount: number;
  vegBoxes: number;
  nonVegBoxes: number;
  totalBoxes: number;
  revenueInr: number;
}

export interface ActualOperationalMetrics {
  selectedDate: {
    orderDate: string;
    acceptedOrders: number;
    totalBoxesPrepared: number;
    vegBoxes: number;
    nonVegBoxes: number;
    actualRevenueInr: number;
    pricedOrdersCount: number;
  };
  allRecorded: {
    daysWithOrders: number;
    acceptedOrders: number;
    totalBoxesPrepared: number;
    vegBoxes: number;
    nonVegBoxes: number;
    actualRevenueInr: number;
    pricedOrdersCount: number;
  };
}

export interface ServerClockInfo {
  serverTimeUtc: string;
  serverDateIst: string;
  serverTimeIst: string;
  cutoffTimeIst: string;
  isOrderingOpen: boolean;
  demoActionsEnabled: boolean;
  maxBoxesPerOrder: number;
}
