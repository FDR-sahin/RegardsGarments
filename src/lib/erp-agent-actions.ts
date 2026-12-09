import { prisma } from '@/lib/prisma';
import { AppRole, isPathAllowedForRole } from '@/lib/rbac';
import { normalizeQueryText } from '@/lib/erp-nlu';
import type { ErpChatContext, ErpChatMetric, ErpChatResponse, ErpChatRow } from '@/lib/erp-assistant';

export interface AwaitingSlotState {
  actionType: AgentActionType;
  step: string;
  collected: Record<string, unknown>;
}

export type AgentActionType =
  | 'APPROVE_LEAVE'
  | 'REJECT_LEAVE'
  | 'CREATE_BUYER'
  | 'CREATE_PO'
  | 'POST_VOUCHER'
  | 'REALIZE_LC'
  | 'GENERATE_SALARY_SHEET'
  | 'PAY_SALARY_SHEET'
  | 'CREATE_MP_REQUISITION'
  | 'SEND_BUYER_MESSAGE'
  | 'RUN_AUTOMATION_SCAN';

export interface PendingAgentAction {
  id: string;
  actionType: AgentActionType;
  title: string;
  riskLevel: 'low' | 'medium' | 'high';
  summary: string;
  fields: Array<{ label: string; value: string }>;
  payload: Record<string, unknown>;
}

const ACTION_PERMISSIONS: Record<AgentActionType, AppRole[]> = {
  APPROVE_LEAVE: ['SUPERADMIN', 'HR_ADMIN', 'PRODUCTION'],
  REJECT_LEAVE: ['SUPERADMIN', 'HR_ADMIN', 'PRODUCTION'],
  CREATE_BUYER: ['SUPERADMIN', 'MERCHANDISER'],
  CREATE_PO: ['SUPERADMIN', 'MERCHANDISER'],
  POST_VOUCHER: ['SUPERADMIN', 'ACCOUNTANT'],
  REALIZE_LC: ['SUPERADMIN', 'ACCOUNTANT'],
  GENERATE_SALARY_SHEET: ['SUPERADMIN', 'HR_ADMIN'],
  PAY_SALARY_SHEET: ['SUPERADMIN', 'HR_ADMIN', 'ACCOUNTANT'],
  CREATE_MP_REQUISITION: ['SUPERADMIN', 'HR_ADMIN', 'PRODUCTION'],
  SEND_BUYER_MESSAGE: ['SUPERADMIN', 'MERCHANDISER', 'ACCOUNTANT'],
  RUN_AUTOMATION_SCAN: ['SUPERADMIN', 'MERCHANDISER', 'PLANNER', 'PRODUCTION', 'HR_ADMIN', 'ACCOUNTANT'],
};

export function canRoleExecuteAction(role: string, actionType: AgentActionType): boolean {
  const allowed = ACTION_PERMISSIONS[actionType] || ['SUPERADMIN'];
  return allowed.includes(role as AppRole);
}

async function logAiAudit(params: {
  actorUsername: string;
  actorRole: string;
  actionType: string;
  targetEntity: string;
  targetRef?: string;
  summary: string;
  payload: unknown;
  status: 'Executed' | 'Blocked' | 'Failed';
}) {
  try {
    await prisma.aiAuditLog.create({
      data: {
        actorUsername: params.actorUsername || 'SYSTEM',
        actorRole: params.actorRole || 'SUPERADMIN',
        actionType: params.actionType,
        targetEntity: params.targetEntity,
        targetRef: params.targetRef || null,
        summary: params.summary,
        payloadJson: JSON.stringify(params.payload ?? {}),
        status: params.status,
      },
    });
  } catch (err) {
    console.warn('Failed to write AiAuditLog:', err);
  }
}

export async function runEnabledAutomations(): Promise<{
  rulesChecked: number;
  alerts: ErpChatRow[];
}> {
  const now = new Date();
  const [rules, pendingLeaves, pos, lcs, budgets, atts] = await Promise.all([
    prisma.automationRule.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.leaveApplication.findMany({ where: { status: 'Pending' }, include: { employee: true } }),
    prisma.purchaseOrder.findMany({ include: { buyer: true } }),
    prisma.exportLcInvoice.findMany(),
    prisma.manpowerBudget.findMany(),
    prisma.attendanceRecord.findMany({ include: { employee: true } }),
  ]);

  const alerts: ErpChatRow[] = [];
  const enabledRules = rules.filter((r) => r.isEnabled);

  for (const rule of enabledRules) {
    let resultText = 'All clear';

    if (rule.code === 'AUTO_MORNING_BRIEFING') {
      resultText = `${pos.length} active POs, ${pendingLeaves.length} pending leaves`;
      alerts.push({
        title: 'Daily Briefing Ready',
        subtitle: `${pos.length} active POs, ${pendingLeaves.length} pending leave(s), ${lcs.length} export L/C(s)`,
        badge: 'Briefing',
      });
    } else if (rule.code === 'AUTO_SHIPMENT_WATCHDOG') {
      const dueSoon = pos.filter((p) => {
        const diffDays = (p.shipmentDate.getTime() - now.getTime()) / 86400000;
        return diffDays <= 14;
      });
      resultText = `${dueSoon.length} PO(s) within 14-day shipment window`;
      if (dueSoon.length > 0) {
        alerts.push({
          title: `Shipment Watchdog (${dueSoon.length} PO)`,
          subtitle: dueSoon.map((p) => `${p.poNo} (${p.buyer.name}) — ${p.shipmentDate.toISOString().slice(0, 10)}`).join(', '),
          badge: 'Shipment Alert',
        });
      }
    } else if (rule.code === 'AUTO_LC_MATURITY_ALERT') {
      const pendingLcs = lcs.filter((l) => l.lcValue - l.realizedAmount > 0);
      const pendingUsd = pendingLcs.reduce((s, l) => s + (l.lcValue - l.realizedAmount), 0);
      resultText = `$${pendingUsd.toLocaleString()} unrealized across ${pendingLcs.length} L/C`;
      if (pendingLcs.length > 0) {
        alerts.push({
          title: `L/C Receivable Pending ($${pendingUsd.toLocaleString()})`,
          subtitle: pendingLcs.map((l) => `${l.lcNo} (${l.buyerName})`).join(', '),
          badge: 'Finance',
        });
      }
    } else if (rule.code === 'AUTO_ABSENT_LEAVE_MONITOR') {
      const absents = atts.filter((a) => a.status === 'A');
      resultText = `${absents.length} absent records, ${pendingLeaves.length} pending leaves`;
      if (absents.length > 0 || pendingLeaves.length > 0) {
        alerts.push({
          title: `HR Attendance & Leave Alert`,
          subtitle: `${absents.length} Absent (${absents.map((a) => a.employee.empName).join(', ') || 'None'}) | ${pendingLeaves.length} Pending Leave`,
          badge: 'HR',
        });
      }
    } else if (rule.code === 'AUTO_PAYROLL_ACCOUNTING_SYNC') {
      const gap = budgets.reduce((s, b) => s + Math.max(0, b.budgetManpower - b.existingManpower), 0);
      resultText = `Auto-voucher sync active; manpower shortfall ${gap}`;
      if (gap > 0) {
        alerts.push({
          title: `Manpower Shortfall (${gap} Positions)`,
          subtitle: budgets
            .filter((b) => b.budgetManpower > b.existingManpower)
            .map((b) => `${b.department}: -${b.budgetManpower - b.existingManpower}`)
            .join(' | '),
          badge: 'Manpower',
        });
      }
    }

    await prisma.automationRule.update({
      where: { id: rule.id },
      data: {
        lastRunAt: now,
        lastResult: resultText,
        runCount: { increment: 1 },
      },
    });
  }

  return { rulesChecked: enabledRules.length, alerts };
}

