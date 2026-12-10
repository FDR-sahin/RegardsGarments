import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  ensureDefaultUsersSeeded,
  getSessionFromRequest,
  hashPassword,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

const VALID_ROLES = new Set([
  'SUPERADMIN',
  'MERCHANDISER',
  'PLANNER',
  'PRODUCTION',
  'HR_ADMIN',
  'ACCOUNTANT',
]);

function requireSuperAdmin(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return { ok: false as const, res: NextResponse.json({ error: 'Unauthorized.' }, { status: 401 }) };
  }
  if (session.baseRole !== 'SUPERADMIN' && session.role !== 'SUPERADMIN') {
    return {
      ok: false as const,
      res: NextResponse.json({ error: 'Forbidden: Super Admin access required.' }, { status: 403 }),
    };
  }
  return { ok: true as const, session };
}

export async function GET(req: NextRequest) {
  const guard = requireSuperAdmin(req);
  if (!guard.ok) return guard.res;

  await ensureDefaultUsersSeeded();
  const users = await prisma.userAccount.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      username: true,
      name: true,
      email: true,
      role: true,
      factory: true,
      isActive: true,
      failedLoginAttempts: true,
      lockedUntil: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ data: users });
}

export async function POST(req: NextRequest) {
  const guard = requireSuperAdmin(req);
  if (!guard.ok) return guard.res;

  try {
    const body = await req.json();
    const username = typeof body?.username === 'string' ? body.username.trim().toUpperCase() : '';
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const email = typeof body?.email === 'string' && body.email.trim() ? body.email.trim().toLowerCase() : null;
    const password = typeof body?.password === 'string' ? body.password : '';
    const role = typeof body?.role === 'string' ? body.role.trim().toUpperCase() : '';
    const factory = typeof body?.factory === 'string' && body.factory.trim() ? body.factory.trim() : 'Regards Fashion Ltd.';

    if (!username || username.length < 3 || !name || password.length < 8 || !VALID_ROLES.has(role)) {
      return NextResponse.json(
        { error: 'Valid username (min 3 chars), name, role, and password (min 8 chars) are required.' },
        { status: 400 }
      );
    }

    const created = await prisma.userAccount.create({
      data: {
        username,
        name,
        email,
        passwordHash: hashPassword(password),
        role,
        factory,
        isActive: true,
      },
      select: {
        id: true,
        username: true,
        name: true,
        email: true,
        role: true,
        factory: true,
        isActive: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ data: created }, { status: 201 });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json({ error: 'Username or email already exists.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Unable to create user account.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const guard = requireSuperAdmin(req);
  if (!guard.ok) return guard.res;

  try {
    const body = await req.json();
    const id = typeof body?.id === 'string' ? body.id : '';
    if (!id) {
      return NextResponse.json({ error: 'User id is required.' }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (typeof body?.isActive === 'boolean') updateData.isActive = body.isActive;
    if (typeof body?.role === 'string' && VALID_ROLES.has(body.role.toUpperCase())) {
      updateData.role = body.role.toUpperCase();
    }
    if (typeof body?.resetPassword === 'string' && body.resetPassword.length >= 8) {
      updateData.passwordHash = hashPassword(body.resetPassword);
      updateData.tokenVersion = { increment: 1 };
    }
    if (body?.unlock === true) {
      updateData.failedLoginAttempts = 0;
      updateData.lockedUntil = null;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.userAccount.update({
        where: { id },
        data: updateData,
        select: {
          id: true,
          username: true,
          name: true,
          email: true,
          role: true,
          factory: true,
          isActive: true,
          lockedUntil: true,
        },
      });
      if (body?.isActive === false || body?.resetPassword) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return user;
    });

    return NextResponse.json({ data: updated });
  } catch {
    return NextResponse.json({ error: 'Failed to update user account.' }, { status: 500 });
  }
}
