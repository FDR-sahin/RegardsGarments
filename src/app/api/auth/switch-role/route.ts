import { NextRequest, NextResponse } from 'next/server';
import {
  createSignedSessionToken,
  getSessionFromRequest,
  isHttpsRequest,
  resolveRoleName,
  SESSION_COOKIE_NAME,
} from '@/lib/auth';
import type { AppRole } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  if (session.baseRole !== 'SUPERADMIN') {
    return NextResponse.json(
      { error: 'Forbidden: Only System Super Admin can switch between ERP roles.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const roleCode = typeof body?.roleCode === 'string' ? body.roleCode.trim().toUpperCase() : '';
    const customRoleName = typeof body?.roleName === 'string' ? body.roleName : undefined;
    if (!roleCode) {
      return NextResponse.json({ error: 'Target roleCode is required.' }, { status: 400 });
    }

    const updatedUser = {
      username: session.username,
      name: session.name,
      role: roleCode as AppRole,
      roleName: resolveRoleName(roleCode, customRoleName),
      baseRole: 'SUPERADMIN' as AppRole,
      factory: session.factory,
    };

    const token = createSignedSessionToken(updatedUser);
    const res = NextResponse.json({ user: updatedUser });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: isHttpsRequest(req),
      maxAge: 60 * 60 * 12,
    });
    return res;
  } catch {
    return NextResponse.json({ error: 'Failed to switch role.' }, { status: 400 });
  }
}
