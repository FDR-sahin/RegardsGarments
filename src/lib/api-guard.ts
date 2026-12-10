import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, type AccessTokenClaims } from '@/lib/auth';
import type { AppRole } from '@/lib/rbac';

export const ENTITY_WRITE_ROLES: Record<string, AppRole[]> = {
  buyer: ['SUPERADMIN', 'MERCHANDISER'],
  buyerBrand: ['SUPERADMIN', 'MERCHANDISER'],
  season: ['SUPERADMIN', 'MERCHANDISER'],
  style: ['SUPERADMIN', 'MERCHANDISER'],
  purchaseOrder: ['SUPERADMIN', 'MERCHANDISER'],
  finishingTarget: ['SUPERADMIN', 'PRODUCTION', 'PLANNER'],
  employee: ['SUPERADMIN', 'HR_ADMIN'],
  attendance: ['SUPERADMIN', 'HR_ADMIN'],
  leaveApplication: ['SUPERADMIN', 'MERCHANDISER', 'PLANNER', 'PRODUCTION', 'HR_ADMIN', 'ACCOUNTANT'],
  leaveAction: ['SUPERADMIN', 'HR_ADMIN'],
  manpowerBudget: ['SUPERADMIN', 'HR_ADMIN'],
  manpowerRequisition: ['SUPERADMIN', 'HR_ADMIN', 'PRODUCTION'],
  approvalGroup: ['SUPERADMIN', 'HR_ADMIN'],
  account: ['SUPERADMIN', 'ACCOUNTANT'],
  voucher: ['SUPERADMIN', 'ACCOUNTANT'],
  exportLc: ['SUPERADMIN', 'ACCOUNTANT'],
  realizeLc: ['SUPERADMIN', 'ACCOUNTANT'],
  generatePayrollRun: ['SUPERADMIN', 'HR_ADMIN', 'ACCOUNTANT'],
  payPayrollRun: ['SUPERADMIN', 'ACCOUNTANT'],
};

export function requireApiSession(
  req: NextRequest,
  allowedRoles?: AppRole[]
): { ok: true; session: AccessTokenClaims } | { ok: false; response: NextResponse } {
  const session = getSessionFromRequest(req);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unauthorized: Valid access token required.' },
        { status: 401 }
      ),
    };
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(session.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Forbidden: Role ${session.role} is not permitted for this operation.` },
        { status: 403 }
      ),
    };
  }

  return { ok: true, session };
}

export function isEntityWriteAuthorized(role: AppRole, entity: string): boolean {
  if (role === 'SUPERADMIN') return true;
  const allowed = ENTITY_WRITE_ROLES[entity];
  if (!allowed) return false;
  return allowed.includes(role);
}

export function safeApiError(error: unknown, fallbackMessage = 'Operation failed'): NextResponse {
  const code = (error as { code?: string })?.code;
  if (code === 'P2002') {
    return NextResponse.json(
      { error: 'A record with this unique code or number already exists.' },
      { status: 409 }
    );
  }
  if (code === 'P2025') {
    return NextResponse.json({ error: 'Target record was not found.' }, { status: 404 });
  }
  console.error('API Error:', error);
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}
