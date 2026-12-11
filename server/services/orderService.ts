import { DAILY_CAPACITY_BOXES, KITCHENS, getCutoffConfig, type CutoffConfig } from '../../shared/config.js';
import { evaluateCutoff, getIstDateParts, validateOrderInput } from '../../shared/validation.js';
import type {
  ActualOperationalMetrics,
  DailySummary,
  DailyTrendPoint,
  KitchenName,
  KitchenTotals,
  Order,
  OrderAuditLog,
  OrderSource,
  PrepStatus,
} from '../../shared/types.js';
import type {
  AtomicCreateOrderItemInput,
  MenuRepository,
  OrderRepository,
} from '../db/repository.js';
import {
  EXTRA_DEMO_SPECS,
  OFFICIAL_SAMPLE_SPECS,
  istTimeToUtcDate,
  type SeedOrderSpec,
} from '../db/seed.js';

export class ValidationError extends Error {
  public readonly errors: Record<string, string>;
  constructor(message: string, errors: Record<string, string>) {
    super(message);
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

export class DuplicateOrderError extends Error {
  public readonly existingOrder: Order;
  public readonly isIdempotentReplay: boolean;

  constructor(message: string, existingOrder: Order, isIdempotentReplay: boolean) {
    super(message);
    this.name = 'DuplicateOrderError';
    this.existingOrder = existingOrder;
    this.isIdempotentReplay = isIdempotentReplay;
  }
}

export class OrderNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrderNotFoundError';
  }
}

/**
 * Least-loaded kitchen assignment rule:
 * Assigns each accepted order to the kitchen with fewer total accepted boxes
 * for that date. Ties go to Kitchen A.
 */
export function assignKitchen(existingOrdersForDate: readonly Order[]): KitchenName {
  const totals: Record<KitchenName, number> = {
    'Kitchen A': 0,
    'Kitchen B': 0,
  };

  for (const order of existingOrdersForDate) {
    if (order.status === 'ACCEPTED' && order.assignedKitchen) {
      totals[order.assignedKitchen] += order.totalQty;
    }
  }

  return totals['Kitchen A'] <= totals['Kitchen B'] ? 'Kitchen A' : 'Kitchen B';
}

/**
 * Computes all daily kitchen and overall summary metrics from accepted orders only.
 * Both rejected and cancelled orders are excluded from all preparation totals and revenue.
 */
export function calculateDailySummary(
  orders: readonly Order[],
  orderDate: string
): DailySummary {
  const kitchens: Record<KitchenName, KitchenTotals> = {
    'Kitchen A': {
      kitchen: 'Kitchen A',
      vegBoxes: 0,
      nonVegBoxes: 0,
      totalBoxes: 0,
      orderCount: 0,
      revenueInr: 0,
    },
    'Kitchen B': {
      kitchen: 'Kitchen B',
      vegBoxes: 0,
      nonVegBoxes: 0,
      totalBoxes: 0,
      orderCount: 0,
      revenueInr: 0,
    },
  };

  let acceptedOrdersCount = 0;
  let rejectedOrdersCount = 0;
  let cancelledOrdersCount = 0;
  let acceptedVegBoxes = 0;
  let acceptedNonVegBoxes = 0;
  let actualRevenueInr = 0;

  for (const order of orders) {
    if (order.status === 'ACCEPTED') {
      acceptedOrdersCount += 1;
      acceptedVegBoxes += order.vegQty;
      acceptedNonVegBoxes += order.nonVegQty;
      const orderRev = order.grandTotalInr ?? 0;
      actualRevenueInr += orderRev;

      if (order.assignedKitchen && KITCHENS.includes(order.assignedKitchen)) {
        const k = kitchens[order.assignedKitchen];
        k.vegBoxes += order.vegQty;
        k.nonVegBoxes += order.nonVegQty;
        k.totalBoxes += order.totalQty;
        k.orderCount += 1;
        k.revenueInr = Math.round((k.revenueInr + orderRev) * 100) / 100;
      }
    } else if (order.status === 'REJECTED') {
      rejectedOrdersCount += 1;
    } else if (order.status === 'CANCELLED') {
      cancelledOrdersCount += 1;
    }
  }

  const totalAcceptedBoxes = acceptedVegBoxes + acceptedNonVegBoxes;
  const remainingCapacity = Math.max(0, DAILY_CAPACITY_BOXES - totalAcceptedBoxes);
  const overCapacityBy = Math.max(0, totalAcceptedBoxes - DAILY_CAPACITY_BOXES);

  return {
    orderDate,
    totalOrdersReceived: orders.length,
    acceptedOrdersCount,
    rejectedOrdersCount,
    cancelledOrdersCount,
    acceptedVegBoxes,
    acceptedNonVegBoxes,
    totalAcceptedBoxes,
    actualRevenueInr: Math.round(actualRevenueInr * 100) / 100,
    dailyCapacity: DAILY_CAPACITY_BOXES,
    remainingCapacity,
    overCapacityBy,
    kitchens,
  };
}

