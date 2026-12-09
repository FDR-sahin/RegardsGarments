import crypto from 'crypto';
import type { NextRequest } from 'next/server';
import { INITIAL_ROLES, PRESET_USERS, type AppRole, type UserSession } from '@/lib/rbac';

export const SESSION_COOKIE_NAME = 'rg_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface StoredCredential {
  user: UserSession;
  password: string;
}

export interface SignedSessionPayload extends UserSession {
  baseRole: AppRole;
  exp: number;
}

function getSigningSecret(): string {
  return process.env.SECRET_KEY || 'regards-erp-local-dev-secret-key-2026';
}

function getCredentialDirectory(): Record<string, StoredCredential> {
  return {
    SUPERADMIN: {
      user: { ...PRESET_USERS.SUPERADMIN, baseRole: 'SUPERADMIN' },
      password: process.env.SUPERADMIN_PASSWORD || 'Super@2026',
    },
    REGARDSTECH: {
      user: { ...PRESET_USERS.REGARDSTECH, baseRole: 'MERCHANDISER' },
      password: process.env.MERCHANDISER_PASSWORD || 'Merch@2026',
    },
    MERCHANDISER: {
      user: { ...PRESET_USERS.REGARDSTECH, username: 'MERCHANDISER', baseRole: 'MERCHANDISER' },
      password: process.env.MERCHANDISER_PASSWORD || 'Merch@2026',
    },
    PLANNER: {
      user: { ...PRESET_USERS.PLANNER, baseRole: 'PLANNER' },
      password: process.env.PLANNER_PASSWORD || 'Plan@2026',
    },
    PRODUCTION: {
      user: { ...PRESET_USERS.PRODUCTION, baseRole: 'PRODUCTION' },
      password: process.env.PRODUCTION_PASSWORD || 'Prod@2026',
    },
    HRADMIN: {
      user: { ...PRESET_USERS.HRADMIN, baseRole: 'HR_ADMIN' },
      password: process.env.HRADMIN_PASSWORD || 'Hr@2026',
    },
    ACCOUNTS: {
      user: { ...PRESET_USERS.ACCOUNTS, baseRole: 'ACCOUNTANT' },
      password: process.env.ACCOUNTS_PASSWORD || 'Acc@2026',
    },
  };
}

function constantTimeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyUserCredentials(
  usernameInput: string,
  passwordInput: string,
  companyInput?: string
): SignedSessionPayload | null {
  const key = usernameInput.trim().toUpperCase();
  if (!key || !passwordInput) return null;

  const entry = getCredentialDirectory()[key];
  if (!entry) return null;

  if (!constantTimeMatch(entry.password, passwordInput)) {
    return null;
  }

  return {
    ...entry.user,
    baseRole: entry.user.baseRole || entry.user.role,
    factory: companyInput?.trim() || entry.user.factory,
    exp: Date.now() + SESSION_TTL_MS,
  };
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
}

export function createSignedSessionToken(session: UserSession): string {
  const payload: SignedSessionPayload = {
    username: session.username,
    name: session.name,
    role: session.role,
    roleName: session.roleName,
    baseRole: session.baseRole || session.role,
    factory: session.factory,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(encoded);
  return `${encoded}.${sig}`;
}

export function verifySignedSessionToken(token: string | undefined | null): SignedSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = signPayload(encoded);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedSessionPayload;
    if (!parsed?.username || !parsed?.role || !parsed?.baseRole || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getSessionFromRequest(req: NextRequest): SignedSessionPayload | null {
  const cookieToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySignedSessionToken(cookieToken);
}

export function isHttpsRequest(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '');
  return proto === 'https';
}

export function resolveRoleName(roleCode: string, customRoleName?: string): string {
  if (customRoleName?.trim()) return customRoleName.trim();
  const found = INITIAL_ROLES.find((r) => r.code === roleCode);
  return found ? found.name : roleCode;
}
