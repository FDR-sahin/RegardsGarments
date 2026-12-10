import crypto from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { INITIAL_ROLES, PRESET_USERS, type AppRole, type UserSession } from '@/lib/rbac';

export const ACCESS_COOKIE_NAME = 'rg_access_token';
export const REFRESH_COOKIE_NAME = 'rg_refresh_token';
export const SESSION_COOKIE_NAME = ACCESS_COOKIE_NAME;

export const ACCESS_TOKEN_TTL_SEC = 60 * 15; // 15 minutes short-lived JWT access token
export const REFRESH_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days rotating refresh token

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const ACCOUNT_LOCKOUT_MS = 1000 * 60 * 5; // 5 minutes lockout on brute-force attempts

export interface AccessTokenClaims extends UserSession {
  sub: string;
  baseRole: AppRole;
  tokenVersion: number;
  familyId?: string;
  jti: string;
  iss: string;
  typ: 'access';
  iat: number;
  exp: number;
}

function getSigningSecret(): string {
  return process.env.SECRET_KEY || 'regards-erp-local-dev-secret-key-2026';
}

// ============================================================================
// 1. Cryptographic Password Hashing (Per-User Salted scrypt + Timing-Safe Verify)
// ============================================================================
export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto
    .scryptSync(plainPassword, salt, 64, { N: 16384, r: 8, p: 1 })
    .toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  if (!plainPassword || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derivedBuf = crypto.scryptSync(plainPassword, salt, 64, { N: 16384, r: 8, p: 1 });
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

// ============================================================================
// 2. HS256 JWT Access Token Minting & Verification
// ============================================================================
export function createAccessToken(
  user: UserSession & { id?: string; tokenVersion?: number; familyId?: string },
  ttlSeconds = ACCESS_TOKEN_TTL_SEC
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerEncoded = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
    'utf8'
  ).toString('base64url');

  const claims: AccessTokenClaims = {
    sub: user.id || user.username,
    username: user.username,
    name: user.name,
    role: user.role,
    roleName: user.roleName,
    baseRole: user.baseRole || user.role,
    factory: user.factory,
    tokenVersion: user.tokenVersion ?? 0,
    familyId: user.familyId,
    jti: crypto.randomUUID(),
    iss: 'regards-erp',
    typ: 'access',
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };

  const payloadEncoded = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const signingInput = `${headerEncoded}.${payloadEncoded}`;
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

export function verifyAccessToken(token: string | undefined | null): AccessTokenClaims | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    if (header?.alg !== 'HS256' || header?.typ !== 'JWT') return null;

    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    const sigBuf = Buffer.from(sigB64, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const claims = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as AccessTokenClaims;

    if (
      !claims?.sub ||
      !claims?.username ||
      !claims?.role ||
      !claims?.baseRole ||
      claims?.typ !== 'access' ||
      typeof claims.exp !== 'number'
    ) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec >= claims.exp) {
      return null;
    }

    return claims;
  } catch {
    return null;
  }
}

// Backwards-compatible aliases
export const createSignedSessionToken = (session: UserSession) => createAccessToken(session);
export const verifySignedSessionToken = (token: string | undefined | null) => verifyAccessToken(token);

export function resolveRoleName(roleCode: string, customRoleName?: string): string {
  if (customRoleName?.trim()) return customRoleName.trim();
  const found = INITIAL_ROLES.find((r) => r.code === roleCode);
  return found ? found.name : roleCode;
}

// ============================================================================
// 3. Default Corporate User Bootstrap (Hashed Passwords in Prisma SQLite/PG)
// ============================================================================
let bootstrapDone = false;

