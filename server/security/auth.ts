import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { ScoutDatabase } from '../db/database';
import type { ScoutConfig } from '../config';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'reviewer' | 'viewer';
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

const SESSION_TTL_HOURS = 72;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function isSetupRequired(db: ScoutDatabase, config: ScoutConfig): boolean {
  if (config.adminPasscodeEnv) return false;
  const row = db.prepare('SELECT COUNT(*) as c FROM admin_users').get() as { c: number };
  return row.c === 0;
}

export function createSession(db: ScoutDatabase, userId: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO admin_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    userId,
    expiresAt
  );
  return { token, expiresAt };
}

export function claimFirstAdmin(
  db: ScoutDatabase,
  config: ScoutConfig,
  input: { email: string; displayName: string; password: string }
): { user: AuthUser; token: string; expiresAt: string } {
  if (config.adminPasscodeEnv) {
    throw new Error('Admin passcode is configured via environment variables; use sign in instead.');
  }

  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT COUNT(*) as c FROM admin_users').get() as { c: number };
    if (existing.c > 0) {
      throw new Error('Admin account has already been claimed.');
    }

    const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const email = input.email.trim().toLowerCase();
    const displayName = input.displayName.trim();
    const passwordHash = hashPassword(input.password);

    db.prepare(
      'INSERT INTO admin_users (id, email, display_name, role, password_hash) VALUES (?, ?, ?, ?, ?)'
    ).run(id, email, displayName, 'admin', passwordHash);

    const session = createSession(db, id);
    return {
      user: { id, email, displayName, role: 'admin' as const },
      token: session.token,
      expiresAt: session.expiresAt,
    };
  });

  return tx();
}

export function loginAdmin(
  db: ScoutDatabase,
  config: ScoutConfig,
  input: { email: string; password: string }
): { user: AuthUser; token: string; expiresAt: string } | null {
  const normalizedEmail = input.email.trim().toLowerCase();

  // Configured environment passcode always overrides claimed fallback credentials
  if (config.adminPasscodeEnv) {
    const expectedEmail = (config.adminEmailEnv || 'admin@localfit.local').toLowerCase();
    const passBuf = Buffer.from(input.password);
    const envBuf = Buffer.from(config.adminPasscodeEnv);
    const passMatch = passBuf.length === envBuf.length && crypto.timingSafeEqual(passBuf, envBuf);
    if (!passMatch || (config.adminEmailEnv && normalizedEmail !== expectedEmail)) {
      return null;
    }

    let userRow = db
      .prepare('SELECT id, email, display_name, role FROM admin_users WHERE email = ?')
      .get(expectedEmail) as { id: string; email: string; display_name: string; role: 'admin' | 'reviewer' | 'viewer' } | undefined;

    if (!userRow) {
      const id = `usr_env_admin`;
      db.prepare(
        'INSERT OR IGNORE INTO admin_users (id, email, display_name, role, password_hash) VALUES (?, ?, ?, ?, ?)'
      ).run(id, expectedEmail, 'Scout Administrator', 'admin', hashPassword(crypto.randomBytes(24).toString('hex')));
      userRow = db
        .prepare('SELECT id, email, display_name, role FROM admin_users WHERE email = ?')
        .get(expectedEmail) as { id: string; email: string; display_name: string; role: 'admin' | 'reviewer' | 'viewer' };
    }

    const session = createSession(db, userRow.id);
    return {
      user: {
        id: userRow.id,
        email: userRow.email,
        displayName: userRow.display_name,
        role: userRow.role,
      },
      token: session.token,
      expiresAt: session.expiresAt,
    };
  }

  const row = db
    .prepare('SELECT id, email, display_name, role, password_hash FROM admin_users WHERE email = ?')
    .get(normalizedEmail) as
    | { id: string; email: string; display_name: string; role: 'admin' | 'reviewer' | 'viewer'; password_hash: string }
    | undefined;

  if (!row || !verifyPassword(input.password, row.password_hash)) {
    return null;
  }

  const session = createSession(db, row.id);
  return {
    user: {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
    },
    token: session.token,
    expiresAt: session.expiresAt,
  };
}

export function resolveSessionUser(db: ScoutDatabase, authHeader?: string): AuthUser | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.role, s.expires_at
       FROM admin_sessions s
       JOIN admin_users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | { id: string; email: string; display_name: string; role: 'admin' | 'reviewer' | 'viewer'; expires_at: string }
    | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
  };
}

export function revokeSession(db: ScoutDatabase, authHeader?: string): void {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return;
  const token = authHeader.slice(7).trim();
  if (!token) return;
  db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(hashToken(token));
}

export function createAuthMiddleware(db: ScoutDatabase, requiredRoles?: Array<'admin' | 'reviewer' | 'viewer'>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const user = resolveSessionUser(db, req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (requiredRoles && !requiredRoles.includes(user.role)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    req.authUser = user;
    next();
  };
}
