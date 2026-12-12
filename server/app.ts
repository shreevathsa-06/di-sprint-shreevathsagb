import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import {
  getCutoffConfig,
  getMaxBoxesPerOrder,
  isProductionEnvironment,
} from '../shared/config.js';
import type { KitchenName, PrepStatus, PublicUser, UserRole } from '../shared/types.js';
import { evaluateCutoff, getIstDateParts } from '../shared/validation.js';
import { calculateBusinessValue } from '../shared/businessValue.js';
import {
  InMemoryAuditLogRepository,
  InMemoryMenuRepository,
  InMemoryUserRepository,
  createDefaultAuditRepository,
  createDefaultMenuRepository,
  createDefaultRepository,
  createDefaultUserRepository,
  type AuditLogRepository,
  type MenuRepository,
  type OrderRepository,
  type UserRepository,
} from './db/repository.js';
import { getTodayIstDate } from './db/seed.js';
import { AuthError, AuthService, RateLimitError, hashPassword } from './services/authService.js';
import { MenuService, NotFoundError } from './services/menuService.js';
import {
  DuplicateOrderError,
  OrderNotFoundError,
  OrderService,
  ValidationError,
} from './services/orderService.js';

export interface CreateAppOptions {
  repository?: OrderRepository;
  menuRepository?: MenuRepository;
  userRepository?: UserRepository;
  auditRepository?: AuditLogRepository;
  nowProvider?: () => Date;
  autoSeedOfficialSample?: boolean;
  isProduction?: boolean;
  adminApiKey?: string;
  enableAdminEndpoints?: boolean;
  sessionSecret?: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
  authToken?: string;
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const xAdminKey = req.header('x-admin-key');
  if (xAdminKey) {
    return xAdminKey.trim();
  }
  return null;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const isProd = options.isProduction ?? isProductionEnvironment();
  const repo = options.repository ?? createDefaultRepository();
  const menuRepo =
    options.menuRepository ??
    (options.repository ? new InMemoryMenuRepository() : createDefaultMenuRepository());
  const userRepo =
    options.userRepository ??
    (options.repository ? new InMemoryUserRepository() : createDefaultUserRepository());
  const auditRepo =
    options.auditRepository ??
    (options.repository ? new InMemoryAuditLogRepository() : createDefaultAuditRepository());

  const menuService = new MenuService(menuRepo);
  const orderService = new OrderService(repo, menuRepo);
  const authService = new AuthService(userRepo, auditRepo, options.sessionSecret);
  const nowProvider = options.nowProvider ?? (() => new Date());
  const autoSeed = options.autoSeedOfficialSample ?? !isProd;
  const adminApiKey = options.adminApiKey ?? process.env.ADMIN_API_KEY?.trim() ?? '';
  const adminEnabledInProd =
    options.enableAdminEndpoints ?? process.env.ENABLE_ADMIN_ENDPOINTS === 'true';
  const demoActionsEnabled = !isProd || (adminEnabledInProd && adminApiKey.length > 0);

  // Bootstrap initial admin from environment variables if configured (never hardcoded)
  const bootstrapPromise = authService.ensureBootstrapAdminFromEnv().catch((err) => {
    console.error('[Bootstrap Admin Error]', err instanceof Error ? err.message : err);
  });

