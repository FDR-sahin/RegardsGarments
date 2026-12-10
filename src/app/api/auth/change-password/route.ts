import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  applyAuthCookies,
  getSessionFromRequest,
  hashPassword,
  issueTokenPair,
  verifyPassword,
} from '@/lib/auth';
import type { AppRole } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || newPassword.length < 8) {
      return NextResponse.json(
        { error: 'Current password required and new password must be at least 8 characters.' },
        { status: 400 }
      );
    }

    const account = await prisma.userAccount.findUnique({ where: { username: session.username } });
    if (!account || !verifyPassword(currentPassword, account.passwordHash)) {
      return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 401 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.userAccount.update({
        where: { id: account.id },
        data: {
          passwordHash: hashPassword(newPassword),
          tokenVersion: { increment: 1 },
        },
      });
      await tx.refreshToken.updateMany({
        where: { userId: account.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return next;
    });

    const issued = await issueTokenPair({
      user: {
        id: updated.id,
        username: updated.username,
        name: updated.name,
        role: updated.role as AppRole,
        factory: updated.factory,
        tokenVersion: updated.tokenVersion,
      },
      activeRole: session.role,
      activeRoleName: session.roleName,
      userAgent: req.headers.get('user-agent'),
      ipAddress: req.headers.get('x-forwarded-for') || null,
    });

    const res = NextResponse.json({ ok: true, user: issued.user });
    applyAuthCookies(res, req, issued);
    return res;
  } catch {
    return NextResponse.json({ error: 'Failed to update password.' }, { status: 500 });
  }
}