export interface SubmitOrderOptions {
  now?: Date;
  cutoffConfig?: CutoffConfig;
  source?: OrderSource;
  idempotencyKey?: string;
  enforceSameDay?: boolean;
}

export class OrderService {
  constructor(
    private readonly repo: OrderRepository,
    private readonly menuRepo?: MenuRepository
  ) {}

  async getOrdersAndSummary(orderDate: string): Promise<{
    orders: Order[];
    summary: DailySummary;
  }> {
    const orders = await this.repo.listByDate(orderDate);
    const summary = calculateDailySummary(orders, orderDate);
    return { orders, summary };
  }

  async getKitchenOrders(
    orderDate: string,
    kitchen: KitchenName
  ): Promise<{ orders: Order[]; totals: KitchenTotals }> {
    const orders = await this.repo.listByKitchen(orderDate, kitchen);
    const summary = calculateDailySummary(orders, orderDate);
    return { orders, totals: summary.kitchens[kitchen] };
  }

  async getOfficeOrders(officeName: string): Promise<Order[]> {
    return this.repo.listByOffice(officeName);
  }

  async updateKitchenPrepStatus(
    orderId: string,
    kitchen: KitchenName,
    prepStatus: PrepStatus,
    actor: string
  ): Promise<Order> {
    if (prepStatus !== 'PENDING' && prepStatus !== 'STARTED' && prepStatus !== 'COMPLETED') {
      throw new ValidationError('Invalid preparation status.', {
        prepStatus: 'Status must be PENDING, STARTED, or COMPLETED.',
      });
    }
    const existing = await this.repo.findById(orderId);
    if (!existing) {
      throw new OrderNotFoundError(`Order "${orderId}" was not found.`);
    }
    if (existing.status !== 'ACCEPTED' || existing.assignedKitchen !== kitchen) {
      throw new ValidationError(
        `Order "${orderId}" is not an accepted order assigned to ${kitchen}.`,
        { kitchen: 'Access denied for this kitchen.' }
      );
    }
    const updated = await this.repo.updatePrepStatus(orderId, prepStatus, actor);
    if (!updated) {
      throw new OrderNotFoundError(`Order "${orderId}" was not found.`);
    }
    return updated;
  }

  async getOrderDetails(orderId: string): Promise<{
    order: Order;
    auditLogs: OrderAuditLog[];
  }> {
    const order = await this.repo.findById(orderId);
    if (!order) {
      throw new OrderNotFoundError(`Order "${orderId}" was not found.`);
    }
    const auditLogs = await this.repo.getAuditLogs(orderId);
    return { order, auditLogs };
  }