export async function ensureDefaultUsersSeeded(): Promise<void> {
  if (bootstrapDone) return;
  const count = await prisma.userAccount.count();
  if (count > 0) {
    bootstrapDone = true;
    return;
  }

  const defaults = [
    {
      ...PRESET_USERS.SUPERADMIN,
      email: 'superadmin@regardsgarments.com',
      password: process.env.SUPERADMIN_PASSWORD || 'Super@2026',
    },
    {
      ...PRESET_USERS.REGARDSTECH,
      email: 'merchandiser@regardsgarments.com',
      password: process.env.MERCHANDISER_PASSWORD || 'Merch@2026',
    },
    {
      ...PRESET_USERS.PLANNER,
      email: 'planner@regardsgarments.com',
      password: process.env.PLANNER_PASSWORD || 'Plan@2026',
    },
    {
      ...PRESET_USERS.PRODUCTION,
      email: 'production@regardsgarments.com',
      password: process.env.PRODUCTION_PASSWORD || 'Prod@2026',
    },
    {
      ...PRESET_USERS.HRADMIN,
      email: 'hr@regardsgarments.com',
      password: process.env.HRADMIN_PASSWORD || 'Hr@2026',
    },
    {
      ...PRESET_USERS.ACCOUNTS,
      email: 'accounts@regardsgarments.com',
      password: process.env.ACCOUNTS_PASSWORD || 'Acc@2026',
    },
  ];

  for (const acct of defaults) {
    await prisma.userAccount.upsert({
      where: { username: acct.username },
      update: {},
      create: {
        username: acct.username,
        name: acct.name,
        email: acct.email,
        passwordHash: hashPassword(acct.password),
        role: acct.role,
        factory: acct.factory,
        isActive: true,
      },
    });
  }

  bootstrapDone = true;
}

// ============================================================================
// 4. Database Authentication, Brute-Force Lockout & Refresh Token Rotation
// ============================================================================
export type AuthFailureReason = 'invalid' | 'locked' | 'inactive';

export type AuthenticateResult =
  | {
      ok: true;
      user: {
        id: string;
        username: string;
        name: string;
        email: string | null;
        role: AppRole;
        factory: string;
        tokenVersion: number;
      };
    }
  | { ok: false; reason: AuthFailureReason; lockedMinutes?: number };

export async function authenticateUserInDb(
  identifierInput: string,
  passwordInput: string,
  factoryOverride?: string
): Promise<AuthenticateResult> {
  await ensureDefaultUsersSeeded();

  const raw = identifierInput.trim();
  if (!raw || !passwordInput) return { ok: false, reason: 'invalid' };
  const upper = raw.toUpperCase();
  const lower = raw.toLowerCase();

  const account = await prisma.userAccount.findFirst({
    where: {
      OR: [{ username: upper }, { email: lower }],
    },
  });

  if (!account) return { ok: false, reason: 'invalid' };
  if (!account.isActive) return { ok: false, reason: 'inactive' };

  if (account.lockedUntil && account.lockedUntil > new Date()) {
    const mins = Math.max(1, Math.ceil((account.lockedUntil.getTime() - Date.now()) / 60000));
    return { ok: false, reason: 'locked', lockedMinutes: mins };
  }

  const valid = verifyPassword(passwordInput, account.passwordHash);
  if (!valid) {
    const nextAttempts = account.failedLoginAttempts + 1;
    const shouldLock = nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;
    await prisma.userAccount.update({
      where: { id: account.id },
      data: {
        failedLoginAttempts: shouldLock ? 0 : nextAttempts,
        lockedUntil: shouldLock ? new Date(Date.now() + ACCOUNT_LOCKOUT_MS) : null,
      },
    });
    if (shouldLock) {
      return { ok: false, reason: 'locked', lockedMinutes: 5 };
    }
    return { ok: false, reason: 'invalid' };
  }

  const nextFactory = factoryOverride?.trim() || account.factory;
  await prisma.userAccount.update({
    where: { id: account.id },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      factory: nextFactory,
    },
  });

  return {
    ok: true,
    user: {
      id: account.id,
      username: account.username,
      name: account.name,
      email: account.email,
      role: account.role as AppRole,
      factory: nextFactory,
      tokenVersion: account.tokenVersion,
    },
  };
}