export async function buildProactiveGreeting(
  userName: string,
  userRole: string
): Promise<ErpChatResponse> {
  const now = new Date();
  const timestamp = now.toISOString();
  const hour = now.getHours();
  const timeGreeting =
    hour < 12 ? 'Shubho Shokal' : hour < 17 ? 'Shubho Dupur' : 'Shubho Shondha';

  const [pendingLeaves, pos, lcs, accounts, vouchers, budgets, payrollRuns] = await Promise.all([
    prisma.leaveApplication.findMany({ where: { status: 'Pending' }, include: { employee: true } }),
    prisma.purchaseOrder.findMany({ include: { buyer: true } }),
    prisma.exportLcInvoice.findMany(),
    prisma.accountHead.findMany({ include: { vouchers: true } }),
    prisma.accountingVoucher.findMany({ include: { account: true } }),
    prisma.manpowerBudget.findMany(),
    prisma.payrollRun.findMany({ orderBy: { monthKey: 'desc' } }),
  ]);

  const cashOpen = accounts
    .filter((a) => a.subGroup === 'Cash & Bank')
    .reduce((s, a) => s + a.openingBalance, 0);
  const inc = vouchers.filter((v) => v.account.accountType === 'Income').reduce((s, v) => s + v.amount, 0);
  const exp = vouchers.filter((v) => v.account.accountType === 'Expense').reduce((s, v) => s + v.amount, 0);
  const cashBalance = cashOpen + inc - exp;

  const lcPendingUsd = lcs.reduce((s, l) => s + Math.max(0, l.lcValue - l.realizedAmount), 0);
  const shortfall = budgets.reduce((s, b) => s + Math.max(0, b.budgetManpower - b.existingManpower), 0);
  const totalFob = pos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);
  const latestMonth = payrollRuns[0]?.monthKey;

  const metrics: ErpChatMetric[] = [
    { label: 'Active POs', value: `${pos.length} ($${totalFob.toLocaleString()})`, tone: 'blue' },
    { label: 'Cash & Bank', value: `৳${cashBalance.toLocaleString()}`, tone: 'emerald' },
    { label: 'L/C Due', value: `$${lcPendingUsd.toLocaleString()}`, tone: 'amber' },
    { label: 'Pending Leave', value: String(pendingLeaves.length), tone: pendingLeaves.length > 0 ? 'rose' : 'slate' },
  ];

  const rows: ErpChatRow[] = [];
  if (pendingLeaves.length > 0) {
    rows.push({
      title: `${pendingLeaves.length} Pending Leave Approval`,
      subtitle: pendingLeaves.map((l) => `${l.employee.empName} (${l.leaveType}, ${l.totalDays}d)`).join(' | '),
      badge: 'HR Action',
    });
  }
  if (lcPendingUsd > 0) {
    rows.push({
      title: `Export L/C Receivable: $${lcPendingUsd.toLocaleString()}`,
      subtitle: lcs.map((l) => `${l.lcNo} (${l.buyerName})`).join(', '),
      badge: 'Accounts',
    });
  }
  if (shortfall > 0) {
    rows.push({
      title: `Factory Manpower Gap: ${shortfall} Positions`,
      subtitle: `Latest Payroll Run: ${latestMonth || 'None'}`,
      badge: 'Manpower',
    });
  }

  const roleSuggestions: Record<string, string[]> = {
    SUPERADMIN: [
      'Alhamdulillah valo achi',
      'Ki ki korte paro?',
      'Pending leave approve kore dao',
      'Automation scan chalaw',
    ],
    MERCHANDISER: [
      'Alhamdulillah valo achi',
      'Ki ki korte paro?',
      'Buyer der name o gmail dao',
      'Notun PO entry koro',
    ],
    HR_ADMIN: [
      'Alhamdulillah valo achi',
      'Pending leave approve kore dao',
      'Monthly salary sheet koto?',
      'Ke ajke absent?',
    ],
    ACCOUNTANT: [
      'Alhamdulillah valo achi',
      'Accounting summary dekhaw',
      'Voucher post koro',
      'LC-AU-2026-881 theke 10000 dollar receive koro',
    ],
  };

  return {
    answer:
      `Assalamu Alaikum, **${userName}**! ${timeGreeting} — apni kemon achen? 😊\n` +
      `Ami apnar **RegardsERP AI Agent**. Apni amar sathe normal Banglish/Bangla/English-e kotha chaliye jete paren:\n` +
      `• **Data Jante**: *"Buyer der gmail dao"*, *"Accounting summary"*, *"Ke absent?"*\n` +
      `• **Kaj Kore Dite**: *"Notun buyer add koro"*, *"PO entry koro"*, *"Leave approve koro"*, *"Voucher post koro"*`,
    sources: ['LiveERP', 'AutomationRule'],
    metrics,
    rows,
    links: [{ label: 'Automation & Audit', href: '/settings/automations' }],
    suggestions: roleSuggestions[userRole] || roleSuggestions.SUPERADMIN,
    context: { topic: 'overview' },
    timestamp,
  };
}

const DUMMY_BUYER_PRESETS = [
  { code: 'NORDIC', name: 'NORDIC KNITS LTD.', email: 'buying@nordicknits.se', country: 'Sweden' },
  { code: 'APEX', name: 'APEX APPAREL LTD.', email: 'orders@apexapparel.co.uk', country: 'United Kingdom' },
  { code: 'URBAN', name: 'URBAN WEARS GMBH', email: 'sourcing@urbanwears.de', country: 'Germany' },
  { code: 'ATLANTIC', name: 'ATLANTIC TEXTILE INC.', email: 'merchandiser@atlantictextile.com', country: 'USA' },
  { code: 'METRO', name: 'METRO FASHION CO.', email: 'import@metrofashion.fr', country: 'France' },
];

async function buildDummyBuyerPlan(): Promise<PendingAgentAction> {
  const existing = await prisma.buyer.findMany({ select: { code: true, name: true } });
  const existingCodes = new Set(existing.map((b) => b.code.toUpperCase()));
  const preset = DUMMY_BUYER_PRESETS.find((p) => !existingCodes.has(p.code));
  const suffix = String(Date.now()).slice(-4);
  const picked = preset || {
    code: `DEMO${suffix}`,
    name: `DEMO FASHION ${suffix} LTD.`,
    email: `orders.demo${suffix}@example.com`,
    country: 'Germany',
  };

  return {
    id: `act-${Date.now()}`,
    actionType: 'CREATE_BUYER',
    title: 'Register New Buyer (Sample Data)',
    riskLevel: 'low',
    summary: `Add sample buyer ${picked.name} (${picked.code}) to Buyer Master.`,
    fields: [
      { label: 'Buyer Code', value: picked.code },
      { label: 'Legal Name', value: picked.name },
      { label: 'Country', value: picked.country },
      { label: 'Email', value: picked.email },
    ],
    payload: {
      code: picked.code,
      name: picked.name,
      email: picked.email,
      country: picked.country,
    },
  };
}

function isWriteCommandVerb(norm: string): boolean {
  return /\b(approve|reject|create|add|entry|entri|post|disburse|pay|generate|compute|receive|realize|send|pathao|pathan|pathabo|reply|riply|banaw|banao|bano|banabo|dao|dibo|koro|kore|korun|korbo|korte|chalaw|run|scan|open|navigate|jao|kholo)\b/i.test(
    norm
  );
}

