import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import {
  ConfigurationError,
  InMemoryOrderRepository,
  createDefaultRepository,
  type OrderRepository,
} from '../server/db/repository';
import { istTimeToUtcDate } from '../server/db/seed';

describe('Backend API Integration & Security Tests', () => {
  const sampleDate = '2026-12-11';
  const originalNodeEnv = process.env.NODE_ENV;
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;

    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;

    if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
  });

  it('accepts a valid order before 10:00 AM IST (HTTP 201)', async () => {
    const repo = new InMemoryOrderRepository();
    const app = createApp({
      repository: repo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 9, 12),
      autoSeedOfficialSample: false,
      isProduction: false,
    });

    const res = await request(app).post('/api/orders').send({
      officeName: 'Hebbal software office',
      orderDate: sampleDate,
      vegQty: 40,
      nonVegQty: 20,
    });

    expect(res.status).toBe(201);
    expect(res.body.accepted).toBe(true);
    expect(res.body.order.status).toBe('ACCEPTED');
    expect(res.body.order.totalQty).toBe(60);
    expect(res.body.order.assignedKitchen).toBe('Kitchen A');
  });

  it('rejects a late order at or after 10:00 AM IST (HTTP 422) even if client spoofs timestamp', async () => {
    const repo = new InMemoryOrderRepository();
    const app = createApp({
      repository: repo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 10, 4),
      autoSeedOfficialSample: false,
      isProduction: false,
    });

    const res = await request(app).post('/api/orders').send({
      officeName: 'Law college office',
      orderDate: sampleDate,
      vegQty: 0,
      nonVegQty: 10,
      submittedAt: istTimeToUtcDate(sampleDate, 8, 0).toISOString(),
    });

    expect(res.status).toBe(422);
    expect(res.body.accepted).toBe(false);
    expect(res.body.order.status).toBe('REJECTED');
    expect(res.body.order.assignedKitchen).toBeNull();
    expect(res.body.error).toContain('10:04 AM IST');
  });

  it('returns HTTP 400 for invalid input payloads', async () => {
    const repo = new InMemoryOrderRepository();
    const app = createApp({
      repository: repo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 9, 0),
      autoSeedOfficialSample: false,
      isProduction: false,
    });

    const res = await request(app).post('/api/orders').send({
      officeName: '',
      orderDate: sampleDate,
      vegQty: -1,
      nonVegQty: 0,
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it('prevents simultaneous duplicate submissions with Idempotency-Key (201 + 409)', async () => {
    const repo = new InMemoryOrderRepository();
    const app = createApp({
      repository: repo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 9, 10),
      autoSeedOfficialSample: false,
      isProduction: false,
      adminApiKey: 'test-admin-key',
    });

    const payload = {
      officeName: 'Parallel Office',
      orderDate: sampleDate,
      vegQty: 15,
      nonVegQty: 5,
    };

    const [res1, res2] = await Promise.all([
      request(app).post('/api/orders').set('Idempotency-Key', 'idem-123').send(payload),
      request(app).post('/api/orders').set('Idempotency-Key', 'idem-123').send(payload),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const summaryRes = await request(app)
      .get(`/api/orders?date=${sampleDate}`)
      .set('Authorization', 'Bearer test-admin-key');
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.summary.totalAcceptedBoxes).toBe(20);
  });

  it('returns dashboard totals via GET /api/orders for authorized admin', async () => {
    const repo = new InMemoryOrderRepository();
    const app = createApp({
      repository: repo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 9, 0),
      autoSeedOfficialSample: true,
      isProduction: false,
      adminApiKey: 'test-admin-key',
    });

    const res = await request(app)
      .get(`/api/orders?date=${sampleDate}`)
      .set('Authorization', 'Bearer test-admin-key');
    expect(res.status).toBe(200);
    expect(res.body.summary.acceptedVegBoxes).toBe(85);
    expect(res.body.summary.acceptedNonVegBoxes).toBe(20);
    expect(res.body.summary.totalAcceptedBoxes).toBe(105);
  });

  it('returns HTTP 500 cleanly when database fails and hides internal error in production', async () => {
    const failingRepo: OrderRepository = {
      async listByDate() {
        throw new Error('Secret DB connection string leaked here');
      },
      async listByKitchen() {
        throw new Error('Secret DB connection string leaked here');
      },
      async listByOffice() {
        throw new Error('Secret DB connection string leaked here');
      },
      async listAll() {
        throw new Error('Secret DB connection string leaked here');
      },
      async findById() {
        throw new Error('Secret DB connection string leaked here');
      },
      async createOrderAtomically() {
        throw new Error('Secret DB connection string leaked here');
      },
      async updatePrepStatus() {
        throw new Error('Secret DB connection string leaked here');
      },
      async cancelOrder() {
        throw new Error('Secret DB connection string leaked here');
      },
      async getAuditLogs() {
        throw new Error('Secret DB connection string leaked here');
      },
      async clearByDate() {
        throw new Error('Secret DB connection string leaked here');
      },
    };

    const app = createApp({
      repository: failingRepo,
      nowProvider: () => istTimeToUtcDate(sampleDate, 9, 0),
      autoSeedOfficialSample: false,
      isProduction: true,
      adminApiKey: 'test-admin-key',
    });

    const res = await request(app)
      .get(`/api/orders?date=${sampleDate}`)
      .set('Authorization', 'Bearer test-admin-key');
    expect(res.status).toBe(500);
    expect(res.body.error).not.toContain('Secret DB connection string');
  });

  it('disables admin demo/reset endpoints in production (HTTP 403)', async () => {
    const repo = new InMemoryOrderRepository();
    const app = createApp({
      repository: repo,
      isProduction: true,
      enableAdminEndpoints: false,
    });

    const resetRes = await request(app).post('/api/orders/reset-official-sample').send({});
    const demoRes = await request(app).post('/api/orders/seed-extra-demo').send({});
    expect(resetRes.status).toBe(403);
    expect(demoRes.status).toBe(403);
  });

  it('protects admin endpoints with ADMIN_API_KEY (401 missing, 403 invalid, 200 valid)', async () => {
    const repo = new InMemoryOrderRepository();
    const app = createApp({
      repository: repo,
      isProduction: true,
      enableAdminEndpoints: true,
      adminApiKey: 'super-secret-admin-key',
    });

    const unauth = await request(app).post('/api/orders/reset-official-sample').send({});
    expect(unauth.status).toBe(401);

    const wrong = await request(app)
      .post('/api/orders/reset-official-sample')
      .set('Authorization', 'Bearer wrong-key')
      .send({});
    expect(wrong.status).toBe(401);

    const valid = await request(app)
      .post('/api/orders/reset-official-sample')
      .set('Authorization', 'Bearer super-secret-admin-key')
      .send({ date: sampleDate });
    expect(valid.status).toBe(200);
    expect(valid.body.summary.totalAcceptedBoxes).toBe(105);
  });

  it('fails fast in production if Supabase configuration is missing', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    expect(() => createDefaultRepository()).toThrow(ConfigurationError);
  });
});
