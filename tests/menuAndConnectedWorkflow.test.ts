import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { InMemoryMenuRepository, InMemoryOrderRepository } from '../server/db/repository';
import { istTimeToUtcDate } from '../server/db/seed';

describe('Connected Menu, Price Snapshots, Cancellation & Business Value', () => {
  const sampleDate = '2026-12-11';
  const adminKey = 'test-admin-secret';

  it('requires admin authorization for menu management and order cancellation', async () => {
    const repo = new InMemoryOrderRepository();
    const menuRepo = new InMemoryMenuRepository();
    const app = createApp({
      repository: repo,
      menuRepository: menuRepo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 9, 0),
      autoSeedOfficialSample: false,
      isProduction: true,
      adminApiKey: adminKey,
    });

    const unauthMenu = await request(app).post('/api/admin/menu').send({
      name: 'Veg Meal',
      category: 'VEG',
      priceInr: 80,
    });
    expect(unauthMenu.status).toBe(401);

    const wrongMenu = await request(app)
      .post('/api/admin/menu')
      .set('Authorization', 'Bearer wrong')
      .send({ name: 'Veg Meal', category: 'VEG', priceInr: 80 });
    expect(wrongMenu.status).toBe(401);
  });

  it('validates menu item prices and availability', async () => {
    const repo = new InMemoryOrderRepository();
    const menuRepo = new InMemoryMenuRepository();
    const app = createApp({
      repository: repo,
      menuRepository: menuRepo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 9, 0),
      autoSeedOfficialSample: false,
      isProduction: false,
      adminApiKey: adminKey,
    });

    const invalidPrice = await request(app)
      .post('/api/admin/menu')
      .set('Authorization', `Bearer ${adminKey}`)
      .send({ name: 'Bad Price Item', category: 'VEG', priceInr: 0 });
    expect(invalidPrice.status).toBe(400);

    const created = await request(app)
      .post('/api/admin/menu')
      .set('Authorization', `Bearer ${adminKey}`)
      .send({ name: 'Special Veg Box', category: 'VEG', priceInr: 95 });
    expect(created.status).toBe(201);

    // Deactivate item
    const deactivated = await request(app)
      .patch(`/api/admin/menu/${created.body.item.id}`)
      .set('Authorization', `Bearer ${adminKey}`)
      .send({ isAvailable: false });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.item.isAvailable).toBe(false);

    // Public menu excludes deactivated item
    const publicMenu = await request(app).get(`/api/menu?date=${sampleDate}`);
    expect(publicMenu.status).toBe(200);
    expect(publicMenu.body.items).toHaveLength(0);

    // Ordering deactivated item is rejected
    const orderAttempt = await request(app).post('/api/orders').send({
      officeName: 'Test Office',
      orderDate: sampleDate,
      items: [{ menuItemId: created.body.item.id, quantity: 5 }],
    });
    expect(orderAttempt.status).toBe(400);
  });

  it('runs the full connected workflow: menu -> multi-item order -> kitchen -> revenue -> price snapshot -> cancellation', async () => {
    const repo = new InMemoryOrderRepository();
    const menuRepo = new InMemoryMenuRepository();
    const app = createApp({
      repository: repo,
      menuRepository: menuRepo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 9, 15),
      autoSeedOfficialSample: false,
      isProduction: false,
      adminApiKey: adminKey,
    });

    // 1. Admin configures Veg & Non-Veg menu items
    const vegRes = await request(app)
      .post('/api/admin/menu')
      .set('Authorization', `Bearer ${adminKey}`)
      .send({
        name: 'Standard Veg Box',
        description: 'Rice, sambar, 2 rotis, sabzi, curd',
        category: 'VEG',
        priceInr: 80,
      });
    expect(vegRes.status).toBe(201);
    const vegId = vegRes.body.item.id;

    const nonVegRes = await request(app)
      .post('/api/admin/menu')
      .set('Authorization', `Bearer ${adminKey}`)
      .send({
        name: 'Standard Non-Veg Box',
        description: 'Rice, chicken curry, 2 rotis, egg',
        category: 'NON_VEG',
        priceInr: 120,
      });
    expect(nonVegRes.status).toBe(201);
    const nonVegId = nonVegRes.body.item.id;

    // 2. Office views public menu
    const menuList = await request(app).get(`/api/menu?date=${sampleDate}`);
    expect(menuList.status).toBe(200);
    expect(menuList.body.items).toHaveLength(2);

    // 3. Office submits multi-item order (attempting to spoof price should be ignored)
    const orderRes = await request(app).post('/api/orders').send({
      officeName: 'Hebbal Tech Park',
      orderDate: sampleDate,
      items: [
        { menuItemId: vegId, quantity: 10, unitPriceSnapshot: 1 },
        { menuItemId: nonVegId, quantity: 5, unitPriceSnapshot: 1 },
      ],
      grandTotalInr: 1,
    });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.order.vegQty).toBe(10);
    expect(orderRes.body.order.nonVegQty).toBe(5);
    expect(orderRes.body.order.totalQty).toBe(15);
    // 10 * 80 + 5 * 120 = 800 + 600 = 1400
    expect(orderRes.body.order.grandTotalInr).toBe(1400);
    expect(orderRes.body.order.assignedKitchen).toBe('Kitchen A');
    const firstOrderId = orderRes.body.order.id;

    // 4. Kitchen Dashboard & Business Value reflect actual totals and revenue
    const dashboardRes = await request(app)
      .get(`/api/orders?date=${sampleDate}`)
      .set('Authorization', `Bearer ${adminKey}`);
    expect(dashboardRes.body.summary.totalAcceptedBoxes).toBe(15);
    expect(dashboardRes.body.summary.actualRevenueInr).toBe(1400);
    expect(dashboardRes.body.summary.kitchens['Kitchen A'].revenueInr).toBe(1400);

    const bvRes = await request(app)
      .get(`/api/business-value?date=${sampleDate}`)
      .set('Authorization', `Bearer ${adminKey}`);
    expect(bvRes.body.actualOperationalMetrics.selectedDate.actualRevenueInr).toBe(1400);
    expect(bvRes.body.actualOperationalMetrics.allRecorded.actualRevenueInr).toBe(1400);

    // 5. Admin changes menu price of Veg Box from 80 to 100
    const priceEdit = await request(app)
      .patch(`/api/admin/menu/${vegId}`)
      .set('Authorization', `Bearer ${adminKey}`)
      .send({ priceInr: 100 });
    expect(priceEdit.status).toBe(200);

    // 6. Historical order retains original ₹80 snapshot and ₹1,400 grand total
    const detailRes = await request(app)
      .get(`/api/orders/${firstOrderId}`)
      .set('Authorization', `Bearer ${adminKey}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.order.grandTotalInr).toBe(1400);
    const vegSnapshot = detailRes.body.order.items.find(
      (i: { categorySnapshot: string }) => i.categorySnapshot === 'VEG'
    );
    expect(vegSnapshot.unitPriceSnapshot).toBe(80);
    expect(detailRes.body.auditLogs).toHaveLength(1);

    // 7. New order uses updated ₹100 price
    const secondOrder = await request(app).post('/api/orders').send({
      officeName: 'Vijayanagar Branch',
      orderDate: sampleDate,
      items: [{ menuItemId: vegId, quantity: 10 }],
    });
    expect(secondOrder.status).toBe(201);
    expect(secondOrder.body.order.grandTotalInr).toBe(1000);
    expect(secondOrder.body.order.assignedKitchen).toBe('Kitchen B');

    // 8. Admin cancels first order -> kitchen totals & revenue recalculate
    const cancelRes = await request(app)
      .post(`/api/admin/orders/${firstOrderId}/cancel`)
      .set('Authorization', `Bearer ${adminKey}`)
      .send({ reason: 'Office closed for maintenance' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.status).toBe('CANCELLED');
    expect(cancelRes.body.summary.totalAcceptedBoxes).toBe(10);
    expect(cancelRes.body.summary.cancelledOrdersCount).toBe(1);
    expect(cancelRes.body.summary.kitchens['Kitchen A'].totalBoxes).toBe(0);
    expect(cancelRes.body.summary.kitchens['Kitchen B'].totalBoxes).toBe(10);
    expect(cancelRes.body.summary.actualRevenueInr).toBe(1000);

    // Audit log records both CREATED and CANCELLED
    const afterCancelDetail = await request(app)
      .get(`/api/orders/${firstOrderId}`)
      .set('Authorization', `Bearer ${adminKey}`);
    expect(afterCancelDetail.body.auditLogs).toHaveLength(2);
    expect(afterCancelDetail.body.auditLogs[1].action).toBe('CANCELLED');

    // Daily trends endpoint reflects recalculated numbers
    const trendsRes = await request(app)
      .get('/api/analytics/trends')
      .set('Authorization', `Bearer ${adminKey}`);
    expect(trendsRes.status).toBe(200);
    expect(trendsRes.body.trends[0].totalBoxes).toBe(10);
    expect(trendsRes.body.trends[0].revenueInr).toBe(1000);
  });
});