  async submitOrder(
    rawInput: unknown,
    options: SubmitOrderOptions = {}
  ): Promise<{ order: Order; accepted: boolean; message: string }> {
    const now = options.now ?? new Date();
    const expectedOrderDateIst =
      options.enforceSameDay === false ? undefined : getIstDateParts(now).dateString;

    const validation = validateOrderInput(rawInput, { expectedOrderDateIst });
    if (!validation.valid) {
      throw new ValidationError(validation.message, validation.errors);
    }

    const { officeName, contactPerson, contactPhone, orderDate } = validation.data;
    const idempotencyKey = options.idempotencyKey ?? validation.data.idempotencyKey;

    let vegQty = validation.data.vegQty ?? 0;
    let nonVegQty = validation.data.nonVegQty ?? 0;
    let grandTotalInr = 0;
    const snapshotItems: AtomicCreateOrderItemInput[] = [];

    if (validation.data.items) {
      if (!this.menuRepo) {
        throw new ValidationError('Menu repository is not configured for item-based ordering.', {
          items: 'Menu service unavailable.',
        });
      }

      vegQty = 0;
      nonVegQty = 0;

      for (const reqItem of validation.data.items) {
        const menuItem = await this.menuRepo.findById(reqItem.menuItemId);
        if (!menuItem) {
          throw new ValidationError(`Selected menu item (${reqItem.menuItemId}) does not exist.`, {
            items: 'One or more selected menu items no longer exist.',
          });
        }
        if (!menuItem.isAvailable) {
          throw new ValidationError(`"${menuItem.name}" is currently unavailable.`, {
            items: `"${menuItem.name}" is currently unavailable.`,
          });
        }
        if (menuItem.menuDate !== null && menuItem.menuDate !== orderDate) {
          throw new ValidationError(
            `"${menuItem.name}" is only scheduled for ${menuItem.menuDate}.`,
            { items: `"${menuItem.name}" is not on the menu for ${orderDate}.` }
          );
        }

        const unitPrice = Number(menuItem.priceInr);
        const subtotal = Math.round(unitPrice * reqItem.quantity * 100) / 100;

        if (menuItem.category === 'VEG') {
          vegQty += reqItem.quantity;
        } else {
          nonVegQty += reqItem.quantity;
        }
        grandTotalInr += subtotal;

        snapshotItems.push({
          menuItemId: menuItem.id,
          itemNameSnapshot: menuItem.name,
          categorySnapshot: menuItem.category,
          unitPriceSnapshot: unitPrice,
          quantity: reqItem.quantity,
          subtotalInr: subtotal,
        });
      }

      grandTotalInr = Math.round(grandTotalInr * 100) / 100;
    }

    const cutoffConfig = options.cutoffConfig ?? getCutoffConfig();
    const cutoff = evaluateCutoff(now, cutoffConfig);

    const atomicResult = await this.repo.createOrderAtomically({
      officeName,
      contactPerson: contactPerson ?? '',
      contactPhone: contactPhone ?? '',
      orderDate,
      submittedAt: now.toISOString(),
      submittedTimeIst: cutoff.submittedTimeIst,
      vegQty,
      nonVegQty,
      grandTotalInr,
      accepted: cutoff.accepted,
      rejectionReason: cutoff.reason,
      source: options.source ?? 'LIVE',
      idempotencyKey,
      items: snapshotItems,
    });

    if (atomicResult.outcome === 'DUPLICATE_IDEMPOTENCY') {
      throw new DuplicateOrderError(
        `This order request was already processed (Order ID: ${atomicResult.order.id}).`,
        atomicResult.order,
        true
      );
    }

    if (atomicResult.outcome === 'DUPLICATE_ORDER') {
      throw new DuplicateOrderError(
        `Duplicate order detected: "${officeName}" already submitted ${vegQty} Veg and ${nonVegQty} Non-Veg for ${orderDate}.`,
        atomicResult.order,
        false
      );
    }

    const order = atomicResult.order;
    const message = cutoff.accepted
      ? `Order accepted at ${cutoff.submittedTimeIst} IST and assigned to ${order.assignedKitchen}.`
      : (cutoff.reason ?? 'Order rejected due to 10:00 AM IST cutoff.');

    return { order, accepted: cutoff.accepted, message };
  }

  async cancelOrder(
    orderId: string,
    reason: string,
    actor = 'ADMIN',
    now: Date = new Date()
  ): Promise<{ order: Order; summary: DailySummary }> {
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      throw new ValidationError('Cancellation reason must be at least 3 characters.', {
        reason: 'Please provide a brief cancellation reason.',
      });
    }

    const existing = await this.repo.findById(orderId);
    if (!existing) {
      throw new OrderNotFoundError(`Order "${orderId}" was not found.`);
    }
    if (existing.status !== 'ACCEPTED') {
      throw new ValidationError(
        `Only accepted orders can be cancelled (current status: ${existing.status}).`,
        { status: 'Order cannot be cancelled.' }
      );
    }

    const updated = await this.repo.cancelOrder(
      orderId,
      trimmedReason,
      actor,
      now.toISOString()
    );
    if (!updated) {
      throw new OrderNotFoundError(`Order "${orderId}" was not found.`);
    }