  const allowedOrigins = (process.env.ALLOWED_ORIGIN ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins.length > 0 ? allowedOrigins : isProd ? false : true,
    })
  );
  app.use(express.json({ limit: '32kb' }));

  // Safe request logger (never logs headers, tokens, or request bodies)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    res.on('finish', () => {
      if (process.env.NODE_ENV !== 'test') {
        const duration = Date.now() - start;
        console.log(`${req.method} ${req.path} ${res.statusCode} ${duration}ms`);
      }
    });
    next();
  });

  async function authenticate(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please log in.' });
      return;
    }

    // Optional server-to-server ADMIN_API_KEY support if explicitly configured
    if (adminApiKey && safeTimingEqual(token, adminApiKey)) {
      req.authUser = {
        id: 'system-admin-key',
        username: 'AdminKey',
        email: null,
        role: 'ADMIN',
        officeName: null,
        isActive: true,
        createdAt: new Date(0).toISOString(),
      };
      req.authToken = token;
      next();
      return;
    }

    try {
      const user = await authService.verifyToken(token);
      req.authUser = user;
      req.authToken = token;
      next();
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  }

  function requireRole(...allowedRoles: UserRole[]) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      void authenticate(req, res, () => {
        const user = req.authUser;
        if (!user) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }
        if (!allowedRoles.includes(user.role)) {
          res.status(403).json({
            error: `Access denied: ${user.role} role is not authorized for this resource.`,
          });
          return;
        }
        next();
      });
    };
  }

  function requireDemoEnabled(req: Request, res: Response, next: NextFunction) {
    if (isProd && !adminEnabledInProd) {
      res.status(403).json({
        error: 'Administrative demo and reset endpoints are disabled in production.',
      });
      return;
    }
    requireRole('ADMIN')(req as AuthenticatedRequest, res, next);
  }

  // ==================== PUBLIC ROUTES ====================

  app.get('/api/health', (_req: Request, res: Response) => {
    const now = nowProvider();
    const ist = getIstDateParts(now);
    const cutoff = evaluateCutoff(now, getCutoffConfig());

    res.json({
      status: 'ok',
      serverTimeUtc: now.toISOString(),
      serverDateIst: ist.dateString,
      serverTimeIst: ist.formattedTime,
      cutoffTimeIst: cutoff.cutoffTimeIst,
      isOrderingOpen: cutoff.accepted,
      demoActionsEnabled: !isProd && demoActionsEnabled,
      maxBoxesPerOrder: getMaxBoxesPerOrder(),
    });
  });

  app.get('/api/menu', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawDate = req.query.date;
      if (rawDate !== undefined && (typeof rawDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate))) {
        res.status(400).json({ error: 'Query parameter "date" must be in YYYY-MM-DD format.' });
        return;
      }

      const targetDate =
        typeof rawDate === 'string' ? rawDate : getIstDateParts(nowProvider()).dateString;

      if (autoSeed) {
        await menuService.ensureDemoMenuSeeded();
      }

      const items = await menuService.listMenu({ date: targetDate, onlyAvailable: true });
      res.json({ items, date: targetDate });
    } catch (err) {
      next(err);
    }
  });

  // Public office order submission (strictly validated + 10 AM IST server cutoff)
  app.post('/api/orders', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const now = nowProvider();
      const headerIdempotencyKey = req.header('idempotency-key')?.trim();

      const result = await orderService.submitOrder(req.body, {
        now,
        source: 'LIVE',
        ...(headerIdempotencyKey ? { idempotencyKey: headerIdempotencyKey } : {}),
      });

      if (!result.accepted) {
        res.status(422).json({
          accepted: false,
          error: result.message,
          order: result.order,
        });
        return;
      }

      res.status(201).json({
        accepted: true,
        message: result.message,
        order: result.order,
      });
    } catch (err) {
      next(err);
    }
  });

  // ==================== AUTHENTICATION ROUTES ====================

  app.post('/api/auth/login', async (req: Request, res: Response, next: NextFunction) => {
    try {
      await bootstrapPromise;
      const username = typeof req.body?.username === 'string' ? req.body.username : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const clientIp = req.ip ?? 'unknown';

      const result = await authService.login(username, password, clientIp);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', authenticate, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      await authService.logout(req.authToken ?? '', req.authUser);
      res.json({ loggedOut: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', authenticate, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  // ==================== OFFICE PROTECTED ROUTES ====================

  app.get(
    '/api/office/orders',
    requireRole('OFFICE', 'ADMIN'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const user = req.authUser!;
        if (user.role === 'OFFICE') {
          if (!user.officeName) {
            res.status(403).json({ error: 'Office account is not bound to an office name.' });
            return;
          }
          const orders = await orderService.getOfficeOrders(user.officeName);
          res.json({ orders, officeName: user.officeName });
          return;
        }

        const requestedOffice = typeof req.query.officeName === 'string' ? req.query.officeName : '';
        const orders = requestedOffice
          ? await orderService.getOfficeOrders(requestedOffice)
          : [];
        res.json({ orders, officeName: requestedOffice });
      } catch (err) {
        next(err);
      }
    }
  );

  // ==================== KITCHEN STAFF PROTECTED ROUTES ====================

  function createKitchenRoutes(kitchenSlug: 'a' | 'b', kitchenName: KitchenName, requiredRole: UserRole) {
    app.get(
      `/api/kitchen/${kitchenSlug}/orders`,
      requireRole(requiredRole, 'ADMIN'),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const rawDate = req.query.date;
          const targetDate =
            typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
              ? rawDate
              : getIstDateParts(nowProvider()).dateString;

          const data = await orderService.getKitchenOrders(targetDate, kitchenName);
          res.json({ ...data, orderDate: targetDate, kitchen: kitchenName });
        } catch (err) {
          next(err);
        }
      }
    );

    app.patch(
      `/api/kitchen/${kitchenSlug}/orders/:id/prep`,
      requireRole(requiredRole, 'ADMIN'),
      async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        try {
          const prepStatus = req.body?.prepStatus as PrepStatus;
          const order = await orderService.updateKitchenPrepStatus(
            String(req.params.id),
            kitchenName,
            prepStatus,
            req.authUser?.username ?? requiredRole
          );
          res.json({ order });
        } catch (err) {
          next(err);
        }
      }
    );
  }

  createKitchenRoutes('a', 'Kitchen A', 'KITCHEN_A');
  createKitchenRoutes('b', 'Kitchen B', 'KITCHEN_B');

  // ==================== ADMIN-ONLY DASHBOARD & MANAGEMENT ROUTES ====================

  app.get(
    '/api/orders',
    requireRole('ADMIN'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawDate = req.query.date;
        if (rawDate !== undefined && (typeof rawDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate))) {
          res.status(400).json({ error: 'Query parameter "date" must be in YYYY-MM-DD format.' });
          return;
        }

        const requestedDate =
          typeof rawDate === 'string' ? rawDate : getIstDateParts(nowProvider()).dateString;

        if (autoSeed) {
          await orderService.ensureOfficialSampleSeeded(requestedDate);
        }

        const data = await orderService.getOrdersAndSummary(requestedDate);
        res.json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/orders/:id',
    requireRole('ADMIN'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orderId = String(req.params.id);
        const details = await orderService.getOrderDetails(orderId);
        res.json(details);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/analytics/trends',
    requireRole('ADMIN'),
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const trends = await orderService.getDailyTrends();
        res.json({ trends });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/business-value',
    requireRole('ADMIN'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawDate = req.query.date;
        const targetDate =
          typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
            ? rawDate
            : getIstDateParts(nowProvider()).dateString;

        const actualMetrics = await orderService.getActualOperationalMetrics(targetDate);
        res.json(calculateBusinessValue(undefined, actualMetrics));
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/admin/menu',
    requireRole('ADMIN'),
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        if (autoSeed) {
          await menuService.ensureDemoMenuSeeded();
        }
        const items = await menuService.listMenu();
        res.json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/admin/menu',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const item = await menuService.createMenuItem(req.body);
        await auditRepo.record({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'MENU_ITEM_CREATED',
          targetRecord: item.id,
          beforeValue: null,
          afterValue: { name: item.name, category: item.category, priceInr: item.priceInr },
        });
        res.status(201).json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/admin/menu/:id',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id);
        const before = await menuRepo.findById(id);
        const item = await menuService.updateMenuItem(id, req.body);
        await auditRepo.record({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: before && before.priceInr !== item.priceInr ? 'MENU_PRICE_CHANGED' : 'MENU_ITEM_UPDATED',
          targetRecord: item.id,
          beforeValue: before ? { priceInr: before.priceInr, isAvailable: before.isAvailable } : null,
          afterValue: { priceInr: item.priceInr, isAvailable: item.isAvailable },
        });
        res.json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/admin/orders/:id/cancel',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const orderId = String(req.params.id);
        const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
        const result = await orderService.cancelOrder(
          orderId,
          reason,
          req.authUser!.username,
          nowProvider()
        );
        await auditRepo.record({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'ORDER_CANCELLED',
          targetRecord: orderId,
          beforeValue: { status: 'ACCEPTED' },
          afterValue: { status: 'CANCELLED', reason },
        });
        res.json({
          message: 'Order cancelled and kitchen totals recalculated.',
          ...result,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Admin User Management
  app.get(
    '/api/admin/users',
    requireRole('ADMIN'),
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const users = await userRepo.listUsers();
        res.json({ users });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/admin/users',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        const role = req.body?.role as UserRole;
        const officeName =
          typeof req.body?.officeName === 'string' ? req.body.officeName.trim() : null;
        const email = typeof req.body?.email === 'string' ? req.body.email.trim() : null;

        if (username.length < 2 || password.length < 6) {
          throw new ValidationError(
            'Username (min 2 chars) and password (min 6 chars) are required.',
            { user: 'Invalid username or password length.' }
          );
        }
        if (role !== 'ADMIN' && role !== 'OFFICE' && role !== 'KITCHEN_A' && role !== 'KITCHEN_B') {
          throw new ValidationError('Invalid user role.', { role: 'Unsupported role.' });
        }
        if (role === 'OFFICE' && (!officeName || officeName.length < 2)) {
          throw new ValidationError('Office accounts must specify an officeName.', {
            officeName: 'Office name is required for OFFICE role.',
          });
        }

        const created = await userRepo.createUser({
          username,
          email,
          passwordHash: hashPassword(password),
          role,
          officeName: role === 'OFFICE' ? officeName : null,
          isActive: true,
        });

        await auditRepo.record({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'USER_CREATED',
          targetRecord: created.id,
          beforeValue: null,
          afterValue: { username: created.username, role: created.role, officeName: created.officeName },
        });

        res.status(201).json({ user: created });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/admin/users/:id',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id);
        const before = await userRepo.findById(id);
        if (!before) {
          res.status(404).json({ error: `User "${id}" was not found.` });
          return;
        }

        const patch: { role?: UserRole; isActive?: boolean; passwordHash?: string; officeName?: string | null } = {};
        if (req.body?.role !== undefined) {
          const r = req.body.role as UserRole;
          if (r !== 'ADMIN' && r !== 'OFFICE' && r !== 'KITCHEN_A' && r !== 'KITCHEN_B') {
            throw new ValidationError('Invalid user role.', { role: 'Unsupported role.' });
          }
          patch.role = r;
        }
        if (typeof req.body?.isActive === 'boolean') {
          patch.isActive = req.body.isActive;
        }
        if (typeof req.body?.password === 'string' && req.body.password.length >= 6) {
          patch.passwordHash = hashPassword(req.body.password);
        }
        if (req.body?.officeName !== undefined) {
          patch.officeName = typeof req.body.officeName === 'string' ? req.body.officeName.trim() : null;
        }

        const updated = await userRepo.updateUser(id, patch);
        await auditRepo.record({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: patch.isActive !== undefined && patch.isActive !== before.isActive
            ? (patch.isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED')
            : 'USER_UPDATED',
          targetRecord: id,
          beforeValue: { role: before.role, isActive: before.isActive },
          afterValue: { role: updated?.role, isActive: updated?.isActive },
        });

        res.json({ user: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/admin/audit-logs',
    requireRole('ADMIN'),
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const logs = await auditRepo.listRecent(200);
        res.json({ logs });
      } catch (err) {
        next(err);
      }
    }
  );

  // Protected Demo / Reset Endpoints (disabled in production by default)
  app.post(
    '/api/admin/menu/seed-demo',
    requireDemoEnabled,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const items = await menuService.seedDemoMenu();
        await auditRepo.record({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'DEMO_MENU_SEEDED',
          targetRecord: 'menu_items',
          beforeValue: null,
          afterValue: { count: items.length },
        });
        res.json({ message: 'Demo menu items loaded.', items });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/orders/reset-official-sample',
    requireDemoEnabled,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (!demoActionsEnabled) {
          res.status(403).json({ error: 'Demo actions are disabled.' });
          return;
        }

        const targetDate =
          typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date)
            ? req.body.date
            : getTodayIstDate();

        await orderService.resetToOfficialSample(targetDate);
        await auditRepo.record({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'ADMIN_RESET_SAMPLE',
          targetRecord: targetDate,
          beforeValue: null,
          afterValue: { orderDate: targetDate },
        });
        const data = await orderService.getOrdersAndSummary(targetDate);
        res.json({
          message: `Reset ${targetDate} to the 4 Official Sample Orders.`,
          ...data,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/orders/seed-extra-demo',
    requireDemoEnabled,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (!demoActionsEnabled) {
          res.status(403).json({ error: 'Demo actions are disabled.' });
          return;
        }

        const targetDate =
          typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date)
            ? req.body.date
            : getTodayIstDate();

        await orderService.addExtraDemoOrders(targetDate);
        await auditRepo.record({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'ADMIN_SEED_EXTRA_DEMO',
          targetRecord: targetDate,
          beforeValue: null,
          afterValue: { orderDate: targetDate },
        });
        const data = await orderService.getOrdersAndSummary(targetDate);
        res.json({
          message: `Added extra demo orders for ${targetDate}.`,
          ...data,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Unknown API route handler
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized error handling (never leaks stack traces or secrets in production)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof RateLimitError) {
      res.status(429).json({ error: err.message });
      return;
    }
    if (err instanceof AuthError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof ValidationError) {
      res.status(400).json({ error: err.message, errors: err.errors });
      return;
    }
    if (err instanceof DuplicateOrderError) {
      res.status(409).json({
        error: err.message,
        duplicate: true,
        isIdempotentReplay: err.isIdempotentReplay,
        existingOrder: err.existingOrder,
      });
      return;
    }
    if (err instanceof OrderNotFoundError || err instanceof NotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }

    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }

    const message = err instanceof Error ? err.message : 'Internal server error';
    if (process.env.NODE_ENV !== 'test') {
      console.error('[API Error]', message);
    }

    res.status(500).json({
      error: isProd
        ? 'An unexpected server error occurred. Please try again later.'
        : `Server error: ${message}`,
    });
  });

  return app;
}