const NAVIGATION_ROUTES: Array<{ keywords: RegExp; href: string; label: string }> = [
  { keywords: /\b(dashboard|home|main)\b/i, href: '/dashboard', label: 'Management Dashboard' },
  { keywords: /\b(buyer|buyers)\b/i, href: '/merchandising/buyers', label: 'Buyer Setup' },
  { keywords: /\b(po|purchase\s*order|order)\b/i, href: '/merchandising/purchase-orders', label: 'Purchase Order Entry' },
  { keywords: /\b(style|bom)\b/i, href: '/merchandising/styles', label: 'Style Master & BOM' },
  { keywords: /\b(costing|smv)\b/i, href: '/merchandising/costing', label: 'Pre-Costing Summary' },
  { keywords: /\b(work\s*order|supplier)\b/i, href: '/merchandising/work-orders', label: 'Work Orders' },
  { keywords: /\b(voucher|ledger|expense)\b/i, href: '/accounting/vouchers', label: 'Voucher & Expense Ledger' },
  { keywords: /\b(export\s*lc|lc|receivable|payable)\b/i, href: '/accounting/receivables-payables', label: 'Export L/C & Receivables' },
  { keywords: /\b(accounting|account|finance)\b/i, href: '/accounting/overview', label: 'Accounting Control Center' },
  { keywords: /\b(salary\s*sheet|payroll|salary)\b/i, href: '/payroll/salary-sheet', label: 'Monthly Salary Sheet' },
  { keywords: /\b(leave\s*approval|approve\s*leave)\b/i, href: '/payroll/leave-approval', label: 'Leave Approval Console' },
  { keywords: /\b(leave)\b/i, href: '/payroll/leave-application', label: 'Leave Application' },
  { keywords: /\b(attendance)\b/i, href: '/payroll/attendance-details', label: 'Attendance Details' },
  { keywords: /\b(employee|staff)\b/i, href: '/payroll/employees', label: 'Employee Information' },
  { keywords: /\b(manpower|requisition)\b/i, href: '/payroll/manpower-requisition', label: 'Manpower Requisition' },
  { keywords: /\b(automation|audit)\b/i, href: '/settings/automations', label: 'AI Automation & Audit' },
  { keywords: /\b(role|rbac|security|permission)\b/i, href: '/settings/roles', label: 'Roles & Security RBAC' },
];