    const { summary } = await this.getOrdersAndSummary(updated.orderDate);
    return { order: updated, summary };
  }

  async getDailyTrends(): Promise<DailyTrendPoint[]> {
    const allOrders = await this.repo.listAll();
    const byDate = new Map<string, Order[]>();

    for (const order of allOrders) {
      const list = byDate.get(order.orderDate) ?? [];
      list.push(order);
      byDate.set(order.orderDate, list);
    }

    const dates = Array.from(byDate.keys()).sort();
    return dates.map((date) => {
      const summary = calculateDailySummary(byDate.get(date) ?? [], date);
      return {
        orderDate: date,
        acceptedOrdersCount: summary.acceptedOrdersCount,
        rejectedOrdersCount: summary.rejectedOrdersCount,
        cancelledOrdersCount: summary.cancelledOrdersCount,
        vegBoxes: summary.acceptedVegBoxes,
        nonVegBoxes: summary.acceptedNonVegBoxes,
        totalBoxes: summary.totalAcceptedBoxes,
        revenueInr: summary.actualRevenueInr,
      };
    });
  }

  async getActualOperationalMetrics(selectedDate: string): Promise<ActualOperationalMetrics> {
    const allOrders = await this.repo.listAll();
    const selectedDateOrders = allOrders.filter((o) => o.orderDate === selectedDate);
    const selectedSummary = calculateDailySummary(selectedDateOrders, selectedDate);

    const acceptedAll = allOrders.filter((o) => o.status === 'ACCEPTED');
    const uniqueDates = new Set(allOrders.map((o) => o.orderDate));

    let allVeg = 0;
    let allNonVeg = 0;
    let allRevenue = 0;
    let allPricedCount = 0;

    for (const o of acceptedAll) {
      allVeg += o.vegQty;
      allNonVeg += o.nonVegQty;
      if ((o.grandTotalInr ?? 0) > 0) {
        allRevenue += o.grandTotalInr;
        allPricedCount += 1;
      }
    }

    const selectedPricedCount = selectedDateOrders.filter(
      (o) => o.status === 'ACCEPTED' && (o.grandTotalInr ?? 0) > 0
    ).length;

    return {
      selectedDate: {
        orderDate: selectedDate,
        acceptedOrders: selectedSummary.acceptedOrdersCount,
        totalBoxesPrepared: selectedSummary.totalAcceptedBoxes,
        vegBoxes: selectedSummary.acceptedVegBoxes,
        nonVegBoxes: selectedSummary.acceptedNonVegBoxes,
        actualRevenueInr: selectedSummary.actualRevenueInr,
        pricedOrdersCount: selectedPricedCount,
      },
      allRecorded: {
        daysWithOrders: uniqueDates.size,
        acceptedOrders: acceptedAll.length,
        totalBoxesPrepared: allVeg + allNonVeg,
        vegBoxes: allVeg,
        nonVegBoxes: allNonVeg,
        actualRevenueInr: Math.round(allRevenue * 100) / 100,
        pricedOrdersCount: allPricedCount,
      },
    };
  }

  async seedOrders(
    orderDate: string,
    specs: readonly SeedOrderSpec[],
    resetAllForDate = false
  ): Promise<void> {
    if (resetAllForDate) {
      await this.repo.clearByDate(orderDate);
    }

    for (const spec of specs) {
      const submittedAt = istTimeToUtcDate(orderDate, spec.istHour, spec.istMinute);
      try {
        await this.submitOrder(
          {
            officeName: spec.officeName,
            orderDate,
            vegQty: spec.vegQty,
            nonVegQty: spec.nonVegQty,
          },
          {
            now: submittedAt,
            source: spec.source,
            enforceSameDay: true,
          }
        );
      } catch (err) {
        if (err instanceof DuplicateOrderError) {
          continue;
        }
        throw err;
      }
    }
  }

  async ensureOfficialSampleSeeded(orderDate: string): Promise<void> {
    const existing = await this.repo.listByDate(orderDate);
    if (existing.length === 0) {
      await this.seedOrders(orderDate, OFFICIAL_SAMPLE_SPECS, false);
    }
  }

  async resetToOfficialSample(orderDate: string): Promise<void> {
    await this.seedOrders(orderDate, OFFICIAL_SAMPLE_SPECS, true);
  }

  async addExtraDemoOrders(orderDate: string): Promise<void> {
    await this.seedOrders(orderDate, EXTRA_DEMO_SPECS, false);
  }
}
