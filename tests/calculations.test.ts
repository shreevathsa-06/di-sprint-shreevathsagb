import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../server/db/repository';
import { OFFICIAL_SAMPLE_SPECS, istTimeToUtcDate } from '../server/db/seed';
import { OrderService, calculateDailySummary } from '../server/services/orderService';

describe('Order Totals and Kitchen Calculations', () => {
  const sampleDate = '2026-12-11';

  it('computes exact official sample totals and excludes rejected late orders', async () => {
    const repo = new InMemoryOrderRepository();
    const service = new OrderService(repo);

    await service.seedOrders(sampleDate, OFFICIAL_SAMPLE_SPECS, true);
    const { orders, summary } = await service.getOrdersAndSummary(sampleDate);

    expect(orders).toHaveLength(4);
    expect(summary.totalOrdersReceived).toBe(4);
    expect(summary.acceptedOrdersCount).toBe(3);
    expect(summary.rejectedOrdersCount).toBe(1);

    // Official expected totals from DI Sprint Pack 2027 Brief 3
    expect(summary.acceptedVegBoxes).toBe(85);
    expect(summary.acceptedNonVegBoxes).toBe(20);
    expect(summary.totalAcceptedBoxes).toBe(105);

    // Remaining capacity vs 250-box indicative daily reference
    expect(summary.dailyCapacity).toBe(250);
    expect(summary.remainingCapacity).toBe(145);
    expect(summary.overCapacityBy).toBe(0);

    expect(summary.kitchens['Kitchen A']).toEqual({
      kitchen: 'Kitchen A',
      vegBoxes: 45,
      nonVegBoxes: 0,
      totalBoxes: 45,
      orderCount: 2,
      revenueInr: 0,
    });
    expect(summary.kitchens['Kitchen B']).toEqual({
      kitchen: 'Kitchen B',
      vegBoxes: 40,
      nonVegBoxes: 20,
      totalBoxes: 60,
      orderCount: 1,
      revenueInr: 0,
    });

    const rejected = orders.find((o) => o.officeName === 'Law college office');
    expect(rejected?.status).toBe('REJECTED');
    expect(rejected?.assignedKitchen).toBeNull();
  });

  it('handles empty kitchen state with zero totals and full 250 remaining capacity', () => {
    const summary = calculateDailySummary([], sampleDate);
    expect(summary.totalOrdersReceived).toBe(0);
    expect(summary.totalAcceptedBoxes).toBe(0);
    expect(summary.remainingCapacity).toBe(250);
    expect(summary.kitchens['Kitchen A'].totalBoxes).toBe(0);
    expect(summary.kitchens['Kitchen B'].totalBoxes).toBe(0);
  });

  it('breaks equal kitchen workload ties deterministically in favour of Kitchen A and preserves existing assignments', async () => {
    const repo = new InMemoryOrderRepository();
    const service = new OrderService(repo);
    const morning = istTimeToUtcDate(sampleDate, 9, 0);

    const first = await service.submitOrder(
      { officeName: 'Office 1', orderDate: sampleDate, vegQty: 25, nonVegQty: 0 },
      { now: morning }
    );
    expect(first.order.assignedKitchen).toBe('Kitchen A');

    const second = await service.submitOrder(
      { officeName: 'Office 2', orderDate: sampleDate, vegQty: 25, nonVegQty: 0 },
      { now: morning }
    );
    expect(second.order.assignedKitchen).toBe('Kitchen B');

    // Equal workload (25 vs 25) -> tie goes to Kitchen A
    const third = await service.submitOrder(
      { officeName: 'Office 3', orderDate: sampleDate, vegQty: 10, nonVegQty: 5 },
      { now: morning }
    );
    expect(third.order.assignedKitchen).toBe('Kitchen A');

    // Verify earlier orders kept their original assignments
    const { orders } = await service.getOrdersAndSummary(sampleDate);
    expect(orders[0].assignedKitchen).toBe('Kitchen A');
    expect(orders[1].assignedKitchen).toBe('Kitchen B');
  });

  it('assigns simultaneous concurrent orders safely without stale kitchen totals', async () => {
    const repo = new InMemoryOrderRepository();
    const service = new OrderService(repo);
    const morning = istTimeToUtcDate(sampleDate, 9, 5);

    const results = await Promise.all([
      service.submitOrder(
        { officeName: 'Concurrent A', orderDate: sampleDate, vegQty: 30, nonVegQty: 0 },
        { now: morning }
      ),
      service.submitOrder(
        { officeName: 'Concurrent B', orderDate: sampleDate, vegQty: 30, nonVegQty: 0 },
        { now: morning }
      ),
      service.submitOrder(
        { officeName: 'Concurrent C', orderDate: sampleDate, vegQty: 20, nonVegQty: 0 },
        { now: morning }
      ),
      service.submitOrder(
        { officeName: 'Concurrent D', orderDate: sampleDate, vegQty: 20, nonVegQty: 0 },
        { now: morning }
      ),
    ]);

    expect(results.every((r) => r.accepted)).toBe(true);
    const { summary } = await service.getOrdersAndSummary(sampleDate);
    expect(summary.kitchens['Kitchen A'].totalBoxes).toBe(50);
    expect(summary.kitchens['Kitchen B'].totalBoxes).toBe(50);
  });

  it('tracks overCapacityBy when accepted orders exceed 250 indicative boxes without rejecting valid orders', async () => {
    const repo = new InMemoryOrderRepository();
    const service = new OrderService(repo);
    const morning = istTimeToUtcDate(sampleDate, 9, 0);

    const res = await service.submitOrder(
      { officeName: 'Large Campus', orderDate: sampleDate, vegQty: 200, nonVegQty: 80 },
      { now: morning }
    );
    expect(res.accepted).toBe(true);

    const { summary } = await service.getOrdersAndSummary(sampleDate);
    expect(summary.totalAcceptedBoxes).toBe(280);
    expect(summary.remainingCapacity).toBe(0);
    expect(summary.overCapacityBy).toBe(30);
  });
});
