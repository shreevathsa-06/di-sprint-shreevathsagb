import crypto from 'node:crypto';
import type { PublicUser, UserRole } from '../../shared/types.js';
import type { AuditLogRepository, UserRepository } from '../db/repository.js';

export class AuthError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
  }
}

export class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RateLimitError';
  }
}

export interface SessionTokenPayload {
  sub: string;
  username: string;
  role: UserRole;
  officeName: string | null;
  exp: number;
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 5;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hexHash] = storedHash.split(':');
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export class AuthService {
  private readonly signingSecret: string;
  private readonly revokedTokens = new Set<string>();
  private readonly failedAttempts = new Map<string, number[]>();

  constructor(
    private readonly userRepo: UserRepository,
    private readonly auditRepo: AuditLogRepository,
    signingSecret?: string
  ) {
    this.signingSecret =
      signingSecret?.trim() ||
      process.env.SESSION_SECRET?.trim() ||
      crypto.randomBytes(32).toString('hex');
  }

  /**
   * Bootstraps the initial admin account from environment variables if configured
   * and no account with that username exists yet. Never hardcodes credentials.
   */
  async ensureBootstrapAdminFromEnv(): Promise<void> {
    const username = process.env.ADMIN_USERNAME?.trim();
    const password = process.env.ADMIN_PASSWORD;
    if (!username || !password) return;

    const existing = await this.userRepo.findByUsername(username);
    if (!existing) {
      await this.userRepo.createUser({
        username,
        passwordHash: hashPassword(password),
        role: 'ADMIN',
        isActive: true,
      });
    }
  }

  private checkRateLimit(key: string): void {
    const now = Date.now();
    const recent = (this.failedAttempts.get(key) ?? []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS
    );
    this.failedAttempts.set(key, recent);
    if (recent.length >= MAX_FAILED_ATTEMPTS) {
      throw new RateLimitError(
        'Too many failed login attempts. Please wait 15 minutes before trying again.'
      );
    }
  }

  private recordFailedAttempt(key: string): void {
    const now = Date.now();
    const recent = (this.failedAttempts.get(key) ?? []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS
    );
    recent.push(now);
    this.failedAttempts.set(key, recent);
  }

  private clearFailedAttempts(key: string): void {
    this.failedAttempts.delete(key);
  }

  signToken(user: PublicUser, ttlMs: number = SESSION_TTL_MS): string {
    const payload: SessionTokenPayload = {
      sub: user.id,
      username: user.username,
      role: user.role,
      officeName: user.officeName,
      exp: Date.now() + ttlMs,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  async verifyToken(token: string): Promise<PublicUser> {
    if (!token || this.revokedTokens.has(token)) {
      throw new AuthError('Session is invalid or has been logged out.', 401);
    }

    const parts = token.split('.');
    if (parts.length !== 2) {
      throw new AuthError('Malformed session token.', 401);
    }

    const [encoded, providedSig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(encoded)
      .digest('base64url');

    const bufProvided = Buffer.from(providedSig, 'utf8');
    const bufExpected = Buffer.from(expectedSig, 'utf8');
    if (bufProvided.length !== bufExpected.length || !crypto.timingSafeEqual(bufProvided, bufExpected)) {
      throw new AuthError('Invalid session signature.', 401);
    }

    let payload: SessionTokenPayload;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    } catch {
      throw new AuthError('Invalid session payload.', 401);
    }

    if (!payload.exp || Date.now() > payload.exp) {
      throw new AuthError('Session has expired. Please log in again.', 401);
    }

    // Always look up authoritative user state & role from database (never trust client claims)
    const user = await this.userRepo.findById(payload.sub);
    if (!user) {
      throw new AuthError('User account no longer exists.', 401);
    }
    if (!user.isActive) {
      throw new AuthError('Account is deactivated. Contact an administrator.', 403);
    }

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

  async login(
    username: string,
    password: string,
    clientIp = 'unknown'
  ): Promise<{ token: string; user: PublicUser }> {
    const cleanUsername = username.trim();
    const rateKey = `${clientIp}:${cleanUsername.toLowerCase()}`;
    this.checkRateLimit(rateKey);

    if (!cleanUsername || !password) {
      this.recordFailedAttempt(rateKey);
      throw new AuthError('Username and password are required.', 400);
    }

    const account = await this.userRepo.findByUsername(cleanUsername);
    if (!account || !verifyPassword(password, account.passwordHash)) {
      this.recordFailedAttempt(rateKey);
      await this.auditRepo.record({
        actorId: cleanUsername,
        actorRole: 'SYSTEM',
        action: 'LOGIN_FAILED',
        targetRecord: cleanUsername,
        beforeValue: null,
        afterValue: { clientIp },
      });
      throw new AuthError('Invalid username or password.', 401);
    }

    if (!account.isActive) {
      throw new AuthError('Account is deactivated. Contact an administrator.', 403);
    }

    this.clearFailedAttempts(rateKey);
    const publicUser: PublicUser = {
      id: account.id,
      username: account.username,
      email: account.email,
      role: account.role,
      officeName: account.officeName,
      isActive: account.isActive,
      createdAt: account.createdAt,
    };

    const token = this.signToken(publicUser);
    await this.auditRepo.record({
      actorId: publicUser.id,
      actorRole: publicUser.role,
      action: 'LOGIN_SUCCESS',
      targetRecord: publicUser.username,
      beforeValue: null,
      afterValue: { role: publicUser.role },
    });

    return { token, user: publicUser };
  }

  async logout(token: string, actor?: PublicUser): Promise<void> {
    if (token) {
      this.revokedTokens.add(token);
    }
    if (actor) {
      await this.auditRepo.record({
        actorId: actor.id,
        actorRole: actor.role,
        action: 'LOGOUT',
        targetRecord: actor.username,
        beforeValue: null,
        afterValue: null,
      });
    }
  }
}