export async function planAgentAction(
  rawQuery: string,
  actorUsername: string,
  actorRole: string,
  lastContext?: ErpChatContext | null,
  currentPath?: string
): Promise<{ handled: boolean; response?: ErpChatResponse; pendingAction?: PendingAgentAction }> {
  const query = rawQuery.trim();
  const norm = normalizeQueryText(query);
  const rawLower = query.toLowerCase();
  const text = `${rawLower} ${norm}`;
  const pathLower = (currentPath || '').toLowerCase();
  const isDummyRequest = /\b(dummy|sample|demo|test)\b/i.test(text);
  const timestamp = new Date().toISOString();

  // 0a. Multi-turn slot filling resolution (ONLY if user is actually answering the prompt, not asking a new question!)
  const looksLikeNewQueryOrFrustration =
    /\b(dekhao|dekhaw|koyta|list|gmail|summary|status|bujhen|bojhen|kotha|abol|tabol|ki ki|korte paro|help|absent|leave|salary|voucher|accounting)\b/i.test(
      text
    );

  if (lastContext?.awaitingSlot && !looksLikeNewQueryOrFrustration) {
    if (/\b(cancel|bad dao|lagbe na|stop|no|thak)\b/i.test(rawLower)) {
      return {
        handled: true,
        response: {
          answer: 'Thik ache, kajta cancel korlam. Ar ki korte hobe bolun!',
          sources: [],
          suggestions: ['Ki ki korte paro?', 'Buyer der name o gmail dao', 'Accounting summary dekhaw'],
          context: { topic: 'overview' },
          timestamp,
        },
      };
    }

    const slot = lastContext.awaitingSlot;
    let slotPlanned: PendingAgentAction | null = null;

    if (slot.actionType === 'CREATE_BUYER') {
      if (isDummyRequest) {
        slotPlanned = await buildDummyBuyerPlan();
      } else {
        const emailMatch = rawQuery.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        const cleanName = query
          .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '')
          .replace(/\b(email|mail|gmail|code|name|apni|ekta|akta|niye|kore|koro|dao|din|add|buyer|data)\b/gi, '')
          .replace(/[,:]/g, ' ')
          .trim();
        if (cleanName.length >= 2) {
          const code = cleanName.split(/\s+/)[0].toUpperCase();
          slotPlanned = {
            id: `act-${Date.now()}`,
            actionType: 'CREATE_BUYER',
            title: 'Register New Buyer',
            riskLevel: 'low',
            summary: `Add buyer ${cleanName} (${code}) to Buyer Master.`,
            fields: [
              { label: 'Buyer Code', value: code },
              { label: 'Legal Name', value: cleanName },
              { label: 'Email', value: emailMatch?.[0] || 'Not provided' },
            ],
            payload: { code, name: cleanName, email: emailMatch?.[0] || null },
          };
        }
      }
    } else if (slot.actionType === 'POST_VOUCHER') {
      const amtMatch = rawQuery.match(/([0-9,]+)/);
      const amount = amtMatch ? Number(amtMatch[1].replace(/,/g, '')) : 0;
      if (amount > 0) {
        const isReceipt = /\b(receipt|receive|income|joma)\b/i.test(text);
        const isUtility = /\b(desco|titas|utility|electric|gas|boiler|rent)\b/i.test(rawLower);
        const isFabric = /\b(fabric|knit|yarn|dyeing|trims|supplier)\b/i.test(rawLower);
        const accountCode = isReceipt ? '4001' : isFabric ? '5001' : '5201';
        const partyName = isUtility ? 'DESCO / Utility Provider' : isFabric ? 'Fabric Supplier' : 'Factory Expense Party';
        slotPlanned = {
          id: `act-${Date.now()}`,
          actionType: 'POST_VOUCHER',
          title: `Post ${isReceipt ? 'Receipt' : 'Payment'} Voucher`,
          riskLevel: 'high',
          summary: `Post ৳${amount.toLocaleString()} ${isReceipt ? 'Receipt' : 'Payment'} voucher to General Ledger.`,
          fields: [
            { label: 'Type', value: isReceipt ? 'Receipt (RV)' : 'Payment (PV)' },
            { label: 'GL Code', value: accountCode },
            { label: 'Amount', value: `৳${amount.toLocaleString()}` },
            { label: 'Narration', value: query.slice(0, 80) },
          ],
          payload: {
            voucherType: isReceipt ? 'Receipt' : 'Payment',
            accountCode,
            partyType: isUtility ? 'Utility' : isFabric ? 'Supplier' : 'Buyer',
            partyName,
            amount,
            narration: query,
          },
        };
      }
    } else if (slot.actionType === 'CREATE_PO') {
      const poMatch = rawQuery.match(/\b(PO-\d{4}-\d+)\b/i);
      const qtyMatch = rawQuery.match(/([0-9,]+)/);
      const rateMatch = rawQuery.match(/(?:rate|price|fob|\$)\s*([0-9]+(?:\.[0-9]+)?)/i);
      const buyers = await prisma.buyer.findMany();
      const matchedBuyer =
        buyers.find((b) => rawLower.includes(b.code.toLowerCase()) || rawLower.includes(b.name.toLowerCase().split(' ')[0])) ||
        buyers[0];
      const styles = await prisma.style.findMany();
      const matchedStyle = styles.find((s) => s.buyerId === matchedBuyer?.id) || styles[0];
      const orderQty = qtyMatch ? Number(qtyMatch[1].replace(/,/g, '')) : 0;
      if (matchedBuyer && matchedStyle && orderQty >= 10) {
        const poNo = poMatch ? poMatch[1].toUpperCase() : `PO-2026-${String(Math.floor(500 + Math.random() * 499))}`;
        const unitPrice = rateMatch ? Number(rateMatch[1]) : matchedStyle.fobPrice || 3.5;
        slotPlanned = {
          id: `act-${Date.now()}`,
          actionType: 'CREATE_PO',
          title: 'Create Purchase Order (PO)',
          riskLevel: 'medium',
          summary: `Create ${poNo} for ${matchedBuyer.name} (${orderQty.toLocaleString()} Pcs @ $${unitPrice.toFixed(2)}).`,
          fields: [
            { label: 'PO Number', value: poNo },
            { label: 'Buyer', value: matchedBuyer.name },
            { label: 'Style', value: matchedStyle.styleNo },
            { label: 'Quantity & Rate', value: `${orderQty.toLocaleString()} Pcs @ $${unitPrice.toFixed(2)}` },
          ],
          payload: {
            buyerId: matchedBuyer.id,
            buyerName: matchedBuyer.name,
            styleId: matchedStyle.id,
            styleNo: matchedStyle.styleNo,
            poNo,
            orderQty,
            unitPrice,
          },
        };
      }
    } else if (slot.actionType === 'CREATE_MP_REQUISITION') {
      const qtyMatch = rawQuery.match(/(\d+)/);
      const dept = /\bfinishing\b/i.test(text) ? 'Finishing' : /\bcutting\b/i.test(text) ? 'Cutting' : 'Sewing';
      if (qtyMatch) {
        const requiredCount = Number(qtyMatch[1]);
        slotPlanned = {
          id: `act-${Date.now()}`,
          actionType: 'CREATE_MP_REQUISITION',
          title: 'Create Manpower Requisition',
          riskLevel: 'medium',
          summary: `Submit manpower requisition for ${requiredCount} position(s) in ${dept} department.`,
          fields: [
            { label: 'Department', value: dept },
            { label: 'Required Count', value: `${requiredCount} Persons` },
          ],
          payload: { department: dept, requiredCount },
        };
      }
    } else if (slot.actionType === 'SEND_BUYER_MESSAGE') {
      const buyers = await prisma.buyer.findMany({
        include: { purchaseOrders: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });
      const matchedBuyer =
        buyers.find(
          (b) =>
            rawLower.includes(b.code.toLowerCase()) ||
            rawLower.includes(b.name.toLowerCase().split(' ')[0])
        ) || buyers[0];
      if (matchedBuyer) {
        const latestPo = matchedBuyer.purchaseOrders[0];
        const msgBody =
          query.length >= 8
            ? query
            : `Dear ${matchedBuyer.contactPerson || matchedBuyer.name}, your order ${latestPo ? latestPo.poNo : ''} is on schedule for export.`;
        slotPlanned = {
          id: `act-${Date.now()}`,
          actionType: 'SEND_BUYER_MESSAGE',
          title: 'Send Buyer Message / Email Reply',
          riskLevel: 'low',
          summary: `Prepare & log reply to ${matchedBuyer.name} (${matchedBuyer.email || 'No email'}).`,
          fields: [
            { label: 'Buyer', value: matchedBuyer.name },
            { label: 'Email', value: matchedBuyer.email || 'Not set in DB' },
            { label: 'Message', value: msgBody.slice(0, 90) },
          ],
          payload: {
            buyerId: matchedBuyer.id,
            buyerName: matchedBuyer.name,
            buyerEmail: matchedBuyer.email,
            message: msgBody,
          },
        };
      }
    }

    if (slotPlanned) {
      if (!canRoleExecuteAction(actorRole, slotPlanned.actionType)) {
        await logAiAudit({
          actorUsername,
          actorRole,
          actionType: slotPlanned.actionType,
          targetEntity: slotPlanned.title,
          summary: `RBAC blocked ${actorRole} from ${slotPlanned.actionType}`,
          payload: slotPlanned.payload,
          status: 'Blocked',
        });
        return {
          handled: true,
          response: {
            answer: `**Security Alert (RBAC Blocked)**: Role **${actorRole}**-er ei kaj korar permission nei.`,
            sources: ['RBAC', 'AiAuditLog'],
            outOfScope: true,
            context: { topic: 'overview' },
            timestamp,
          },
        };
      }
      return {
        handled: true,
        pendingAction: slotPlanned,
        response: {
          answer: `Dhonnobad! Sob details peye gechi — niche **Confirm & Execute** click korlei kajta hoye jabe:`,
          sources: ['RBAC', 'AiAgentPlanner'],
          context: { topic: 'overview' },
          timestamp,
        },
      };
    }
  }

  // 0. Automation Watchdog Scan (non-destructive -> runs immediately!)
  if (
    /\b(automation|watchdog|alert|scan)\b/i.test(text) &&
    /\b(run|scan|check|chalaw|show|dekhaw|koro)\b/i.test(text)
  ) {
    const { rulesChecked, alerts } = await runEnabledAutomations();
    await logAiAudit({
      actorUsername,
      actorRole,
      actionType: 'RUN_AUTOMATION_SCAN',
      targetEntity: 'AutomationRule',
      summary: `Executed ${rulesChecked} automation rules (${alerts.length} alerts)`,
      payload: { rulesChecked, alertCount: alerts.length },
      status: 'Executed',
    });
    return {
      handled: true,
      response: {
        answer: `**${rulesChecked} ta active Automation Rule** scan kora hoyeche — **${alerts.length} ta live alert/update** pawa geche:`,
        sources: ['AutomationRule', 'PurchaseOrder', 'ExportLcInvoice', 'LeaveApplication', 'AttendanceRecord'],
        rows: alerts,
        links: [{ label: 'Automation Console', href: '/settings/automations' }],
        context: { topic: 'overview' },
        timestamp,
      },
    };
  }

  // 0b. Page Navigation Command ("Buyers page e jao", "Accounting kholo", "Salary sheet open koro")
  if (
    /\b(page|navigate|open|kholo|jao)\b/i.test(text) &&
    !/\b(add|create|entry|notun|new|post|approve|reject|dummy|sample|message|reply)\b/i.test(text)
  ) {
    const matchedNav = NAVIGATION_ROUTES.find((r) => r.keywords.test(text));
    if (matchedNav) {
      if (!isPathAllowedForRole(matchedNav.href, actorRole as AppRole)) {
        return {
          handled: true,
          response: {
            answer: `Apnar current role **${actorRole}**-er **${matchedNav.label}** page-e jawar permission nei.`,
            sources: ['RBAC'],
            outOfScope: true,
            timestamp,
          },
        };
      }
      return {
        handled: true,
        response: {
          answer: `Ji! Apnake **${matchedNav.label}** page-e niye jacchi...`,
          sources: ['AiNavigator'],
          navigateTo: matchedNav.href,
          links: [{ label: matchedNav.label, href: matchedNav.href }],
          timestamp,
        },
      };
    }
  }

  if (!isWriteCommandVerb(text)) {
    return { handled: false };
  }

  let planned: PendingAgentAction | null = null;

  // 1. Approve / Reject Leave Command
  if (
    (/\b(leave)\b/i.test(text) || pathLower.includes('/leave-approval')) &&
    /\b(approve|reject|approval)\b/i.test(text) &&
    !/\bke approval\b/i.test(text)
  ) {
    const isReject = /\b(reject|cancel|batil)\b/i.test(text);
    const pendingLeaves = await prisma.leaveApplication.findMany({
      where: { status: 'Pending' },
      include: { employee: true },
      orderBy: { createdAt: 'desc' },
    });
    const matchedLeave =
      pendingLeaves.find((l) => {
        const parts = l.employee.empName.toLowerCase().split(/[\s.-]+/).filter((t) => t.length >= 4);
        return rawLower.includes(l.empCode.toLowerCase()) || parts.some((p) => rawLower.includes(p));
      }) || pendingLeaves[0];

    if (!matchedLeave) {
      return {
        handled: true,
        response: {
          answer: 'Database-e ekhon kono **Pending Leave** nei approve/reject korar jonno.',
          sources: ['LeaveApplication'],
          timestamp,
        },
      };
    }

    const actionType: AgentActionType = isReject ? 'REJECT_LEAVE' : 'APPROVE_LEAVE';
    planned = {
      id: `act-${Date.now()}`,
      actionType,
      title: isReject ? 'Reject Employee Leave' : 'Approve Employee Leave',
      riskLevel: 'medium',
      summary: `${isReject ? 'Reject' : 'Approve'} ${matchedLeave.leaveType} for ${matchedLeave.employee.empName} (${matchedLeave.totalDays} days).`,
      fields: [
        { label: 'Employee', value: `${matchedLeave.employee.empName} (${matchedLeave.empCode})` },
        { label: 'Leave Type', value: `${matchedLeave.leaveType} (${matchedLeave.totalDays} Days)` },
        { label: 'Reason', value: matchedLeave.reason },
      ],
      payload: { leaveId: matchedLeave.id, empName: matchedLeave.employee.empName, action: isReject ? 'reject' : 'approve' },
    };
  }

  // 2. Realize Export L/C Payment
  else if (/\b(lc|l\/c|export lc)\b/i.test(rawLower) && /\b(receive|realize|payment|collect|nibo|nao)\b/i.test(rawLower)) {
    const lcs = await prisma.exportLcInvoice.findMany();
    const matchedLc = lcs.find((l) => rawLower.includes(l.lcNo.toLowerCase())) || lcs.find((l) => l.lcValue > l.realizedAmount);
    if (matchedLc) {
      const amtMatch = rawQuery.match(/([0-9,]+(?:\.[0-9]+)?)/g);
      const due = Math.max(0, matchedLc.lcValue - matchedLc.realizedAmount);
      const parsedNum = amtMatch
        ?.map((n) => Number(n.replace(/,/g, '')))
        .find((n) => n >= 50 && n <= 10000000);
      const amountUsd = Math.min(due || matchedLc.lcValue, parsedNum || due || 5000);

      planned = {
        id: `act-${Date.now()}`,
        actionType: 'REALIZE_LC',
        title: 'Record Export L/C Realization + Receipt Voucher',
        riskLevel: 'high',
        summary: `Receive $${amountUsd.toLocaleString()} against ${matchedLc.lcNo} (${matchedLc.buyerName}) and auto-post Receipt Voucher.`,
        fields: [
          { label: 'L/C Number', value: matchedLc.lcNo },
          { label: 'Buyer', value: matchedLc.buyerName },
          { label: 'Realize Amount', value: `$${amountUsd.toLocaleString()} USD` },
        ],
        payload: { lcId: matchedLc.id, lcNo: matchedLc.lcNo, amountUsd },
      };
    }
  }

  // 3. Disburse / Generate Monthly Salary Sheet
  else if (/\b(salary sheet|salary|payroll)\b/i.test(text) && /\b(disburse|pay|post|generate|compute|banaw|koro)\b/i.test(text)) {
    const monthMatch = rawQuery.match(/\b(20\d{2}-\d{2})\b/);
    const isPay = /\b(disburse|pay|post)\b/i.test(text);
    const monthKey = monthMatch ? monthMatch[1] : isPay ? '2026-11' : '2026-12';
    const actionType: AgentActionType = isPay ? 'PAY_SALARY_SHEET' : 'GENERATE_SALARY_SHEET';

    planned = {
      id: `act-${Date.now()}`,
      actionType,
      title: isPay ? `Disburse Salary (${monthKey}) & Post Voucher` : `Compute Salary Sheet (${monthKey})`,
      riskLevel: isPay ? 'high' : 'medium',
      summary: isPay
        ? `Mark ${monthKey} payroll as Paid and auto-post Salary Payment Voucher to Accounting.`
        : `Compute Bangladesh Labor Law wage sheet (Basic, HR, OT, Hajira Bonus) for ${monthKey}.`,
      fields: [
        { label: 'Wage Month', value: monthKey },
        { label: 'Operation', value: isPay ? 'Disburse + Post GL Voucher' : 'Compute Payroll Run' },
      ],
      payload: { monthKey },
    };
  }

  // 4. Post Accounting Voucher
  else if (
    (/\b(voucher|bill|expense)\b/i.test(text) || pathLower.includes('/accounting/vouchers')) &&
    /\b(post|create|add|entry|dao|koro)\b/i.test(text) &&
    !/\b(buyer|po|order|leave|manpower|salary)\b/i.test(text)
  ) {
    const amtMatch = rawQuery.match(/([0-9,]+)\s*(?:taka|tk|bdt|\$)?/i);
    const amount = amtMatch ? Number(amtMatch[1].replace(/,/g, '')) : isDummyRequest ? 25000 : 0;
    if (amount > 0) {
      const isReceipt = /\b(receipt|receive|income|joma)\b/i.test(text);
      const isUtility = /\b(desco|titas|utility|electric|gas|boiler|rent)\b/i.test(rawLower) || isDummyRequest;
      const isFabric = /\b(fabric|knit|yarn|dyeing|trims|supplier)\b/i.test(rawLower);
      const accountCode = isReceipt ? '4001' : isFabric ? '5001' : isUtility ? '5201' : '5201';
      const partyName = isUtility ? 'DESCO / Utility Provider' : isFabric ? 'Fabric Supplier' : 'Factory Expense Party';

      planned = {
        id: `act-${Date.now()}`,
        actionType: 'POST_VOUCHER',
        title: `Post ${isReceipt ? 'Receipt' : 'Payment'} Voucher${isDummyRequest ? ' (Sample Data)' : ''}`,
        riskLevel: 'high',
        summary: `Post ৳${amount.toLocaleString()} ${isReceipt ? 'Receipt' : 'Payment'} voucher to General Ledger.`,
        fields: [
          { label: 'Type', value: isReceipt ? 'Receipt (RV)' : 'Payment (PV)' },
          { label: 'GL Code', value: accountCode },
          { label: 'Amount', value: `৳${amount.toLocaleString()}` },
          { label: 'Narration', value: isDummyRequest ? 'Sample Factory Utility Expense' : query.slice(0, 80) },
        ],
        payload: {
          voucherType: isReceipt ? 'Receipt' : 'Payment',
          accountCode,
          partyType: isUtility ? 'Utility' : isFabric ? 'Supplier' : 'Buyer',
          partyName,
          amount,
          narration: isDummyRequest ? 'Sample Factory Utility Expense' : query,
        },
      };
    } else {
      return {
        handled: true,
        response: {
          answer:
            `Oboshshoi! Voucher post korar jonno koto taka ebong kiser bill seta bolun — jemon:\n` +
            `• \`25000 taka DESCO utility bill\`\n` +
            `• \`dummy voucher add koro\``,
          sources: ['AiAgentPlanner'],
          suggestions: ['25000 taka DESCO utility bill', 'Dummy voucher add koro', 'Cancel'],
          context: {
            topic: 'accounting',
            awaitingSlot: { actionType: 'POST_VOUCHER', step: 'details', collected: {} },
          },
          timestamp,
        },
      };
    }
  }

  // 5. Create Purchase Order
  else if (
    (/\b(po|order)\b/i.test(text) || pathLower.includes('/purchase-orders')) &&
    /\b(create|add|entry|new|notun|koro|dao)\b/i.test(text) &&
    !/\b(buyer|leave|manpower|salary|voucher)\b/i.test(text)
  ) {
    const poMatch = rawQuery.match(/\b(PO-\d{4}-\d+)\b/i);
    const qtyMatch = rawQuery.match(/([0-9,]+)\s*(?:pcs|pc|piece|pieces)/i);
    const rateMatch = rawQuery.match(/(?:rate|price|fob|\$)\s*([0-9]+(?:\.[0-9]+)?)/i);
    const buyers = await prisma.buyer.findMany();
    const matchedBuyer =
      buyers.find((b) => rawLower.includes(b.code.toLowerCase()) || rawLower.includes(b.name.toLowerCase().split(' ')[0])) ||
      buyers[0];
    const styles = await prisma.style.findMany();
    const matchedStyle = styles.find((s) => s.buyerId === matchedBuyer?.id) || styles[0];

    if (matchedBuyer && matchedStyle && (poMatch || qtyMatch || isDummyRequest)) {
      const poNo = poMatch ? poMatch[1].toUpperCase() : `PO-2026-${String(Math.floor(500 + Math.random() * 499))}`;
      const orderQty = qtyMatch ? Number(qtyMatch[1].replace(/,/g, '')) : 5000;
      const unitPrice = rateMatch ? Number(rateMatch[1]) : matchedStyle.fobPrice || 3.5;

      planned = {
        id: `act-${Date.now()}`,
        actionType: 'CREATE_PO',
        title: `Create Purchase Order (PO)${isDummyRequest ? ' (Sample Data)' : ''}`,
        riskLevel: 'medium',
        summary: `Create ${poNo} for ${matchedBuyer.name} (${orderQty.toLocaleString()} Pcs @ $${unitPrice.toFixed(2)}).`,
        fields: [
          { label: 'PO Number', value: poNo },
          { label: 'Buyer', value: matchedBuyer.name },
          { label: 'Style', value: matchedStyle.styleNo },
          { label: 'Quantity & Rate', value: `${orderQty.toLocaleString()} Pcs @ $${unitPrice.toFixed(2)}` },
        ],
        payload: {
          buyerId: matchedBuyer.id,
          buyerName: matchedBuyer.name,
          styleId: matchedStyle.id,
          styleNo: matchedStyle.styleNo,
          poNo,
          orderQty,
          unitPrice,
        },
      };
    } else {
      return {
        handled: true,
        response: {
          answer:
            `Purchase Order entry-r jonno kon Buyer ebong koto Pcs order seta bolun — jemon:\n` +
            `• \`AURORA 5000 pcs rate 3.60\`\n` +
            `• \`dummy order add koro\``,
          sources: ['AiAgentPlanner'],
          suggestions: ['AURORA 5000 pcs rate 3.60', 'Dummy order add koro', 'Cancel'],
          context: {
            topic: 'orders',
            awaitingSlot: { actionType: 'CREATE_PO', step: 'details', collected: {} },
          },
          timestamp,
        },
      };
    }
  }

  // 6. Create Buyer (also catches voice commands while user is on /merchandising/buyers)
  else if (
    (/\b(buyer)\b/i.test(text) || (pathLower.includes('/buyers') && !/\b(po|order|style|leave|salary|voucher|manpower)\b/i.test(text))) &&
    /\b(create|add|entry|entri|new|notun|koro|kore|korun|korbo|korte|dao)\b/i.test(text) &&
    !/\bgmail|email|list|koyta\b/i.test(text)
  ) {
    if (isDummyRequest) {
      planned = await buildDummyBuyerPlan();
    } else {
      const emailMatch = rawQuery.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      const codeMatch = rawQuery.match(/code\s*[:=]?\s*([A-Za-z0-9_-]+)/i);
      // Extract clean buyer name regardless of whether it came BEFORE or AFTER "buyer add koro"
      const stripped = rawQuery
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '')
        .replace(/\bcode\s*[:=]?\s*[A-Za-z0-9_-]+/gi, '')
        .replace(
          /বায়ারদের|বায়ারের|বায়ার|বাইয়ার|আয়ার|অ্যাড|এড|এন্ট্রি|তৈরি|বানাও|বানান|নতুন|একটা|একটি|আপনি|আমি|আমার|ভাই|দিয়ে|নিয়ে|করে|করো|করেন|করুন|করবো|করতে|দিন|দাও/g,
          ' '
        )
        .replace(
          /\b(add|create|entry|koro|kore|korun|korbo|korte|dao|dibo|din|notun|new|apni|ami|amake|amar|tumi|ekta|akta|niye|diye|kore|data|buyer|hisebe|name|naam|please|vai|ke|te|ta|er)\b/gi,
          ' '
        )
        .replace(/[,:]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const buyerName = stripped.slice(0, 48).trim();
      if (buyerName.length >= 2) {
        const code = (codeMatch?.[1] || buyerName.split(/\s+/)[0].replace(/[^A-Za-z0-9]/g, '') || 'NEWBUYER').toUpperCase();
        planned = {
          id: `act-${Date.now()}`,
          actionType: 'CREATE_BUYER',
          title: 'Register New Buyer',
          riskLevel: 'low',
          summary: `Add buyer ${buyerName} (${code}) to Buyer Master.`,
          fields: [
            { label: 'Buyer Code', value: code },
            { label: 'Legal Name', value: buyerName },
            { label: 'Email', value: emailMatch?.[0] || 'Not provided' },
          ],
          payload: { code, name: buyerName, email: emailMatch?.[0] || null },
        };
      } else {
        return {
          handled: true,
          response: {
            answer:
              `Notun Buyer add korte chaile Buyer-er **Name** (ebong chaile **Email**) likhun, othoba \`dummy buyer add koro\` bolun:\n` +
              `• \`H&M Sweden, orders@hm.com\`\n` +
              `• \`Dummy buyer add koro\``,
            sources: ['AiAgentPlanner'],
            suggestions: ['Dummy buyer add koro', 'H&M Sweden, orders@hm.com', 'Zara Spain, buying@zara.es'],
            context: {
              topic: 'buyers',
              awaitingSlot: { actionType: 'CREATE_BUYER', step: 'details', collected: {} },
            },
            timestamp,
          },
        };
      }
    }
  }

  // 7. Create Manpower Requisition
  else if (/\b(requisition|manpower)\b/i.test(text) && /\b(create|add|dao|koro|lagbe)\b/i.test(text)) {
    const qtyMatch = rawQuery.match(/(\d+)\s*(?:jon|person|people|worker|operator|staff)/i);
    const dept = /\bsewing\b/i.test(text)
      ? 'Sewing'
      : /\bfinishing\b/i.test(text)
        ? 'Finishing'
        : /\bcutting\b/i.test(text)
          ? 'Cutting'
          : 'Sewing';
    if (qtyMatch) {
      const requiredCount = Number(qtyMatch[1]);
      planned = {
        id: `act-${Date.now()}`,
        actionType: 'CREATE_MP_REQUISITION',
        title: 'Create Manpower Requisition',
        riskLevel: 'medium',
        summary: `Submit manpower requisition for ${requiredCount} position(s) in ${dept} department.`,
        fields: [
          { label: 'Department', value: dept },
          { label: 'Required Count', value: `${requiredCount} Persons` },
        ],
        payload: { department: dept, requiredCount },
      };
    } else {
      return {
        handled: true,
        response: {
          answer: `Kon department-e koto jon lok lagbe bolun — jemon \`Sewing 5 jon\` ba \`Finishing 3 jon\`:`,
          sources: ['AiAgentPlanner'],
          suggestions: ['Sewing 5 jon', 'Finishing 3 jon', 'Cancel'],
          context: {
            topic: 'manpower',
            awaitingSlot: { actionType: 'CREATE_MP_REQUISITION', step: 'details', collected: {} },
          },
          timestamp,
        },
      };
    }
  }

  // 8. Send Buyer Message / Email Reply
  else if (/\b(message|reply|pathao|send)\b/i.test(text) && /\b(buyer|aurora|zenith|vanguard|summit|email|order)\b/i.test(text)) {
    const buyers = await prisma.buyer.findMany({
      include: { purchaseOrders: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    const matchedBuyer = buyers.find(
      (b) =>
        rawLower.includes(b.code.toLowerCase()) ||
        rawLower.includes(b.name.toLowerCase().split(' ')[0])
    );

    if (matchedBuyer) {
      const latestPo = matchedBuyer.purchaseOrders[0];
      const draft = `Dear ${matchedBuyer.contactPerson || matchedBuyer.name}, thank you for your order${latestPo ? ` (${latestPo.poNo}, ${latestPo.orderQty.toLocaleString()} Pcs)` : ''}. Production is progressing smoothly on schedule.`;
      planned = {
        id: `act-${Date.now()}`,
        actionType: 'SEND_BUYER_MESSAGE',
        title: `Send Message / Email to ${matchedBuyer.name}`,
        riskLevel: 'low',
        summary: `Send order update message to ${matchedBuyer.name} (${matchedBuyer.email || 'No email set'}).`,
        fields: [
          { label: 'Buyer', value: matchedBuyer.name },
          { label: 'Recipient Email', value: matchedBuyer.email || 'Not set in DB' },
          { label: 'Draft Message', value: draft },
        ],
        payload: {
          buyerId: matchedBuyer.id,
          buyerName: matchedBuyer.name,
          buyerEmail: matchedBuyer.email,
          message: draft,
        },
      };
    } else {
      return {
        handled: true,
        response: {
          answer:
            `Kon Buyer-ke ki message/reply pathate chan bolun — jemon:\n` +
            `• \`AURORA ke order update message pathao\`\n` +
            `• \`ZENITH ke shipment confirmation reply dao\``,
          sources: ['AiAgentPlanner'],
          suggestions: ['AURORA ke order update message pathao', 'ZENITH ke shipment confirmation reply dao', 'Cancel'],
          context: {
            topic: 'buyers',
            awaitingSlot: { actionType: 'SEND_BUYER_MESSAGE', step: 'details', collected: {} },
          },
          timestamp,
        },
      };
    }
  }

  if (!planned) {
    return { handled: false };
  }

  // RBAC Security Check BEFORE returning confirmation card
  if (!canRoleExecuteAction(actorRole, planned.actionType)) {
    await logAiAudit({
      actorUsername,
      actorRole,
      actionType: planned.actionType,
      targetEntity: planned.title,
      summary: `RBAC blocked ${actorRole} from ${planned.actionType}: ${planned.summary}`,
      payload: planned.payload,
      status: 'Blocked',
    });

    return {
      handled: true,
      response: {
        answer:
          `**Security Alert (RBAC Blocked)**: Apnar current role **${actorRole}**-er ei kaj (**${planned.title}**) korar permission nei. ` +
          `Authorized role (${ACTION_PERMISSIONS[planned.actionType].join(' / ')}) diye login korun.`,
        sources: ['RBAC', 'AiAuditLog'],
        outOfScope: true,
        links: [{ label: 'Automation & Audit', href: '/settings/automations' }],
        timestamp,
      },
    };
  }

  return {
    handled: true,
    pendingAction: planned,
    response: {
      answer: `Security verification-er jonno niche action preview dilam — **Confirm & Execute** click korlei database-e update hoye jabe:`,
      sources: ['RBAC', 'AiAgentPlanner'],
      timestamp,
    },
  };
}

export async function executeAgentAction(
  action: PendingAgentAction,
  actorUsername: string,
  actorRole: string
): Promise<ErpChatResponse> {
  const timestamp = new Date().toISOString();

  if (!canRoleExecuteAction(actorRole, action.actionType)) {
    await logAiAudit({
      actorUsername,
      actorRole,
      actionType: action.actionType,
      targetEntity: action.title,
      summary: `Blocked unauthorized confirmation by ${actorRole}`,
      payload: action.payload,
      status: 'Blocked',
    });
    return {
      answer: `**Access Denied**: Role **${actorRole}** cannot execute **${action.actionType}**.`,
      sources: ['RBAC', 'AiAuditLog'],
      outOfScope: true,
      timestamp,
    };
  }

  try {
    const p = action.payload;

    switch (action.actionType) {
      case 'APPROVE_LEAVE':
      case 'REJECT_LEAVE': {
        const isApprove = action.actionType === 'APPROVE_LEAVE';
        const updated = await prisma.leaveApplication.update({
          where: { id: String(p.leaveId) },
          data: {
            status: isApprove ? 'Approved' : 'Rejected',
            finalApproved: isApprove,
            currentLevel: 1,
          },
          include: { employee: true },
        });
        await logAiAudit({
          actorUsername,
          actorRole,
          actionType: action.actionType,
          targetEntity: 'LeaveApplication',
          targetRef: updated.empCode,
          summary: `${updated.status} ${updated.leaveType} for ${updated.employee.empName}`,
          payload: p,
          status: 'Executed',
        });
        return {
          answer: `Done! **${updated.employee.empName}** (${updated.empCode})-er ${updated.leaveType} **${updated.status}** kora hoyeche (Audit Log saved).`,
          sources: ['LeaveApplication', 'AiAuditLog'],
          links: [{ label: 'Leave Approval Console', href: '/payroll/leave-approval' }],
          timestamp,
        };
      }

      case 'CREATE_BUYER': {
        const buyer = await prisma.buyer.create({
          data: {
            code: String(p.code).toUpperCase(),
            name: String(p.name),
            email: p.email ? String(p.email) : null,
            incoterms: 'FOB',
          },
        });
        await logAiAudit({
          actorUsername,
          actorRole,
          actionType: action.actionType,
          targetEntity: 'Buyer',
          targetRef: buyer.code,
          summary: `Registered buyer ${buyer.name} (${buyer.code})`,
          payload: p,
          status: 'Executed',
        });
        return {
          answer: `Buyer **${buyer.name}** (\`${buyer.code}\`) database-e save hoyeche!`,
          sources: ['Buyer', 'AiAuditLog'],
          links: [{ label: 'Buyer Setup', href: '/merchandising/buyers' }],
          timestamp,
        };
      }

      case 'CREATE_PO': {
        const po = await prisma.purchaseOrder.create({
          data: {
            buyerId: String(p.buyerId),
            styleId: String(p.styleId),
            poNo: String(p.poNo),
            jobNo: `26-AI-${String(Math.floor(100 + Math.random() * 899))}`,
            orderDate: new Date(),
            shipmentDate: new Date(Date.now() + 30 * 86400000),
            orderQty: Number(p.orderQty),
            unitPrice: Number(p.unitPrice),
            status: 'Confirmed',
          },
          include: { buyer: true, style: true },
        });
        await logAiAudit({
          actorUsername,
          actorRole,
          actionType: action.actionType,
          targetEntity: 'PurchaseOrder',
          targetRef: po.poNo,
          summary: `Created ${po.poNo} for ${po.buyer.name} (${po.orderQty} Pcs)`,
          payload: p,
          status: 'Executed',
        });
        return {
          answer: `Purchase Order **${po.poNo}** (${po.buyer.name}, ${po.orderQty.toLocaleString()} Pcs @ $${po.unitPrice.toFixed(2)}) create hoye geche!`,
          sources: ['PurchaseOrder', 'AiAuditLog'],
          links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
          timestamp,
        };
      }

      case 'POST_VOUCHER': {
        const head =
          (await prisma.accountHead.findUnique({ where: { code: String(p.accountCode || '5201') } })) ||
          (await prisma.accountHead.findFirst());
        if (!head) throw new Error('No AccountHead configured');
        const count = await prisma.accountingVoucher.count();
        const isReceipt = p.voucherType === 'Receipt';
        const voucherNo = `${isReceipt ? 'RV' : 'PV'}-2026-${String(count + 1).padStart(4, '0')}`;
        const v = await prisma.accountingVoucher.create({
          data: {
            voucherNo,
            voucherType: String(p.voucherType || 'Payment'),
            accountId: head.id,
            contraAccount: 'DBBL Corporate Bank A/C',
            partyType: String(p.partyType || 'Utility'),
            partyName: String(p.partyName || 'Factory Party'),
            amount: Number(p.amount),
            drCr: isReceipt ? 'Credit' : 'Debit',
            narration: String(p.narration || 'Posted via AI Agent'),
            status: 'Posted',
          },
        });
        await logAiAudit({
          actorUsername,
          actorRole,
          actionType: action.actionType,
          targetEntity: 'AccountingVoucher',
          targetRef: v.voucherNo,
          summary: `Posted ${v.voucherNo} (${v.voucherType}) ৳${v.amount.toLocaleString()}`,
          payload: p,
          status: 'Executed',
        });
        return {
          answer: `Voucher **${v.voucherNo}** (৳${v.amount.toLocaleString()} — ${head.name}) Accounting Ledger-e post hoyeche!`,
          sources: ['AccountingVoucher', 'AiAuditLog'],
          links: [{ label: 'Voucher Ledger', href: '/accounting/vouchers' }],
          timestamp,
        };
      }

      case 'REALIZE_LC': {
        const lc = await prisma.exportLcInvoice.findUnique({ where: { id: String(p.lcId) } });
        if (!lc) throw new Error('Export L/C not found');
        const addUsd = Number(p.amountUsd || 0);
        const nextRealized = Math.min(lc.lcValue, lc.realizedAmount + addUsd);
        const updatedLc = await prisma.exportLcInvoice.update({
          where: { id: lc.id },
          data: { realizedAmount: nextRealized, status: nextRealized >= lc.lcValue ? 'Realized' : 'Partial' },
        });
        const salesHead = await prisma.accountHead.findUnique({ where: { code: '4001' } });
        if (salesHead && addUsd > 0) {
          const count = await prisma.accountingVoucher.count();
          await prisma.accountingVoucher.create({
            data: {
              voucherNo: `RV-2026-${String(count + 1).padStart(4, '0')}`,
              voucherType: 'Receipt',
              accountId: salesHead.id,
              contraAccount: 'DBBL Corporate Bank A/C',
              partyType: 'Buyer',
              partyName: lc.buyerName,
              referenceNo: lc.lcNo,
              amount: Math.round(addUsd * 120),
              drCr: 'Credit',
              narration: `AI Agent L/C realization $${addUsd.toLocaleString()} (${lc.invoiceNo})`,
              status: 'Posted',
            },
          });
        }
        await logAiAudit({
          actorUsername,
          actorRole,
          actionType: action.actionType,
          targetEntity: 'ExportLcInvoice',
          targetRef: updatedLc.lcNo,
          summary: `Realized $${addUsd.toLocaleString()} & posted Receipt Voucher`,
          payload: p,
          status: 'Executed',
        });
        return {
          answer: `**${updatedLc.lcNo}** theke **$${addUsd.toLocaleString()}** receive hoyeche ebong Accounting-e Receipt Voucher auto-post kora hoyeche!`,
          sources: ['ExportLcInvoice', 'AccountingVoucher', 'AiAuditLog'],
          links: [{ label: 'Export L/C Receivables', href: '/accounting/receivables-payables' }],
          timestamp,
        };
      }

      case 'GENERATE_SALARY_SHEET':
      case 'PAY_SALARY_SHEET': {
        const monthKey = String(p.monthKey || '2026-11');
        if (action.actionType === 'GENERATE_SALARY_SHEET') {
          const [emps, atts] = await Promise.all([
            prisma.employeePayroll.findMany({ where: { status: 'Active' } }),
            prisma.attendanceRecord.findMany(),
          ]);
          for (const emp of emps) {
            const empAtts = atts.filter((a) => a.empId === emp.id);
            const absentDays = empAtts.filter((a) => a.status === 'A').length;
            const lateDays = empAtts.filter((a) => a.status === 'L' || a.lateMinutes > 0).length;
            const otHours = empAtts.reduce((s, a) => s + a.overtimeHours, 0);
            const gross = emp.grossSalary;
            const basicSalary = Math.max(4000, Math.round((gross - 2450) / 1.5));
            const houseRent = Math.round(basicSalary * 0.5);
            const otAmount = Math.round((basicSalary / 208) * 2 * otHours);
            const absentDeduction = Math.round((basicSalary / 30) * absentDays);
            const attendanceBonus = absentDays === 0 && lateDays === 0 ? 1000 : 0;
            const netPayable = Math.max(0, gross + otAmount + attendanceBonus - absentDeduction);
            await prisma.payrollRun.upsert({
              where: { monthKey_empCode: { monthKey, empCode: emp.empCode } },
              update: { netPayable, otAmount, attendanceBonus, absentDeduction },
              create: {
                monthKey,
                empId: emp.id,
                empCode: emp.empCode,
                empName: emp.empName,
                department: emp.department,
                designation: emp.designation,
                grossSalary: gross,
                basicSalary,
                houseRent,
                medicalAllow: 750,
                conveyanceAllow: 450,
                foodAllow: 1250,
                presentDays: Math.max(0, 26 - absentDays),
                absentDays,
                lateDays,
                otHours,
                otAmount,
                attendanceBonus,
                absentDeduction,
                advanceDeduction: 0,
                netPayable,
                payMode: emp.payMode,
                status: 'Generated',
              },
            });
          }
          await logAiAudit({
            actorUsername,
            actorRole,
            actionType: action.actionType,
            targetEntity: 'PayrollRun',
            targetRef: monthKey,
            summary: `Computed salary sheet for ${monthKey} (${emps.length} employees)`,
            payload: p,
            status: 'Executed',
          });
          return {
            answer: `**${monthKey}** masher Salary Sheet (**${emps.length} jon Employee**) compute kora hoyeche!`,
            sources: ['PayrollRun', 'AiAuditLog'],
            links: [{ label: 'Salary Sheet', href: '/payroll/salary-sheet' }],
            timestamp,
          };
        }

        const runs = await prisma.payrollRun.findMany({ where: { monthKey } });
        if (runs.length === 0) throw new Error(`No salary sheet generated for ${monthKey} yet`);
        await prisma.payrollRun.updateMany({ where: { monthKey }, data: { status: 'Paid' } });
        const totalNet = runs.reduce((s, r) => s + r.netPayable, 0);
        const salaryHead = await prisma.accountHead.findUnique({ where: { code: '5101' } });
        if (salaryHead && totalNet > 0) {
          const count = await prisma.accountingVoucher.count();
          await prisma.accountingVoucher.create({
            data: {
              voucherNo: `PV-2026-${String(count + 1).padStart(4, '0')}`,
              voucherType: 'Payment',
              accountId: salaryHead.id,
              contraAccount: 'DBBL Corporate Bank A/C',
              partyType: 'Employee',
              partyName: `Factory Staff & Workers (${runs.length} Emp)`,
              referenceNo: `PAYROLL-${monthKey}`,
              amount: totalNet,
              drCr: 'Debit',
              narration: `AI Agent salary disbursement for ${monthKey}`,
              status: 'Posted',
            },
          });
        }
        await logAiAudit({
          actorUsername,
          actorRole,
          actionType: action.actionType,
          targetEntity: 'PayrollRun',
          targetRef: monthKey,
          summary: `Disbursed ৳${totalNet.toLocaleString()} for ${monthKey} & posted Accounting Voucher`,
          payload: p,
          status: 'Executed',
        });
        return {
          answer: `**${monthKey}** masher salary (**৳${totalNet.toLocaleString()}**) disburse hoyeche ebong Accounting-e Payment Voucher auto-post kora hoyeche!`,
          sources: ['PayrollRun', 'AccountingVoucher', 'AiAuditLog'],
          links: [{ label: 'Salary Sheet', href: '/payroll/salary-sheet' }],
          timestamp,
        };
      }

      case 'CREATE_MP_REQUISITION': {
        const count = await prisma.manpowerRequisition.count();
        const serial = `RFL-MPREQ-${String(count + 1).padStart(7, '0')}`;
        const req = await prisma.manpowerRequisition.create({
          data: {
            requisitionNo: serial,
            department: String(p.department || 'Sewing'),
            section: `${String(p.department || 'Sewing')} Floor`,
            existingCount: 0,
            budgetCount: Number(p.requiredCount || 1),
            requiredCount: Number(p.requiredCount || 1),
            status: 'Pending',
            remarks: 'Submitted via AI Agent',
          },
        });
        await logAiAudit({
          actorUsername,
          actorRole,
          actionType: action.actionType,
          targetEntity: 'ManpowerRequisition',
          targetRef: req.requisitionNo,
          summary: `Created ${req.requisitionNo} (${req.department}, ${req.requiredCount} required)`,
          payload: p,
          status: 'Executed',
        });
        return {
          answer: `Manpower Requisition **${req.requisitionNo}** (${req.department}, ${req.requiredCount} jon) submit hoyeche!`,
          sources: ['ManpowerRequisition', 'AiAuditLog'],
          links: [{ label: 'Manpower Requisitions', href: '/payroll/manpower-requisition' }],
          timestamp,
        };
      }

      case 'SEND_BUYER_MESSAGE': {
        const buyerName = String(p.buyerName || 'Buyer');
        const buyerEmail = p.buyerEmail ? String(p.buyerEmail) : '';
        const msg = String(p.message || '');
        await logAiAudit({
          actorUsername,
          actorRole,
          actionType: action.actionType,
          targetEntity: 'Buyer',
          targetRef: buyerName,
          summary: `Prepared/dispatched reply to ${buyerName} (${buyerEmail || 'No email'}): ${msg.slice(0, 60)}`,
          payload: p,
          status: 'Executed',
        });
        return {
          answer:
            `**${buyerName}** (${buyerEmail || 'Email nei'})-ke message/reply ready o log kora hoyeche:\n` +
            `> "${msg}"`,
          sources: ['Buyer', 'AiAuditLog'],
          links: [
            ...(buyerEmail
              ? [{ label: `Open Email (${buyerEmail})`, href: `mailto:${buyerEmail}?subject=Order%20Update%20-%20Regards%20Fashion&body=${encodeURIComponent(msg)}` }]
              : []),
            { label: 'Buyer Setup', href: '/merchandising/buyers' },
          ],
          timestamp,
        };
      }

      default:
        throw new Error('Unsupported action type');
    }
  } catch (err) {
    await logAiAudit({
      actorUsername,
      actorRole,
      actionType: action.actionType,
      targetEntity: action.title,
      summary: `Failed: ${(err as Error).message}`,
      payload: action.payload,
      status: 'Failed',
    });
    return {
      answer: `Kajta execute korte problem hoyeche: ${(err as Error).message}`,
      sources: ['AiAuditLog'],
      timestamp,
    };
  }
}
