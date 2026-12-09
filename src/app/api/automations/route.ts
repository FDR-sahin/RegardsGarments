import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { runEnabledAutomations } from '@/lib/erp-agent-actions';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [rules, auditLogs] = await Promise.all([
      prisma.automationRule.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.aiAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    return NextResponse.json({ data: { rules, auditLogs } });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body?.action;

    if (action === 'toggleRule') {
      const updated = await prisma.automationRule.update({
        where: { id: String(body.id) },
        data: { isEnabled: Boolean(body.isEnabled) },
      });
      return NextResponse.json({ data: updated });
    }

    if (action === 'runScan') {
      const scan = await runEnabledAutomations();
      await prisma.aiAuditLog.create({
        data: {
          actorUsername: String(body.username || 'SUPERADMIN'),
          actorRole: String(body.role || 'SUPERADMIN'),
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
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