export async function issueTokenPair(params: {
  user: {
    id: string;
    username: string;
    name: string;
    role: AppRole;
    factory: string;
    tokenVersion: number;
  };
  activeRole?: AppRole;
  activeRoleName?: string;
  familyId?: string;
  userAgent?: string | null;
  ipAddress?: string | null;
}) {
  const effectiveRole = params.activeRole || params.user.role;
  const effectiveRoleName = resolveRoleName(effectiveRole, params.activeRoleName);
  const familyId = params.familyId || crypto.randomUUID();
  const rawRefreshToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  await prisma.refreshToken.create({
    data: {
      tokenHash,
      userId: params.user.id,
      familyId,
      activeRole: effectiveRole,
      activeRoleName: effectiveRoleName,
      userAgent: params.userAgent?.slice(0, 200) || null,
      ipAddress: params.ipAddress?.slice(0, 64) || null,
      expiresAt,
    },
  });

  const sessionObj: UserSession & { id: string; tokenVersion: number; familyId: string } = {
    id: params.user.id,
    username: params.user.username,
    name: params.user.name,
    role: effectiveRole,
    roleName: effectiveRoleName,
    baseRole: params.user.role,
    factory: params.user.factory,
    tokenVersion: params.user.tokenVersion,
    familyId,
  };

  const accessToken = createAccessToken(sessionObj);

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    expiresIn: ACCESS_TOKEN_TTL_SEC,
    user: {
      username: sessionObj.username,
      name: sessionObj.name,
      role: sessionObj.role,
      roleName: sessionObj.roleName,
      baseRole: sessionObj.baseRole,
      factory: sessionObj.factory,
    },
  };
}

export async function rotateRefreshToken(
  rawRefreshToken: string,
  meta?: { userAgent?: string | null; ipAddress?: string | null }
) {
  if (!rawRefreshToken) return null;
  const tokenHash = hashRefreshToken(rawRefreshToken);

  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!existing || !existing.user?.isActive) {
    return null;
  }

  // Token reuse detection: if an already-revoked token is replayed, revoke the entire family!
  if (existing.revokedAt !== null) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return null;
  }

  if (existing.expiresAt <= new Date()) {
    await prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
    return null;
  }

  await prisma.refreshToken.update({
    where: { id: existing.id },
    data: { revokedAt: new Date() },
  });

  const baseRole = existing.user.role as AppRole;
  const effectiveRole =
    baseRole === 'SUPERADMIN' && existing.activeRole
      ? (existing.activeRole as AppRole)
      : baseRole;

  return issueTokenPair({
    user: {
      id: existing.user.id,
      username: existing.user.username,
      name: existing.user.name,
      role: baseRole,
      factory: existing.user.factory,
      tokenVersion: existing.user.tokenVersion,
    },
    activeRole: effectiveRole,
    activeRoleName: existing.activeRoleName || undefined,
    familyId: existing.familyId,
    userAgent: meta?.userAgent,
    ipAddress: meta?.ipAddress,
  });
}

export async function revokeRefreshToken(rawRefreshToken: string | undefined): Promise<void> {
  if (!rawRefreshToken) return;
  const tokenHash = hashRefreshToken(rawRefreshToken);
  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ============================================================================
// 5. Request Cookie / Bearer Extraction & Response Cookie Helpers
// ============================================================================
export function isHttpsRequest(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '');
  return proto === 'https';
}

export function extractBearerToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice(7).trim() || null;
}

export function getSessionFromRequest(req: NextRequest): AccessTokenClaims | null {
  const token = extractBearerToken(req) || req.cookies.get(ACCESS_COOKIE_NAME)?.value;
  return verifyAccessToken(token);
}

export function applyAuthCookies(
  res: NextResponse,
  req: NextRequest,
  tokens: { accessToken: string; refreshToken?: string }
): void {
  const secure = isHttpsRequest(req);
  res.cookies.set(ACCESS_COOKIE_NAME, tokens.accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: ACCESS_TOKEN_TTL_SEC,
  });

  if (tokens.refreshToken) {
    res.cookies.set(REFRESH_COOKIE_NAME, tokens.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure,
      maxAge: Math.floor(REFRESH_TOKEN_TTL_MS / 1000),
    });
  }
}

export function clearAuthCookies(res: NextResponse, req: NextRequest): void {
  const secure = isHttpsRequest(req);
  res.cookies.set(ACCESS_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: 0,
  });
  res.cookies.set(REFRESH_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: 0,
  });
}
