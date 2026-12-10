import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { runEnabledAutomations } from '@/lib/erp-agent-actions';
import { requireApiSession, safeApiError } from '@/lib/api-guard';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const guard = requireApiSession(req);
  if (!guard.ok) return guard.response;

  try {
    const [rules, auditLogs] = await Promise.all([
      prisma.automationRule.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.aiAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    return NextResponse.json({ data: { rules, auditLogs } });
  } catch (error) {
    return safeApiError(error, 'Failed to fetch automation rules.');
  }
}

export async function POST(req: NextRequest) {
  const guard = requireApiSession(req, ['SUPERADMIN']);
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const action = body?.action;

    if (action === 'toggleRule') {
      if (!body?.id || typeof body?.isEnabled !== 'boolean') {
        return NextResponse.json({ error: 'Rule id and isEnabled boolean are required.' }, { status: 400 });
      }
      const updated = await prisma.automationRule.update({
        where: { id: String(body.id) },
        data: { isEnabled: body.isEnabled },
      });
      await prisma.aiAuditLog.create({
        data: {
          actorUsername: guard.session.username,
          actorRole: guard.session.role,
          actionType: 'TOGGLE_AUTOMATION_RULE',
          targetEntity: 'AutomationRule',
          targetRef: updated.code,
          summary: `${updated.isEnabled ? 'Enabled' : 'Disabled'} rule ${updated.name}`,
          payloadJson: JSON.stringify({ ruleId: updated.id, isEnabled: updated.isEnabled }),
          status: 'Executed',
        },
      });
      return NextResponse.json({ data: updated });
    }

    if (action === 'runScan') {
      const scan = await runEnabledAutomations();
      await prisma.aiAuditLog.create({
        data: {
          actorUsername: guard.session.username,
          actorRole: guard.session.role,
          actionType: 'RUN_AUTOMATION_SCAN',
          targetEntity: 'AutomationRule',
          summary: `Manual automation scan checked ${scan.rulesChecked} rules (${scan.alerts.length} alerts)`,
          payloadJson: JSON.stringify(scan),
          status: 'Executed',
        },
      });
      const [rules, auditLogs] = await Promise.all([
        prisma.automationRule.findMany({ orderBy: { createdAt: 'asc' } }),
        prisma.aiAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      ]);
      return NextResponse.json({ data: { scan, rules, auditLogs } });
    }

    return NextResponse.json({ error: 'Unknown automation action' }, { status: 400 });
  } catch (error) {
    return safeApiError(error, 'Failed to execute automation action.');
  }
}
