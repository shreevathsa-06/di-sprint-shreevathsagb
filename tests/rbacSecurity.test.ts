import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import {
  InMemoryAuditLogRepository,
  InMemoryMenuRepository,
  InMemoryOrderRepository,
  InMemoryUserRepository,
} from '../server/db/repository';
import { istTimeToUtcDate } from '../server/db/seed';
import { AuthService, hashPassword } from '../server/services/authService';

describe('RBAC, Authentication & Security Tests', () => {
  const sampleDate = '2026-12-11';
  const sessionSecret = 'test-rbac-secret-key';

  async function setupTestApp() {
    const repo = new InMemoryOrderRepository();
    const menuRepo = new InMemoryMenuRepository();
    const userRepo = new InMemoryUserRepository();
    const auditRepo = new InMemoryAuditLogRepository();

    const adminUser = await userRepo.createUser({
      username: 'admin_user',
      passwordHash: hashPassword('StrongPass123!'),
      role: 'ADMIN',
      isActive: true,
    });
    const officeUser = await userRepo.createUser({
      username: 'hebbal_office',
      passwordHash: hashPassword('OfficePass123!'),
      role: 'OFFICE',
      officeName: 'Hebbal Tech Park',
      isActive: true,
    });
    const kitchenAUser = await userRepo.createUser({
      username: 'kitchen_a_staff',
      passwordHash: hashPassword('KitchenAPass123!'),
      role: 'KITCHEN_A',
      isActive: true,
    });
    const kitchenBUser = await userRepo.createUser({
      username: 'kitchen_b_staff',
      passwordHash: hashPassword('KitchenBPass123!'),
      role: 'KITCHEN_B',
      isActive: true,
    });

    const app = createApp({
      repository: repo,
      menuRepository: menuRepo,
      userRepository: userRepo,
      auditRepository: auditRepo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 9, 10),
      autoSeedOfficialSample: false,
      isProduction: false,
      sessionSecret,
    });

    const loginAs = async (username: string, password: string) => {
      const res = await request(app).post('/api/auth/login').send({ username, password });
      return res.body.token as string;
    };

    const adminToken = await loginAs('admin_user', 'StrongPass123!');
    const officeToken = await loginAs('hebbal_office', 'OfficePass123!');
    const kitchenAToken = await loginAs('kitchen_a_staff', 'KitchenAPass123!');
    const kitchenBToken = await loginAs('kitchen_b_staff', 'KitchenBPass123!');

    return {
      app,
      repo,
      userRepo,
      auditRepo,
      adminUser,
      officeUser,
      kitchenAUser,
      kitchenBUser,
      adminToken,
      officeToken,
      kitchenAToken,
      kitchenBToken,
    };
  }

  it('1. unauthenticated users cannot access admin APIs (401)', async () => {
    const { app } = await setupTestApp();
    expect((await request(app).get(`/api/orders?date=${sampleDate}`)).status).toBe(401);
    expect((await request(app).get(`/api/business-value?date=${sampleDate}`)).status).toBe(401);
    expect((await request(app).get('/api/admin/users')).status).toBe(401);
    expect((await request(app).get('/api/admin/audit-logs')).status).toBe(401);
    expect((await request(app).post('/api/admin/menu').send({ name: 'X', category: 'VEG', priceInr: 50 })).status).toBe(401);
  });

  it('2. office users cannot access admin APIs (403)', async () => {
    const { app, officeToken } = await setupTestApp();
    const res = await request(app)
      .get(`/api/orders?date=${sampleDate}`)
      .set('Authorization', `Bearer ${officeToken}`);
    expect(res.status).toBe(403);

    const bv = await request(app)
      .get(`/api/business-value?date=${sampleDate}`)
      .set('Authorization', `Bearer ${officeToken}`);
    expect(bv.status).toBe(403);
  });

  it('3. office users can view only their own office order history', async () => {
    const { app, officeToken } = await setupTestApp();

    await request(app).post('/api/orders').send({
      officeName: 'Hebbal Tech Park',
      contactPerson: 'Asha',
      contactPhone: '9876543210',
      orderDate: sampleDate,
      vegQty: 20,
      nonVegQty: 0,
    });
    await request(app).post('/api/orders').send({
      officeName: 'Another Private Office',
      contactPerson: 'Ravi',
      contactPhone: '9876500000',
      orderDate: sampleDate,
      vegQty: 15,
      nonVegQty: 5,
    });

    const historyRes = await request(app)
      .get('/api/office/orders')
      .set('Authorization', `Bearer ${officeToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.orders).toHaveLength(1);
    expect(historyRes.body.orders[0].officeName).toBe('Hebbal Tech Park');
  });

  it('4 & 5. Kitchen A cannot access Kitchen B APIs and Kitchen B cannot access Kitchen A APIs (403)', async () => {
    const { app, kitchenAToken, kitchenBToken } = await setupTestApp();

    const aToB = await request(app)
      .get(`/api/kitchen/b/orders?date=${sampleDate}`)
      .set('Authorization', `Bearer ${kitchenAToken}`);
    expect(aToB.status).toBe(403);

    const bToA = await request(app)
      .get(`/api/kitchen/a/orders?date=${sampleDate}`)
      .set('Authorization', `Bearer ${kitchenBToken}`);
    expect(bToA.status).toBe(403);
  });

  it('6 & 7. kitchen staff cannot change menu prices or cancel orders (403)', async () => {
    const { app, kitchenAToken } = await setupTestApp();

    const menuRes = await request(app)
      .post('/api/admin/menu')
      .set('Authorization', `Bearer ${kitchenAToken}`)
      .send({ name: 'Test', category: 'VEG', priceInr: 50 });
    expect(menuRes.status).toBe(403);

    const cancelRes = await request(app)
      .post('/api/admin/orders/ord-0001/cancel')
      .set('Authorization', `Bearer ${kitchenAToken}`)
      .send({ reason: 'Unauthorized attempt' });
    expect(cancelRes.status).toBe(403);
  });

  it('8. office users cannot modify administrative roles (403)', async () => {
    const { app, officeToken, officeUser } = await setupTestApp();

    const res = await request(app)
      .patch(`/api/admin/users/${officeUser.id}`)
      .set('Authorization', `Bearer ${officeToken}`)
      .send({ role: 'ADMIN' });
    expect(res.status).toBe(403);
  });

  it('9. forged or tampered token with elevated role is rejected (401)', async () => {
    const { app, officeUser } = await setupTestApp();
    const forgedPayload = Buffer.from(
      JSON.stringify({
        sub: officeUser.id,
        username: officeUser.username,
        role: 'ADMIN',
        officeName: null,
        exp: Date.now() + 60000,
      }),
      'utf8'
    ).toString('base64url');
    const forgedToken = `${forgedPayload}.invalid_signature`;

    const res = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${forgedToken}`);
    expect(res.status).toBe(401);
  });

  it('10. Kitchen A cannot update prep status of a Kitchen B order', async () => {
    const { app, kitchenAToken } = await setupTestApp();

    // Order 1 -> Kitchen A, Order 2 -> Kitchen B
    await request(app).post('/api/orders').send({
      officeName: 'Office 1',
      orderDate: sampleDate,
      vegQty: 20,
      nonVegQty: 0,
    });
    const order2 = await request(app).post('/api/orders').send({
      officeName: 'Office 2',
      orderDate: sampleDate,
      vegQty: 20,
      nonVegQty: 0,
    });
    expect(order2.body.order.assignedKitchen).toBe('Kitchen B');

    const crossKitchenUpdate = await request(app)
      .patch(`/api/kitchen/a/orders/${order2.body.order.id}/prep`)
      .set('Authorization', `Bearer ${kitchenAToken}`)
      .send({ prepStatus: 'STARTED' });
    expect(crossKitchenUpdate.status).toBe(400);
  });

  it('11. unauthorized reset requests are rejected (401 / 403)', async () => {
    const { app, officeToken } = await setupTestApp();

    const unauth = await request(app).post('/api/orders/reset-official-sample').send({});
    expect(unauth.status).toBe(401);

    const officeAttempt = await request(app)
      .post('/api/orders/reset-official-sample')
      .set('Authorization', `Bearer ${officeToken}`)
      .send({});
    expect(officeAttempt.status).toBe(403);
  });

  it('12. deactivated staff accounts cannot access protected operations (403)', async () => {
    const { app, adminToken, kitchenAToken, kitchenAUser } = await setupTestApp();

    const deact = await request(app)
      .patch(`/api/admin/users/${kitchenAUser.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deact.status).toBe(200);

    const res = await request(app)
      .get(`/api/kitchen/a/orders?date=${sampleDate}`)
      .set('Authorization', `Bearer ${kitchenAToken}`);
    expect(res.status).toBe(403);
  });

  it('13. expired or logged-out sessions are rejected (401)', async () => {
    const { app, userRepo, auditRepo, adminUser, adminToken } = await setupTestApp();

    // Logout revokes token
    await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${adminToken}`);
    const afterLogout = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterLogout.status).toBe(401);

    // Expired token
    const authService = new AuthService(userRepo, auditRepo, sessionSecret);
    const expiredToken = authService.signToken(adminUser, -1000);
    const afterExpiry = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(afterExpiry.status).toBe(401);
  });

  it('14 & 15. authorized admin actions succeed and produce audit records', async () => {
    const { app, adminToken } = await setupTestApp();

    const createRes = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'new_kitchen_lead',
        password: 'Password123!',
        role: 'KITCHEN_A',
      });
    expect(createRes.status).toBe(201);

    const logsRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.logs.some((l: { action: string }) => l.action === 'USER_CREATED')).toBe(true);
    expect(logsRes.body.logs.some((l: { action: string }) => l.action === 'LOGIN_SUCCESS')).toBe(true);
  });

  it('enforces login rate limiting after repeated failed attempts (429)', async () => {
    const { app } = await setupTestApp();
    for (let i = 0; i < 5; i += 1) {
      const fail = await request(app)
        .post('/api/auth/login')
        .send({ username: 'admin_user', password: 'WrongPassword' });
      expect(fail.status).toBe(401);
    }

    const locked = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin_user', password: 'StrongPass123!' });
    expect(locked.status).toBe(429);
  });
});
