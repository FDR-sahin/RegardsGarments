import { NextRequest, NextResponse } from 'next/server';
import {
  applyAuthCookies,
  createAccessToken,
  getSessionFromRequest,
  REFRESH_COOKIE_NAME,
  hashRefreshToken,
  resolveRoleName,
  rotateRefreshToken,
} from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import type { AppRole } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  let session = getSessionFromRequest(req);
  let rotatedTokens: { accessToken: string; refreshToken: string } | null = null;

  if (!session) {
    const rawRefresh = req.cookies.get(REFRESH_COOKIE_NAME)?.value;
    if (rawRefresh) {
      const rotated = await rotateRefreshToken(rawRefresh);
      if (rotated) {
        rotatedTokens = { accessToken: rotated.accessToken, refreshToken: rotated.refreshToken };
        session = getSessionFromRequest({
          ...req,
          cookies: req.cookies,
          headers: new Headers({ authorization: `Bearer ${rotated.accessToken}` }),
        } as NextRequest);
      }
    }
  }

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

    const nextRoleName = resolveRoleName(roleCode, customRoleName);
    const currentRefresh = rotatedTokens?.refreshToken || req.cookies.get(REFRESH_COOKIE_NAME)?.value;
    if (currentRefresh) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashRefreshToken(currentRefresh), revokedAt: null },
        data: { activeRole: roleCode, activeRoleName: nextRoleName },
      });
    }

    const updatedUser = {
      id: session.sub,
      username: session.username,
      name: session.name,
      role: roleCode as AppRole,
      roleName: nextRoleName,
      baseRole: 'SUPERADMIN' as AppRole,
      factory: session.factory,
      tokenVersion: session.tokenVersion,
      familyId: session.familyId,
    };

    const nextAccessToken = createAccessToken(updatedUser);
    const res = NextResponse.json({
      user: {
        username: updatedUser.username,
        name: updatedUser.name,
        role: updatedUser.role,
        roleName: updatedUser.roleName,
        baseRole: updatedUser.baseRole,
        factory: updatedUser.factory,
      },
    });
    applyAuthCookies(res, req, {
      accessToken: nextAccessToken,
      refreshToken: rotatedTokens?.refreshToken,
    });
    return res;
  } catch {
    return NextResponse.json({ error: 'Failed to switch role.' }, { status: 400 });
  }
}
