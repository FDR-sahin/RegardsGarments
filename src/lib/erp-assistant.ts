import { prisma } from '@/lib/prisma';
import {
  parseErpQuery,
  normalizeQueryText,
  type ErpDomain,
  type ErpField,
  type NumericFilter,
  type ParsedQuery,
  type TimeFilter,
} from '@/lib/erp-nlu';

export interface ErpChatMetric {
  label: string;
  value: string;
  tone?: 'blue' | 'emerald' | 'amber' | 'rose' | 'slate';
}

export interface ErpChatRow {
  title: string;
  subtitle?: string;
  badge?: string;
}

export interface ErpChatLink {
  label: string;
  href: string;
}

export type ErpTopic =
  | 'buyers'
  | 'buyer'
  | 'buyerBrands'
  | 'buyingAgents'
  | 'suppliers'
  | 'orders'
  | 'order'
  | 'styles'
  | 'style'
  | 'workOrders'
  | 'production'
  | 'finishing'
  | 'sewing'
  | 'cutting'
  | 'lines'
  | 'rejections'
  | 'employees'
  | 'employee'
  | 'attendance'
  | 'leave'
  | 'manpower'
  | 'settings'
  | 'accounting'
  | 'overview';

import type { AwaitingSlotState, PendingAgentAction } from '@/lib/erp-agent-actions';

export interface ErpChatContext {
  topic: ErpTopic;
  entityId?: string;
  entityIds?: string[];
  entityLabel?: string;
  filters?: Record<string, string>;
  awaitingSlot?: AwaitingSlotState;
}

export interface ErpChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface ErpChatResponse {
  answer: string;
  sources: string[];
  metrics?: ErpChatMetric[];
  rows?: ErpChatRow[];
  links?: ErpChatLink[];
  suggestions?: string[];
  pendingAction?: PendingAgentAction;
  navigateTo?: string;
  context?: ErpChatContext;
  outOfScope?: boolean;
  timestamp: string;
}

function toDateKey(d: Date | string): string {
  const dt = typeof d === 'string' ? new Date(d) : d;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toUtcDateKey(d: Date | string): string {
  const dt = typeof d === 'string' ? new Date(d) : d;
  return dt.toISOString().slice(0, 10);
}

function formatDateReadable(d: Date | string): string {
  const dt = typeof d === 'string' ? new Date(d) : d;
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatMoney(val: number): string {
  return `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function isSameDay(dateVal: Date | string, localKey: string, utcKey: string): boolean {
  return toDateKey(dateVal) === localKey || toUtcDateKey(dateVal) === utcKey;
}

function matchesTimeFilter(dateVal: Date | string, filter: TimeFilter | null, now: Date): boolean {
  if (!filter) return true;
  const dt = typeof dateVal === 'string' ? new Date(dateVal) : dateVal;
  const todayLocal = toDateKey(now);
  const todayUtc = toUtcDateKey(now);

  switch (filter.kind) {
    case 'today':
      return isSameDay(dt, todayLocal, todayUtc);
    case 'yesterday': {
      const yest = new Date(now);
      yest.setDate(yest.getDate() - 1);
      return isSameDay(dt, toDateKey(yest), toUtcDateKey(yest));
    }
    case 'this_week': {
      const diffMs = now.getTime() - dt.getTime();
      return diffMs >= -86400000 && diffMs <= 7 * 86400000;
    }
    case 'this_month':
      return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
    case 'last_month': {
      const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      return dt.getFullYear() === prev.getFullYear() && dt.getMonth() === prev.getMonth();
    }
    case 'upcoming':
      return dt.getTime() >= new Date(todayLocal).getTime();
    case 'overdue':
      return dt.getTime() < new Date(todayLocal).getTime();
    case 'month':
      return dt.getMonth() === filter.monthIndex && (!filter.year || dt.getFullYear() === filter.year);
  }
}

function matchesNumericFilter(val: number, filter: NumericFilter | null): boolean {
  if (!filter) return true;
  switch (filter.op) {
    case 'gt': return val > filter.value;
    case 'gte': return val >= filter.value;
    case 'lt': return val < filter.value;
    case 'lte': return val <= filter.value;
    case 'eq': return val === filter.value;
  }
}

function containsToken(haystack: string, token: string): boolean {
  const esc = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, 'i').test(haystack);
}

const GENERIC_ENTITY_STOPWORDS = new Set([
  'ltd', 'limited', 'inc', 'co', 'corp', 'textiles', 'textile', 'apparel', 'fashion',
  'fashions', 'wear', 'garments', 'md', 'islam', 'akter', 'khan', 'begum',
]);

async function loadErpSnapshot() {
  const [
    buyers,
    buyerBrands,
    styles,
    pos,
    poBreakdowns,
    jobCombines,
    workOrders,
    lines,
    sewingTargets,
    finishingTargets,
    rejections,
    employees,
    attendances,
    leaves,
    manpowerBudgets,
    manpowerReqs,
    approvalGroups,
    garmentParts,
    seasons,
    productTypes,
    serialFormats,
    cuttingLimits,
    setBreakdowns,
    accountHeads,
    vouchers,
    exportLcs,
    payrollRuns,
  ] = await Promise.all([
    prisma.buyer.findMany({
      include: { _count: { select: { styles: true, purchaseOrders: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.buyerBrand.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.style.findMany({
      include: { buyer: true, fabricBoms: true, setBreakdowns: true, _count: { select: { purchaseOrders: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.purchaseOrder.findMany({
      include: { buyer: true, style: { include: { fabricBoms: true } }, colorBreakdowns: true, workOrders: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.poBreakdown.findMany({ include: { po: { include: { buyer: true, style: true } } } }),
    prisma.jobPoCombine.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.workOrder.findMany({
      include: { purchaseOrder: { include: { buyer: true } }, items: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.productionLine.findMany({ orderBy: [{ floorName: 'asc' }, { lineNumber: 'asc' }] }),
    prisma.dailySewingTarget.findMany({
      include: { line: true, purchaseOrder: { include: { buyer: true } }, hourlyOutputs: true },
      orderBy: { targetDate: 'desc' },
    }),
    prisma.dailyFinishingTarget.findMany({
      include: { allocations: true, hourlyOutputs: true },
      orderBy: { targetDate: 'desc' },
    }),
    prisma.garmentRejection.findMany({
      include: { purchaseOrder: { include: { buyer: true, style: true } } },
      orderBy: { recordedDate: 'desc' },
    }),
    prisma.employeePayroll.findMany({
      include: {
        attendances: { orderBy: { attendDate: 'desc' } },
        leaveRequests: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.attendanceRecord.findMany({
      include: { employee: true },
      orderBy: { attendDate: 'desc' },
    }),
    prisma.leaveApplication.findMany({
      include: { employee: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.manpowerBudget.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.manpowerRequisition.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.approvalGroup.findMany({
      include: { members: { orderBy: { levelNumber: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.garmentPart.findMany({ orderBy: { sortingOrder: 'asc' } }),
    prisma.season.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.productType.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.jobSerialFormat.findMany(),
    prisma.cuttingLimitSet.findMany(),
    prisma.styleSetBreakdown.findMany({ include: { parentStyle: true } }),
    prisma.accountHead.findMany({ include: { vouchers: true }, orderBy: { code: 'asc' } }),
    prisma.accountingVoucher.findMany({ include: { account: true }, orderBy: { voucherDate: 'desc' } }),
    prisma.exportLcInvoice.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.payrollRun.findMany({ orderBy: [{ monthKey: 'desc' }, { empCode: 'asc' }] }),
  ]);

  return {
    buyers,
    buyerBrands,
    styles,
    pos,
    poBreakdowns,
    jobCombines,
    workOrders,
    lines,
    sewingTargets,
    finishingTargets,
    rejections,
    employees,
    attendances,
    leaves,
    manpowerBudgets,
    manpowerReqs,
    approvalGroups,
    garmentParts,
    seasons,
    productTypes,
    serialFormats,
    cuttingLimits,
    setBreakdowns,
    accountHeads,
    vouchers,
    exportLcs,
    payrollRuns,
  };
}

type ErpSnapshot = Awaited<ReturnType<typeof loadErpSnapshot>>;

function findMatchingBuyers(rawLower: string, norm: string, buyers: ErpSnapshot['buyers']) {
  const combined = `${rawLower} ${norm}`;
  return buyers.filter((b) => {
    const code = b.code.toLowerCase();
    const name = b.name.toLowerCase();
    if (containsToken(combined, code) || combined.includes(name)) return true;
    const tokens = `${code} ${name}`
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !GENERIC_ENTITY_STOPWORDS.has(t));
    return tokens.some((t) => containsToken(combined, t));
  });
}

function findMatchingPos(rawLower: string, pos: ErpSnapshot['pos']) {
  return pos.filter((p) => {
    const po = p.poNo.toLowerCase();
    const job = p.jobNo?.toLowerCase() || '';
    if (rawLower.includes(po) || (job && rawLower.includes(job))) return true;
    const tail = po.split('-').pop();
    if (tail && tail.length >= 4 && containsToken(rawLower, tail)) return true;
    return false;
  });
}

function findMatchingStyles(rawLower: string, styles: ErpSnapshot['styles']) {
  return styles.filter((s) => {
    const st = s.styleNo.toLowerCase();
    if (rawLower.includes(st)) return true;
    if (st.length >= 6 && rawLower.includes(st.slice(0, 6))) return true;
    return false;
  });
}

function findMatchingEmployees(rawLower: string, norm: string, employees: ErpSnapshot['employees']) {
  const combined = `${rawLower} ${norm}`;
  return employees.filter((e) => {
    const code = e.empCode.toLowerCase();
    const name = e.empName.toLowerCase();
    if (combined.includes(code) || combined.includes(name)) return true;
    const codeTail = code.split('-').pop();
    if (codeTail && codeTail.length >= 4 && containsToken(combined, codeTail)) return true;
    const tokens = normalizeQueryText(e.empName)
      .split(' ')
      .filter((t) => t.length >= 4 && !GENERIC_ENTITY_STOPWORDS.has(t));
    return tokens.some((t) => containsToken(combined, t));
  });
}

function findMatchingReqs(rawLower: string, reqs: ErpSnapshot['manpowerReqs']) {
  return reqs.filter((r) => rawLower.includes(r.requisitionNo.toLowerCase()));
}

function findMatchingWorkOrders(rawLower: string, workOrders: ErpSnapshot['workOrders']) {
  return workOrders.filter(
    (w) =>
      rawLower.includes(w.workOrderNo.toLowerCase()) ||
      (w.supplierName.length >= 3 && rawLower.includes(w.supplierName.toLowerCase()))
  );
}

function buildBuyerRows(
  buyers: ErpSnapshot['buyers'],
  fields: Set<ErpField>,
  posByBuyer: Map<string, { count: number; qty: number; value: number }>
): ErpChatRow[] {
  const showEmail = fields.has('email');
  const showPhone = fields.has('phone') || fields.has('contact');
  const showCountry = fields.has('country') || fields.has('incoterms');

  return buyers.map((b) => {
    const stats = posByBuyer.get(b.id) || { count: 0, qty: 0, value: 0 };
    const parts: string[] = [];
    if (showEmail) parts.push(`Email: ${b.email || 'Not set'}`);
    if (showPhone) parts.push(`Contact: ${b.contactPerson || '-'} | Phone: ${b.phone || 'Not set'}`);
    if (showCountry) parts.push(`Country: ${b.country || 'N/A'} | Terms: ${b.incoterms || 'FOB'}`);

    if (parts.length === 0) {
      parts.push(
        `${b.country || 'N/A'} | Email: ${b.email || '-'} | Contact: ${b.contactPerson || '-'} | ${b._count.styles} Styles, ${stats.count} POs (${formatMoney(stats.value)})`
      );
    }
    return {
      title: `${b.name} (${b.code})`,
      subtitle: parts.join(' | '),
      badge: b.isActive ? 'Active' : 'Inactive',
    };
  });
}

function formatBuyersAnswer(
  db: ErpSnapshot,
  parsed: ParsedQuery,
  timestamp: string,
  scopeBuyers?: ErpSnapshot['buyers']
): ErpChatResponse {
  let list = scopeBuyers ?? db.buyers;
  if (parsed.statusFilter === 'Active') list = list.filter((b) => b.isActive);
  if (parsed.statusFilter === 'Inactive') list = list.filter((b) => !b.isActive);
  if (parsed.missingFilter) {
    if (parsed.fields.has('email')) list = list.filter((b) => !b.email);
    else if (parsed.fields.has('phone')) list = list.filter((b) => !b.phone);
    else if (parsed.fields.has('contact')) list = list.filter((b) => !b.contactPerson);
  }

  const posByBuyer = new Map<string, { count: number; qty: number; value: number }>();
  for (const p of db.pos) {
    const cur = posByBuyer.get(p.buyerId) || { count: 0, qty: 0, value: 0 };
    cur.count += 1;
    cur.qty += p.orderQty;
    cur.value += p.orderQty * p.unitPrice;
    posByBuyer.set(p.buyerId, cur);
  }

  if (parsed.operation === 'max' || parsed.operation === 'min') {
    const sorted = [...list].sort((a, b) => {
      const va = posByBuyer.get(a.id)?.value || 0;
      const vb = posByBuyer.get(b.id)?.value || 0;
      return parsed.operation === 'max' ? vb - va : va - vb;
    });
    const top = sorted[0];
    if (!top) {
      return { answer: 'Database-e kono Buyer record nei.', sources: ['Buyer'], timestamp };
    }
    const topStats = posByBuyer.get(top.id) || { count: 0, qty: 0, value: 0 };
    return {
      answer:
        parsed.operation === 'max'
          ? `Order value onujayi top Buyer: **${top.name}** (${top.code}) — **${topStats.count} PO**, **${topStats.qty.toLocaleString()} Pcs**, **${formatMoney(topStats.value)}**.`
          : `Sobcheye kom order value-r Buyer: **${top.name}** (${top.code}) — **${topStats.count} PO**, **${formatMoney(topStats.value)}**.`,
      sources: ['Buyer', 'PurchaseOrder'],
      rows: sorted.map((b) => {
        const st = posByBuyer.get(b.id) || { count: 0, qty: 0, value: 0 };
        return {
          title: `${b.name} (${b.code})`,
          subtitle: `${st.count} POs | ${st.qty.toLocaleString()} Pcs | ${formatMoney(st.value)} | Email: ${b.email || '-'}`,
          badge: b.country || 'N/A',
        };
      }),
      links: [{ label: 'Buyer Setup', href: '/merchandising/buyers' }],
      context: { topic: 'buyers', entityIds: sorted.map((b) => b.id) },
      timestamp,
    };
  }

  if (list.length === 0) {
    return {
      answer: 'Filter onujayi database-e kono Buyer pawa jayni (0 ta).',
      sources: ['Buyer'],
      links: [{ label: 'Buyer Setup', href: '/merchandising/buyers' }],
      timestamp,
    };
  }

  const ctx: ErpChatContext =
    list.length === 1
      ? { topic: 'buyer', entityId: list[0].id, entityIds: [list[0].id], entityLabel: list[0].name }
      : { topic: 'buyers', entityIds: list.map((b) => b.id) };

  const f = parsed.fields;
  const rows = buildBuyerRows(list, f, posByBuyer);
  const inlineEmailSummary = f.has('email')
    ? list.map((b) => `**${b.name}**: \`${b.email || 'Email nei'}\``).join(', ')
    : '';

  let answer = `Database-e **${list.length} ta Buyer** ache: ${list.map((b) => b.name).join(', ')}.`;
  if (f.has('email') && !f.has('phone') && !f.has('contact') && !f.has('country')) {
    answer = `Buyer-der email/gmail address (**${list.length} ta**):\n${inlineEmailSummary}`;
  } else if (f.has('email') && (f.has('phone') || f.has('contact') || f.has('country'))) {
    answer = `Buyer-der requested details (**${list.length} ta**):`;
  } else if (f.has('phone') || f.has('contact')) {
    answer = `Buyer-der contact details (**${list.length} ta**):`;
  } else if (f.has('country') || f.has('incoterms')) {
    answer = `Buyer-der country o incoterms (**${list.length} ta**):`;
  }

  return {
    answer,
    sources: ['Buyer'],
    metrics: [
      { label: 'Total Buyers', value: String(list.length), tone: 'blue' },
      { label: 'Emails Set', value: String(list.filter((b) => Boolean(b.email)).length), tone: 'emerald' },
    ],
    rows,
    links: [{ label: 'Buyer Setup', href: '/merchandising/buyers' }],
    suggestions:
      !f.has('email')
        ? ['Tader email dao', 'Kon buyer er order beshi?', 'Buyer brands dekhaw']
        : ['Tader phone & contact dao', 'Tader order koyta?'],
    context: ctx,
    timestamp,
  };
}

function formatSuppliersAnswer(db: ErpSnapshot, parsed: ParsedQuery, timestamp: string): ErpChatResponse {
  const supplierMap = new Map<
    string,
    { name: string; contact: string | null; woCount: number; totalAmount: number; types: Set<string>; woNos: string[] }
  >();

  for (const w of db.workOrders) {
    const key = w.supplierName.trim().toLowerCase();
    const cur = supplierMap.get(key) || {
      name: w.supplierName.trim(),
      contact: w.supplierContact || null,
      woCount: 0,
      totalAmount: 0,
      types: new Set<string>(),
      woNos: [],
    };
    cur.woCount += 1;
    cur.totalAmount += w.totalAmount;
    if (!cur.contact && w.supplierContact) cur.contact = w.supplierContact;
    cur.types.add(w.woType);
    cur.woNos.push(w.workOrderNo);
    supplierMap.set(key, cur);
  }

  const suppliers = Array.from(supplierMap.values());
  if (suppliers.length === 0) {
    return {
      answer:
        `ERP database-er **Work Order** table-e ekhono kono **Supplier** record nei (**0 ta Supplier**, 0 ta Work Order).\n` +
        `Note: Database-e **${db.buyers.length} ta Buyer** ache (buyers alada, supplier noy), ar Buying Agent page-e static UI list ache.`,
      sources: ['WorkOrder', 'Buyer'],
      metrics: [
        { label: 'DB Suppliers', value: '0', tone: 'amber' },
        { label: 'Work Orders', value: '0', tone: 'slate' },
        { label: 'Buyers (Separate)', value: String(db.buyers.length), tone: 'blue' },
      ],
      links: [
        { label: 'Work Orders', href: '/merchandising/work-orders' },
        { label: 'Buying Agents', href: '/merchandising/buying-agents' },
      ],
      suggestions: ['Buyer der name o gmail dao', 'Purchase Order koyta ase?', 'Overview dekhaw'],
      context: { topic: 'suppliers' },
      timestamp,
    };
  }

  const sorted = [...suppliers].sort((a, b) =>
    parsed.operation === 'min' ? a.totalAmount - b.totalAmount : b.totalAmount - a.totalAmount
  );

  return {
    answer: `ERP database-e **${sorted.length} jon unique Supplier** pawa geche (mot ${db.workOrders.length} ta Work Order theke): ${sorted.map((s) => s.name).join(', ')}.`,
    sources: ['WorkOrder'],
    metrics: [
      { label: 'Unique Suppliers', value: String(sorted.length), tone: 'blue' },
      { label: 'Total Work Orders', value: String(db.workOrders.length), tone: 'emerald' },
    ],
    rows: sorted.map((s) => ({
      title: s.name,
      subtitle: `Contact: ${s.contact || 'Not set'} | Types: ${Array.from(s.types).join(', ')} | WOs: ${s.woNos.slice(0, 3).join(', ')}`,
      badge: `${s.woCount} WO (${formatMoney(s.totalAmount)})`,
    })),
    links: [{ label: 'Work Orders', href: '/merchandising/work-orders' }],
    context: { topic: 'suppliers' },
    timestamp,
  };
}

function formatEmployeesAnswer(
  db: ErpSnapshot,
  parsed: ParsedQuery,
  timestamp: string,
  scopeEmps?: ErpSnapshot['employees']
): ErpChatResponse {
  let list = scopeEmps ?? db.employees;
  if (parsed.departmentFilter) {
    list = list.filter((e) => e.department.toLowerCase().includes(parsed.departmentFilter!.toLowerCase()));
  }
  if (parsed.categoryFilter) {
    list = list.filter((e) => e.category.toLowerCase() === parsed.categoryFilter!.toLowerCase());
  }
  if (parsed.statusFilter === 'Active' || parsed.statusFilter === 'Inactive') {
    list = list.filter((e) => e.status.toLowerCase() === parsed.statusFilter!.toLowerCase());
  }
  if (parsed.numericFilter) {
    list = list.filter((e) => matchesNumericFilter(e.grossSalary, parsed.numericFilter));
  }
  if (parsed.missingFilter) {
    if (parsed.fields.has('email')) list = list.filter((e) => !e.email);
    else if (parsed.fields.has('phone')) list = list.filter((e) => !e.phone);
    else if (parsed.fields.has('bank')) list = list.filter((e) => !e.bankName && !e.accountNo);
  }

  if (list.length === 0) {
    return {
      answer: 'Filter onujayi database-e kono Employee record pawa jayni (**0 jon**).',
      sources: ['EmployeePayroll'],
      links: [{ label: 'Employee Directory', href: '/payroll/employees' }],
      timestamp,
    };
  }

  const f = parsed.fields;
  const isSalaryPrimary = parsed.domains[0]?.domain === 'salary' || f.has('salary');
  const totalGross = list.reduce((s, e) => s + e.grossSalary, 0);
  const avgGross = totalGross / list.length;

  const sorted =
    parsed.operation === 'max' || isSalaryPrimary
      ? [...list].sort((a, b) => b.grossSalary - a.grossSalary)
      : parsed.operation === 'min'
        ? [...list].sort((a, b) => a.grossSalary - b.grossSalary)
        : list;

  const ctx: ErpChatContext =
    sorted.length === 1
      ? { topic: 'employee', entityId: sorted[0].id, entityIds: [sorted[0].id], entityLabel: sorted[0].empCode }
      : { topic: 'employees', entityIds: sorted.map((e) => e.id) };

  const buildSub = (e: ErpSnapshot['employees'][number]) => {
    const parts: string[] = [];
    if (f.has('email')) parts.push(`Email: ${e.email || 'Not set in DB'}`);
    if (f.has('phone') || f.has('contact')) parts.push(`Phone: ${e.phone || 'Not set'}`);
    if (f.has('salary')) parts.push(`Gross: ৳${e.grossSalary.toLocaleString()}`);
    if (f.has('bank')) parts.push(`Pay: ${e.payMode}${e.bankName ? ` (${e.bankName})` : ''}${e.accountNo ? ` #${e.accountNo}` : ''}`);
    if (f.has('card')) parts.push(`Card: ${e.proximityCard || '-'} | Joined: ${formatDateReadable(e.dateOfJoining)}`);
    if (f.has('bloodGroup')) parts.push(`Blood: ${e.bloodGroup || 'Not set'}`);
    if (f.has('gender')) parts.push(`Gender: ${e.gender || '-'}`);
    if (f.has('nid')) parts.push(`NID: ${e.nidNumber || 'Not set'}`);
    if (parts.length > 0) {
      return `${e.designation} (${e.department}) | ${parts.join(' | ')}`;
    }
    return `${e.designation} | ${e.department} (${e.section}) | Gross: ৳${e.grossSalary.toLocaleString()} | Phone: ${e.phone || '-'}`;
  };

  let answer = `Database-e **${sorted.length} jon Employee** pawa geche (Total Gross: **৳${totalGross.toLocaleString()}**).`;
  if (parsed.operation === 'max' && isSalaryPrimary) {
    const top = sorted[0];
    answer = `Sobcheye beshi salary: **${top.empName}** (${top.empCode}, ${top.designation}) — **৳${top.grossSalary.toLocaleString()}/month**.`;
  } else if (parsed.operation === 'min' && isSalaryPrimary) {
    const low = sorted[0];
    answer = `Sobcheye kom salary: **${low.empName}** (${low.empCode}, ${low.designation}) — **৳${low.grossSalary.toLocaleString()}/month**.`;
  } else if (parsed.operation === 'avg' && isSalaryPrimary) {
    answer = `**${sorted.length} jon Employee**-er average gross salary: **৳${Math.round(avgGross).toLocaleString()}** (Total: **৳${totalGross.toLocaleString()}**).`;
  } else if (f.has('email') && !f.has('salary') && !f.has('phone')) {
    const withMail = sorted.filter((e) => Boolean(e.email)).length;
    answer = `Employee-der email status (**${sorted.length} jon**, ${withMail} joner email set ache):`;
  } else if (f.has('phone') && !f.has('salary') && !f.has('email')) {
    answer = `Employee-der phone number (**${sorted.length} jon**):`;
  } else if (isSalaryPrimary) {
    answer = `**${sorted.length} jon Employee**-er mot monthly gross salary **৳${totalGross.toLocaleString()}** (Avg: **৳${Math.round(avgGross).toLocaleString()}**):`;
  }

  return {
    answer,
    sources: ['EmployeePayroll'],
    metrics: [
      { label: 'Employees', value: String(sorted.length), tone: 'blue' },
      { label: 'Monthly Gross', value: `৳${totalGross.toLocaleString()}`, tone: 'emerald' },
    ],
    rows: sorted.map((e) => ({
      title: `${e.empName} (${e.empCode})`,
      subtitle: buildSub(e),
      badge: isSalaryPrimary ? `৳${e.grossSalary.toLocaleString()}` : e.status,
    })),
    links: [{ label: 'Employee Directory', href: '/payroll/employees' }],
    suggestions: ['Tader attendance kemon?', 'Kar salary 20000 er beshi?', 'Pending leave koyta?'],
    context: ctx,
    timestamp,
  };
}

function formatPurchaseOrdersOrSalesAnswer(
  db: ErpSnapshot,
  parsed: ParsedQuery,
  timestamp: string,
  now: Date,
  scopePos?: ErpSnapshot['pos']
): ErpChatResponse {
  let list = scopePos ?? db.pos;
  const primaryDomain = parsed.domains[0]?.domain;
  const isSales = primaryDomain === 'sales' || parsed.domains.some((d) => d.domain === 'sales');
  const isShipment = primaryDomain === 'shipments' || parsed.fields.has('shipmentDate');

  if (parsed.statusFilter && ['Confirmed', 'Pending', 'Approved', 'Rejected'].includes(parsed.statusFilter)) {
    list = list.filter((p) => p.status.toLowerCase() === parsed.statusFilter!.toLowerCase());
  }
  if (parsed.timeFilter) {
    const filtered = list.filter((p) =>
      isShipment
        ? matchesTimeFilter(p.shipmentDate, parsed.timeFilter, now)
        : matchesTimeFilter(p.orderDate, parsed.timeFilter, now) ||
          matchesTimeFilter(p.createdAt, parsed.timeFilter, now)
    );
    if (parsed.timeFilter.kind === 'today' && filtered.length === 0) {
      const allQty = list.reduce((s, p) => s + p.orderQty, 0);
      const allFob = list.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);
      return {
        answer: isSales
          ? `Ajke (${toDateKey(now)}) kono notun sale/PO entry hoyni (**$0.00**). Sob miliye database-e **${list.length} ta PO** ache (Total FOB: **${formatMoney(allFob)}**, ${allQty.toLocaleString()} Pcs).`
          : `Ajke (${toDateKey(now)}) kono notun order nei (**0 ta**). Sob miliye database-e **${list.length} ta PO** ache (${allQty.toLocaleString()} Pcs, **${formatMoney(allFob)}**).`,
        sources: ['PurchaseOrder'],
        metrics: [
          { label: 'Today Orders', value: '0', tone: 'amber' },
          { label: 'Total DB POs', value: String(list.length), tone: 'blue' },
          { label: 'Total FOB', value: formatMoney(allFob), tone: 'emerald' },
        ],
        rows: list.slice(0, 5).map((p) => ({
          title: `${p.poNo} — ${p.buyer.name}`,
          subtitle: `Order: ${formatDateReadable(p.orderDate)} | ${p.orderQty.toLocaleString()} Pcs @ $${p.unitPrice.toFixed(2)} | Ship: ${formatDateReadable(p.shipmentDate)}`,
          badge: p.status,
        })),
        links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
        context: { topic: 'orders', entityIds: list.map((p) => p.id) },
        timestamp,
      };
    }
    list = filtered;
  }

  if (parsed.numericFilter) {
    list = list.filter((p) =>
      isSales
        ? matchesNumericFilter(p.orderQty * p.unitPrice, parsed.numericFilter)
        : matchesNumericFilter(p.orderQty, parsed.numericFilter)
    );
  }

  if (list.length === 0) {
    return {
      answer: 'Filter onujayi database-e kono Purchase Order pawa jayni (**0 ta**).',
      sources: ['PurchaseOrder'],
      links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
      timestamp,
    };
  }

  const totalQty = list.reduce((s, p) => s + p.orderQty, 0);
  const totalFob = list.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);

  let sorted = [...list];
  if (isShipment) {
    sorted.sort((a, b) => new Date(a.shipmentDate).getTime() - new Date(b.shipmentDate).getTime());
  } else if (parsed.operation === 'max') {
    sorted.sort((a, b) => b.orderQty * b.unitPrice - a.orderQty * a.unitPrice);
  } else if (parsed.operation === 'min') {
    sorted.sort((a, b) => a.orderQty * a.unitPrice - b.orderQty * b.unitPrice);
  }

  const first = sorted[0];
  let answer =
    sorted.length === 1
      ? `Database-e **1 ta Purchase Order** ache: **${first.poNo}** (${first.buyer.name}, ${totalQty.toLocaleString()} Pcs, Total FOB: **${formatMoney(totalFob)}**).`
      : `Database-e **${sorted.length} ta Purchase Order** ache (${totalQty.toLocaleString()} Pcs, Total FOB: **${formatMoney(totalFob)}**).`;
  if (isShipment) {
    answer = `Next/Earliest shipment: **${first.poNo}** (${first.buyer.name}, ${first.orderQty.toLocaleString()} Pcs) — Ship Date: **${formatDateReadable(first.shipmentDate)}**.`;
  } else if (isSales) {
    answer = `Total FOB Sale Value (**${sorted.length} ta PO**): **${formatMoney(totalFob)}** (${totalQty.toLocaleString()} Pcs).`;
  } else if (parsed.operation === 'max') {
    answer = `Sobcheye boro order: **${first.poNo}** (${first.buyer.name}) — **${first.orderQty.toLocaleString()} Pcs** = **${formatMoney(first.orderQty * first.unitPrice)}**.`;
  } else if (parsed.operation === 'min') {
    answer = `Sobcheye choto order: **${first.poNo}** (${first.buyer.name}) — **${first.orderQty.toLocaleString()} Pcs** = **${formatMoney(first.orderQty * first.unitPrice)}**.`;
  }

  return {
    answer,
    sources: ['PurchaseOrder'],
    metrics: [
      { label: 'Orders', value: String(sorted.length), tone: 'blue' },
      { label: 'Total Qty', value: `${totalQty.toLocaleString()} Pcs`, tone: 'slate' },
      { label: 'Total FOB', value: formatMoney(totalFob), tone: 'emerald' },
    ],
    rows: sorted.slice(0, 8).map((p) => ({
      title: `${p.poNo} — ${p.buyer.name} (${p.style.styleNo})`,
      subtitle: `${p.orderQty.toLocaleString()} Pcs @ $${p.unitPrice.toFixed(2)} = ${formatMoney(p.orderQty * p.unitPrice)} | Ship: ${formatDateReadable(p.shipmentDate)}`,
      badge: p.status,
    })),
    links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
    suggestions: ['Color size breakdown dekhaw', 'Next shipment kobe?', 'Fabric consumption koto?'],
    context:
      sorted.length === 1
        ? { topic: 'order', entityId: sorted[0].id, entityIds: [sorted[0].id], entityLabel: sorted[0].poNo }
        : { topic: 'orders', entityIds: sorted.map((p) => p.id) },
    timestamp,
  };
}

function formatStylesOrCostingAnswer(
  db: ErpSnapshot,
  parsed: ParsedQuery,
  timestamp: string,
  scopeStyles?: ErpSnapshot['styles']
): ErpChatResponse {
  const list = scopeStyles ?? db.styles;
  if (list.length === 0) {
    return { answer: 'Database-e kono Style record pawa jayni.', sources: ['Style'], timestamp };
  }
  const isCosting = parsed.domains.some((d) => d.domain === 'costing') || parsed.fields.has('profit') || parsed.fields.has('cm');
  const isBom = parsed.domains.some((d) => d.domain === 'fabricBom') || parsed.fields.has('bom');

  if (isCosting) {
    const rows = list.map((s) => {
      const fobDzn = s.fobPrice * 12;
      const cmDzn = s.targetCm * 12;
      const estProfit = fobDzn - fobDzn * 0.03 - (21.5 + 4.2 + 2.1 + 1.2 + cmDzn + 1.5);
      return {
        title: `${s.styleNo} (${s.buyer.name})`,
        subtitle: `FOB: $${fobDzn.toFixed(2)}/dzn ($${s.fobPrice.toFixed(2)}/pc) | Target CM: $${cmDzn.toFixed(2)}/dzn | Est. Net Profit: $${estProfit.toFixed(2)}/dzn`,
        badge: `${((estProfit / (fobDzn || 1)) * 100).toFixed(1)}%`,
      };
    });
    return {
      answer: `Pre-Costing & Profit analysis (**${list.length} ta Style**):`,
      sources: ['Style'],
      rows,
      links: [{ label: 'Pre-Costing Engine', href: '/merchandising/costing' }],
      context:
        list.length === 1
          ? { topic: 'style', entityId: list[0].id, entityIds: [list[0].id], entityLabel: list[0].styleNo }
          : { topic: 'styles', entityIds: list.map((s) => s.id) },
      timestamp,
    };
  }

  if (isBom) {
    const bomRows = list.flatMap((s) =>
      s.fabricBoms.map((b) => ({
        title: `${s.styleNo} — ${b.gmtPartName}: ${b.fabricStructure} (${b.gsm} GSM)`,
        subtitle: `${b.yarnCount} | ${b.composition} | ${b.consumptionPerDzn} Kg/Dzn (Wastage ${b.wastagePct}%)`,
        badge: b.dyeingType || 'Fabric',
      }))
    );
    return {
      answer:
        bomRows.length === 0
          ? `**${list.length} ta Style** ache, kintu kono Fabric BOM entry nei.`
          : `Fabric BOM details (**${bomRows.length} items** across ${list.length} styles):`,
      sources: ['Style', 'StyleFabricBom'],
      rows: bomRows,
      links: [{ label: 'Style Master & BOM', href: '/merchandising/styles' }],
      context:
        list.length === 1
          ? { topic: 'style', entityId: list[0].id, entityIds: [list[0].id], entityLabel: list[0].styleNo }
          : { topic: 'styles', entityIds: list.map((s) => s.id) },
      timestamp,
    };
  }

  return {
    answer: `Database-e mot **${list.length} ta Style** ache:`,
    sources: ['Style', 'StyleFabricBom'],
    rows: list.map((s) => ({
      title: `${s.styleNo} — ${s.buyer.name}`,
      subtitle: `${s.productType} (${s.season}) | SMV: ${s.smv}m | FOB: $${s.fobPrice.toFixed(2)} | BOM: ${s.fabricBoms.length} | POs: ${s._count.purchaseOrders}`,
      badge: s.isActive ? 'Active' : 'Inactive',
    })),
    links: [{ label: 'Style Master', href: '/merchandising/styles' }],
    suggestions: ['Style er fabric BOM dekhaw', 'Pre-costing profit koto?'],
    context:
      list.length === 1
        ? { topic: 'style', entityId: list[0].id, entityIds: [list[0].id], entityLabel: list[0].styleNo }
        : { topic: 'styles', entityIds: list.map((s) => s.id) },
    timestamp,
  };
}

function formatProductionAnswer(db: ErpSnapshot, parsed: ParsedQuery, timestamp: string): ErpChatResponse {
  const primary = parsed.domains[0]?.domain;

  if (primary === 'productionLines') {
    return {
      answer: `Database-e **${db.lines.length} ta Production Line** ache:`,
      sources: ['ProductionLine'],
      rows: db.lines.map((l) => ({
        title: `${l.floorName} — ${l.lineNumber}`,
        subtitle: l.factoryName,
        badge: l.isActive ? 'Active' : 'Inactive',
      })),
      links: [{ label: 'Factory Pipeline', href: '/production/factory-status' }],
      context: { topic: 'lines' },
      timestamp,
    };
  }

  if (primary === 'finishing') {
    if (db.finishingTargets.length === 0) {
      return {
        answer: 'Database-e kono Daily Finishing Target record nei (**0 ta**).',
        sources: ['DailyFinishingTarget'],
        links: [{ label: 'Finishing Target', href: '/production/finishing-target' }],
        context: { topic: 'finishing' },
        timestamp,
      };
    }
    const totalDayTgt = db.finishingTargets.reduce(
      (sum, ft) => sum + ft.allocations.reduce((a, x) => a + x.dayTarget, 0),
      0
    );
    const totalPacked = db.finishingTargets.reduce(
      (sum, ft) => sum + ft.hourlyOutputs.reduce((a, x) => a + x.actualPacked, 0),
      0
    );
    return {
      answer: `Finishing Target: **${db.finishingTargets.length} ta** plan ache (Day Target: **${totalDayTgt.toLocaleString()} Pcs**, Hourly Packed: **${totalPacked.toLocaleString()} Pcs**).`,
      sources: ['DailyFinishingTarget', 'FinishingTargetAllocation', 'HourlyFinishingOutput'],
      rows: db.finishingTargets.map((ft) => {
        const manpower =
          ft.qualityManCount + ft.ironManCount + ft.suckerManCount + ft.polyManCount + ft.packingManCount;
        return {
          title: `${ft.floorName} / ${ft.lineNo} (${formatDateReadable(ft.targetDate)})`,
          subtitle: `Effi: ${ft.targetEfficiencyPct}% | Manpower: ${manpower} (QC ${ft.qualityManCount}, Iron ${ft.ironManCount}, Poly ${ft.polyManCount}, Pack ${ft.packingManCount}) | ${ft.allocations.map((a) => `${a.poNo}: ${a.dayTarget} pcs`).join(', ') || 'No PO'}`,
          badge: `${ft.targetHour}h`,
        };
      }),
      links: [{ label: 'Finishing Target', href: '/production/finishing-target' }],
      context: { topic: 'finishing' },
      timestamp,
    };
  }

  if (primary === 'sewing') {
    if (db.sewingTargets.length === 0) {
      return {
        answer: `Database-e **${db.lines.length} ta Production Line** ache, kintu kono Daily Sewing Target record entry hoyni (**0 ta**).`,
        sources: ['DailySewingTarget', 'ProductionLine'],
        links: [{ label: 'Sewing Target', href: '/production/sewing-target' }],
        context: { topic: 'sewing' },
        timestamp,
      };
    }
    return {
      answer: `Daily Sewing Target: **${db.sewingTargets.length} ta** plan ache:`,
      sources: ['DailySewingTarget', 'HourlySewingOutput'],
      rows: db.sewingTargets.map((st) => {
        const actual = st.hourlyOutputs.reduce((s, h) => s + h.actualOutput, 0);
        return {
          title: `${st.line.floorName} / ${st.line.lineNumber} — ${st.purchaseOrder.poNo}`,
          subtitle: `Target: ${st.totalDailyTarget} pcs (${st.hourlyTarget}/hr) | Actual: ${actual} pcs | Ops: ${st.operatorsCount}`,
          badge: `${st.targetEfficiencyPct}%`,
        };
      }),
      links: [{ label: 'Sewing Target', href: '/production/sewing-target' }],
      context: { topic: 'sewing' },
      timestamp,
    };
  }

  if (primary === 'cutting') {
    const cuttingEmps = db.employees.filter((e) => e.department.toLowerCase() === 'cutting');
    const cuttingRej = db.rejections.reduce((s, r) => s + r.cuttingReject, 0);
    return {
      answer: `Cutting Summary: **${cuttingEmps.length} jon Cutting employee**, **${db.cuttingLimits.length} Cutting Limit rule**, Cutting Rejections: **${cuttingRej} Pcs**. (Daily Cutting Table Allocation /production/cutting-target page-e live run hoy).`,
      sources: ['EmployeePayroll', 'CuttingLimitSet', 'GarmentRejection', 'PurchaseOrder'],
      rows: [
        ...db.pos.slice(0, 4).map((p) => ({
          title: `${p.poNo} (${p.buyer.name})`,
          subtitle: `Order Qty: ${p.orderQty.toLocaleString()} Pcs | Excess Cut Allowed: ${p.excessCutPct}%`,
          badge: p.status,
        })),
        ...cuttingEmps.map((e) => ({
          title: `${e.empName} (${e.empCode})`,
          subtitle: `${e.designation} | ${e.section}`,
          badge: e.status,
        })),
      ],
      links: [
        { label: 'Cutting Target', href: '/production/cutting-target' },
        { label: 'Cutting Limit', href: '/settings/cutting-limit' },
      ],
      context: { topic: 'cutting' },
      timestamp,
    };
  }

  if (primary === 'rejections') {
    const totalRejects = db.rejections.reduce((s, r) => s + r.totalReject, 0);
    return {
      answer:
        db.rejections.length === 0
          ? 'Database-e ekhono kono Garment Rejection record nei (**0 rejects**).'
          : `Total Garment Rejection: **${totalRejects.toLocaleString()} Pcs** (${db.rejections.length} records).`,
      sources: ['GarmentRejection'],
      rows: db.rejections.slice(0, 6).map((r) => ({
        title: `${r.purchaseOrder.poNo} — ${r.colorName} (${r.sizeLabel})`,
        subtitle: `Cut: ${r.cuttingReject} | Sew: ${r.sewingReject} | Finish: ${r.finishingReject}`,
        badge: `${r.totalReject} Reject`,
      })),
      links: [{ label: 'Factory Pipeline', href: '/production/factory-status' }],
      context: { topic: 'rejections' },
      timestamp,
    };
  }

  const totalFinDayTarget = db.finishingTargets.reduce(
    (sum, ft) => sum + ft.allocations.reduce((a, x) => a + x.dayTarget, 0),
    0
  );
  return {
    answer: `Production Summary: **${db.lines.length} Lines**, **${db.sewingTargets.length} Sewing Targets**, **${db.finishingTargets.length} Finishing Plans** (${totalFinDayTarget.toLocaleString()} Pcs day target), **${db.rejections.length} Rejection Records**.`,
    sources: ['ProductionLine', 'DailySewingTarget', 'DailyFinishingTarget', 'GarmentRejection'],
    metrics: [
      { label: 'Lines', value: String(db.lines.length), tone: 'blue' },
      { label: 'Sewing Targets', value: String(db.sewingTargets.length), tone: 'slate' },
      { label: 'Finishing Plans', value: String(db.finishingTargets.length), tone: 'emerald' },
      { label: 'Rejections', value: String(db.rejections.length), tone: 'rose' },
    ],
    links: [{ label: 'Factory Pipeline', href: '/production/factory-status' }],
    context: { topic: 'production' },
    timestamp,
  };
}

function formatAttendanceAnswer(
  db: ErpSnapshot,
  parsed: ParsedQuery,
  timestamp: string,
  now: Date,
  scopeEmpIds?: string[]
): ErpChatResponse {
  let records = db.attendances;
  if (scopeEmpIds?.length) {
    records = records.filter((r) => scopeEmpIds.includes(r.empId));
  }
  if (parsed.departmentFilter) {
    records = records.filter((r) => r.employee.department.toLowerCase().includes(parsed.departmentFilter!.toLowerCase()));
  }
  if (records.length === 0) {
    return { answer: 'Database-e kono Attendance record nei.', sources: ['AttendanceRecord'], timestamp };
  }

  let note = '';
  let scope = records;
  if (parsed.timeFilter) {
    const timeMatched = records.filter((r) => matchesTimeFilter(r.attendDate, parsed.timeFilter, now));
    if (timeMatched.length > 0) {
      scope = timeMatched;
    } else if (parsed.timeFilter.kind === 'today') {
      const latestKey = toDateKey(records[0].attendDate);
      scope = records.filter((r) => toDateKey(r.attendDate) === latestKey);
      note = `Ajke (${toDateKey(now)}) attendance entry nei; latest **${formatDateReadable(records[0].attendDate)}** onujayi: `;
    } else {
      return {
        answer: 'Oi somoyer kono attendance record database-e pawa jayni.',
        sources: ['AttendanceRecord'],
        timestamp,
      };
    }
  } else {
    const latestKey = toDateKey(records[0].attendDate);
    scope = records.filter((r) => toDateKey(r.attendDate) === latestKey);
  }

  if (parsed.statusFilter === 'Absent') {
    const absents = scope.filter((r) => r.status === 'A');
    return {
      answer:
        absents.length === 0
          ? `${note}Kew absent nei (0 Absent).`
          : `${note}**${absents.length} jon Absent**: ${absents.map((r) => `${r.employee.empName} (${r.empCode}, ${r.employee.department})`).join(', ')}.`,
      sources: ['AttendanceRecord'],
      rows: absents.map((r) => ({
        title: `${r.employee.empName} (${r.empCode})`,
        subtitle: `${r.employee.designation} | ${r.employee.department} | ${formatDateReadable(r.attendDate)}`,
        badge: 'Absent',
      })),
      links: [{ label: 'Attendance Details', href: '/payroll/attendance-details' }],
      context: { topic: 'attendance', entityIds: absents.map((r) => r.empId) },
      timestamp,
    };
  }

  if (parsed.statusFilter === 'Late' || parsed.fields.has('late')) {
    const lates = scope.filter((r) => r.status === 'L' || r.lateMinutes > 0);
    return {
      answer:
        lates.length === 0
          ? `${note}Kew late nei (0 Late).`
          : `${note}**${lates.length} jon Late**: ${lates.map((r) => `${r.employee.empName} (${r.lateMinutes} min)`).join(', ')}.`,
      sources: ['AttendanceRecord'],
      rows: lates.map((r) => ({
        title: `${r.employee.empName} (${r.empCode})`,
        subtitle: `In: ${r.inTime || '-'} | Late: ${r.lateMinutes}m | ${formatDateReadable(r.attendDate)}`,
        badge: `${r.lateMinutes}m Late`,
      })),
      links: [{ label: 'Attendance Details', href: '/payroll/attendance-details' }],
      context: { topic: 'attendance', entityIds: lates.map((r) => r.empId) },
      timestamp,
    };
  }

  if (parsed.fields.has('ot')) {
    const otList = [...scope].filter((r) => r.overtimeHours > 0).sort((a, b) => b.overtimeHours - a.overtimeHours);
    const totalOt = otList.reduce((s, r) => s + r.overtimeHours, 0);
    return {
      answer:
        otList.length === 0
          ? `${note}Kono overtime record nei (0 hrs).`
          : `${note}Total Overtime: **${totalOt} hrs** (${otList.length} jon). Top OT: **${otList[0].employee.empName}** (${otList[0].overtimeHours} hrs).`,
      sources: ['AttendanceRecord'],
      rows: otList.map((r) => ({
        title: `${r.employee.empName} (${r.empCode})`,
        subtitle: `${r.employee.department} | In: ${r.inTime || '-'} Out: ${r.outTime || '-'}`,
        badge: `${r.overtimeHours}h OT`,
      })),
      links: [{ label: 'Attendance Details', href: '/payroll/attendance-details' }],
      context: { topic: 'attendance', entityIds: otList.map((r) => r.empId) },
      timestamp,
    };
  }

  const pCount = scope.filter((r) => r.status === 'P').length;
  const lCount = scope.filter((r) => r.status === 'L').length;
  const aCount = scope.filter((r) => r.status === 'A').length;
  const totalOt = scope.reduce((s, r) => s + r.overtimeHours, 0);

  return {
    answer: `${note}Attendance (**${formatDateReadable(scope[0].attendDate)}**): Present **${pCount}**, Late **${lCount}**, Absent **${aCount}**, Overtime **${totalOt} hrs**.`,
    sources: ['AttendanceRecord'],
    metrics: [
      { label: 'Present', value: String(pCount), tone: 'emerald' },
      { label: 'Late', value: String(lCount), tone: 'amber' },
      { label: 'Absent', value: String(aCount), tone: 'rose' },
      { label: 'Overtime', value: `${totalOt}h`, tone: 'blue' },
    ],
    rows: scope.map((r) => ({
      title: `${r.employee.empName} (${r.empCode})`,
      subtitle: `In: ${r.inTime || '-'} | Out: ${r.outTime || '-'} | Late: ${r.lateMinutes}m | OT: ${r.overtimeHours}h`,
      badge: r.status,
    })),
    links: [{ label: 'Attendance Details', href: '/payroll/attendance-details' }],
    context: { topic: 'attendance', entityIds: scope.map((r) => r.empId) },
    timestamp,
  };
}

function formatLeaveAnswer(
  db: ErpSnapshot,
  parsed: ParsedQuery,
  timestamp: string,
  scopeEmpIds?: string[]
): ErpChatResponse {
  let leaves = db.leaves;
  if (scopeEmpIds?.length) {
    leaves = leaves.filter((l) => scopeEmpIds.includes(l.empId));
  }
  if (parsed.statusFilter && ['Pending', 'Approved', 'Rejected'].includes(parsed.statusFilter)) {
    leaves = leaves.filter((l) => l.status.toLowerCase() === parsed.statusFilter!.toLowerCase());
  }

  const pendingCount = db.leaves.filter((l) => l.status === 'Pending').length;
  const approvedCount = db.leaves.filter((l) => l.status === 'Approved').length;

  return {
    answer:
      leaves.length === 0
        ? `Oi filter-e kono Leave Application nei (0 ta).`
        : parsed.statusFilter === 'Pending'
          ? `**${leaves.length} ta Pending Leave** approve howar baki ache:`
          : `Leave Applications: **${leaves.length} ta** (${pendingCount} Pending, ${approvedCount} Approved):`,
    sources: ['LeaveApplication'],
    rows: leaves.map((l) => ({
      title: `${l.employee.empName} (${l.empCode}) — ${l.leaveType}`,
      subtitle: `${formatDateReadable(l.startDate)} – ${formatDateReadable(l.endDate)} (${l.totalDays} days) | Reason: ${l.reason}`,
      badge: l.status,
    })),
    links: [{ label: 'Leave Approval', href: '/payroll/leave-approval' }],
    context: { topic: 'leave', entityIds: leaves.map((l) => l.empId) },
    timestamp,
  };
}

function formatManpowerAnswer(db: ErpSnapshot, parsed: ParsedQuery, timestamp: string): ErpChatResponse {
  let budgets = db.manpowerBudgets;
  let reqs = db.manpowerReqs;
  if (parsed.departmentFilter) {
    budgets = budgets.filter((b) => b.department.toLowerCase().includes(parsed.departmentFilter!.toLowerCase()));
    reqs = reqs.filter((r) => r.department.toLowerCase().includes(parsed.departmentFilter!.toLowerCase()));
  }
  if (parsed.statusFilter && ['Pending', 'Approved', 'Rejected'].includes(parsed.statusFilter)) {
    reqs = reqs.filter((r) => r.status.toLowerCase() === parsed.statusFilter!.toLowerCase());
  }

  const totalBudget = budgets.reduce((s, b) => s + b.budgetManpower, 0);
  const totalExisting = budgets.reduce((s, b) => s + b.existingManpower, 0);
  const shortfall = Math.max(0, totalBudget - totalExisting);
  const pendingReqs = reqs.filter((r) => r.status === 'Pending').length;

  return {
    answer: `Manpower Budget: **${totalBudget}**, Existing: **${totalExisting}**, Shortfall/Vacancy: **${shortfall}**. Requisitions: **${reqs.length}** (**${pendingReqs} Pending**).`,
    sources: ['ManpowerBudget', 'ManpowerRequisition'],
    metrics: [
      { label: 'Budget', value: String(totalBudget), tone: 'blue' },
      { label: 'Existing', value: String(totalExisting), tone: 'emerald' },
      { label: 'Shortfall', value: String(shortfall), tone: 'amber' },
      { label: 'Requisitions', value: String(reqs.length), tone: 'slate' },
    ],
    rows: [
      ...budgets.map((b) => ({
        title: `${b.department} — ${b.designationGroup} (${b.section})`,
        subtitle: `Existing ${b.existingManpower} / Budget ${b.budgetManpower}`,
        badge: `Short ${Math.max(0, b.budgetManpower - b.existingManpower)}`,
      })),
      ...reqs.map((r) => ({
        title: `Req ${r.requisitionNo} — ${r.department}`,
        subtitle: `Required: ${r.requiredCount} (${r.remarks || '-'})`,
        badge: r.status,
      })),
    ],
    links: [
      { label: 'Manpower Budget', href: '/payroll/manpower-budget' },
      { label: 'Requisitions', href: '/payroll/manpower-requisition' },
    ],
    context: { topic: 'manpower' },
    timestamp,
  };
}

function formatCatalogOrSettingsAnswer(
  db: ErpSnapshot,
  domain: ErpDomain,
  timestamp: string
): ErpChatResponse {
  if (domain === 'buyerBrands') {
    const buyerMap = new Map(db.buyers.map((b) => [b.id, b.name]));
    return {
      answer: `Database-e **${db.buyerBrands.length} ta Buyer Brand** ache:`,
      sources: ['BuyerBrand', 'Buyer'],
      rows: db.buyerBrands.map((br) => ({
        title: br.name,
        subtitle: `Buyer: ${buyerMap.get(br.buyerId) || 'N/A'}${br.remarks ? ` | ${br.remarks}` : ''}`,
        badge: br.isActive ? 'Active' : 'Inactive',
      })),
      links: [{ label: 'Buyer Brands', href: '/merchandising/buyer-brands' }],
      context: { topic: 'buyerBrands' },
      timestamp,
    };
  }
  if (domain === 'buyingAgents') {
    return {
      answer: `Database-e kono separate **BuyingAgent** table nei (Buying Agents /merchandising/buying-agents page-e UI list hisabe manage hoy).`,
      sources: [],
      links: [{ label: 'Buying Agent Setup', href: '/merchandising/buying-agents' }],
      context: { topic: 'buyingAgents' },
      timestamp,
    };
  }
  if (domain === 'approvalGroups') {
    return {
      answer: `Database-e **${db.approvalGroups.length} ta Approval Workflow Group** ache:`,
      sources: ['ApprovalGroup', 'ApprovalGroupMember'],
      rows: db.approvalGroups.map((g) => ({
        title: `${g.groupName} (${g.approvalType})`,
        subtitle: g.members.map((m) => `L${m.levelNumber}: ${m.username} (${m.userRole})`).join(' → '),
        badge: `${g.levelsCount} Levels`,
      })),
      links: [{ label: 'Approval Groups', href: '/settings/approval-groups' }],
      context: { topic: 'settings' },
      timestamp,
    };
  }
  if (domain === 'garmentParts') {
    return {
      answer: `Database-e **${db.garmentParts.length} ta Garment Part** configure kora ache:`,
      sources: ['GarmentPart'],
      rows: db.garmentParts.map((gp) => ({
        title: gp.name,
        subtitle: `Use Area: ${gp.useArea}${gp.considerAsRib ? ' | Rib Part' : ''}`,
        badge: `#${gp.sortingOrder}`,
      })),
      links: [{ label: 'Garment Parts', href: '/settings/garment-parts' }],
      context: { topic: 'settings' },
      timestamp,
    };
  }
  if (domain === 'seasons') {
    return {
      answer: `Database-e **${db.seasons.length} ta Season** ache: ${db.seasons.map((s) => `${s.name} (${s.code || '-'})`).join(', ')}.`,
      sources: ['Season'],
      rows: db.seasons.map((s) => ({ title: s.name, subtitle: `Code: ${s.code || '-'}`, badge: s.isActive ? 'Active' : 'Inactive' })),
      links: [{ label: 'Seasons', href: '/merchandising/seasons' }],
      context: { topic: 'settings' },
      timestamp,
    };
  }
  if (domain === 'productTypes') {
    return {
      answer: `Database-e **${db.productTypes.length} ta Product Type** ache: ${db.productTypes.map((p) => `${p.name} (${p.category})`).join(', ')}.`,
      sources: ['ProductType'],
      rows: db.productTypes.map((p) => ({ title: p.name, subtitle: `Category: ${p.category}`, badge: p.isActive ? 'Active' : 'Inactive' })),
      context: { topic: 'settings' },
      timestamp,
    };
  }
  if (domain === 'poBreakdowns') {
    return {
      answer: `PO Color & Size Breakdown (**${db.poBreakdowns.length} entries**):`,
      sources: ['PoBreakdown'],
      rows: db.poBreakdowns.slice(0, 10).map((cb) => ({
        title: `${cb.po.poNo} — ${cb.colorName} (Size ${cb.sizeLabel})`,
        subtitle: `Buyer: ${cb.po.buyer.name} | Qty: ${cb.quantity.toLocaleString()} Pcs`,
        badge: cb.colorCode || undefined,
      })),
      links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
      context: { topic: 'orders' },
      timestamp,
    };
  }
  if (domain === 'jobCombine') {
    return {
      answer:
        db.jobCombines.length === 0
          ? 'Database-e ekhono kono Job PO Combine batch nei (**0 ta**).'
          : `Database-e **${db.jobCombines.length} ta Job PO Combine** record ache.`,
      sources: ['JobPoCombine'],
      rows: db.jobCombines.slice(0, 6).map((j) => ({
        title: `Job ${j.jobNo}`,
        subtitle: `PO ID: ${j.poId} | Allocated: ${j.allocatedQty.toLocaleString()} Pcs`,
      })),
      links: [{ label: 'PO Combine', href: '/merchandising/po-combine' }],
      context: { topic: 'orders' },
      timestamp,
    };
  }
  if (domain === 'cuttingLimit') {
    return {
      answer:
        db.cuttingLimits.length === 0
          ? 'Database-e separate Cutting Limit rule nei (PO default excess cut % use hoy).'
          : `Database-e **${db.cuttingLimits.length} ta Cutting Limit** rule ache.`,
      sources: ['CuttingLimitSet'],
      rows: db.cuttingLimits.map((c) => ({
        title: `${c.buyerName} — ${c.itemType}`,
        subtitle: `Qty ${c.orderQtyFrom}–${c.orderQtyTo} | Excess Cut: ${c.excessCutAllowed}% | Short Ship: ${c.shortShipAllowed}%`,
      })),
      links: [{ label: 'Cutting Limit', href: '/settings/cutting-limit' }],
      context: { topic: 'settings' },
      timestamp,
    };
  }

  const fmt = db.serialFormats[0];
  const fmtPreview = fmt ? `${fmt.pattern1}${fmt.separator}${fmt.pattern2}${fmt.separator}${fmt.pattern3}` : 'Not set';
  return {
    answer: `Master Settings: **${db.approvalGroups.length} Approval Groups**, **${db.garmentParts.length} Garment Parts**, **${db.seasons.length} Seasons**, **${db.productTypes.length} Product Types**, Job Serial: \`${fmtPreview}\`.`,
    sources: ['ApprovalGroup', 'GarmentPart', 'Season', 'ProductType', 'JobSerialFormat'],
    links: [{ label: 'Master Settings', href: '/settings/approval-groups' }],
    context: { topic: 'settings' },
    timestamp,
  };
}

function formatOverviewAnswer(db: ErpSnapshot, timestamp: string): ErpChatResponse {
  const totalQty = db.pos.reduce((s, p) => s + p.orderQty, 0);
  const totalFob = db.pos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);
  const activeEmps = db.employees.filter((e) => e.status === 'Active');
  const totalGross = activeEmps.reduce((s, e) => s + e.grossSalary, 0);
  const pendingLeaves = db.leaves.filter((l) => l.status === 'Pending').length;
  const uniqueSuppliers = new Set(db.workOrders.map((w) => w.supplierName.trim().toLowerCase())).size;

  return {
    answer:
      `**RegardsGarmentsERP Live Summary**: **${db.buyers.length} Buyers**, **${db.styles.length} Styles**, **${db.pos.length} POs** (${totalQty.toLocaleString()} Pcs, **${formatMoney(totalFob)}**), **${uniqueSuppliers} Suppliers** (${db.workOrders.length} WOs), **${db.lines.length} Lines**, **${db.employees.length} Employees** (Gross **৳${totalGross.toLocaleString()}**), **${pendingLeaves} Pending Leave**.`,
    sources: ['Buyer', 'Style', 'PurchaseOrder', 'WorkOrder', 'ProductionLine', 'EmployeePayroll', 'LeaveApplication'],
    metrics: [
      { label: 'Buyers', value: String(db.buyers.length), tone: 'blue' },
      { label: 'PO FOB Value', value: formatMoney(totalFob), tone: 'emerald' },
      { label: 'Employees', value: String(db.employees.length), tone: 'slate' },
      { label: 'Pending Leave', value: String(pendingLeaves), tone: 'amber' },
    ],
    links: [{ label: 'Executive Dashboard', href: '/dashboard' }],
    suggestions: ['Buyer der name o gmail dao', 'Ajke koyta order asche?', 'Pending leave dekhaw'],
    context: { topic: 'overview' },
    timestamp,
  };
}

function formatStandaloneFieldQuery(db: ErpSnapshot, parsed: ParsedQuery, timestamp: string): ErpChatResponse {
  const f = parsed.fields;
  if (f.has('email') || f.has('phone') || f.has('contact')) {
    const rows: ErpChatRow[] = [
      ...db.buyers.map((b) => ({
        title: `Buyer: ${b.name} (${b.code})`,
        subtitle: `Email: ${b.email || 'Not set'} | Contact: ${b.contactPerson || '-'} | Phone: ${b.phone || '-'}`,
        badge: b.country || 'Buyer',
      })),
      ...db.employees
        .filter((e) => (f.has('email') ? Boolean(e.email) : Boolean(e.phone)))
        .map((e) => ({
          title: `Employee: ${e.empName} (${e.empCode})`,
          subtitle: `Phone: ${e.phone || '-'} | Email: ${e.email || 'Not set'}`,
          badge: e.department,
        })),
    ];
    return {
      answer: f.has('email')
        ? `Database-e **${db.buyers.length} ta Buyer**-er email address pawa geche:`
        : `Database-er contact & phone list:`,
      sources: ['Buyer', 'EmployeePayroll'],
      rows,
      links: [{ label: 'Buyers', href: '/merchandising/buyers' }],
      context: { topic: 'buyers', entityIds: db.buyers.map((b) => b.id) },
      timestamp,
    };
  }
  return formatCatalogOrSettingsAnswer(db, 'poBreakdowns', timestamp);
}

async function optionalLlmFallback(
  rawQuery: string,
  db: ErpSnapshot,
  history: ErpChatHistoryItem[] | undefined,
  timestamp: string
): Promise<ErpChatResponse | null> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!geminiKey && !openaiKey) return null;

  const compactDb = {
    buyers: db.buyers.map((b) => ({ code: b.code, name: b.name, email: b.email, phone: b.phone, contact: b.contactPerson, country: b.country })),
    brands: db.buyerBrands.map((br) => ({ name: br.name, remarks: br.remarks })),
    styles: db.styles.map((s) => ({ styleNo: s.styleNo, buyer: s.buyer.name, productType: s.productType, season: s.season, smv: s.smv, fobPrice: s.fobPrice, targetCm: s.targetCm })),
    purchaseOrders: db.pos.map((p) => ({ poNo: p.poNo, jobNo: p.jobNo, buyer: p.buyer.name, style: p.style.styleNo, qty: p.orderQty, unitPrice: p.unitPrice, orderDate: toDateKey(p.orderDate), shipmentDate: toDateKey(p.shipmentDate), status: p.status })),
    workOrders: db.workOrders.map((w) => ({ workOrderNo: w.workOrderNo, type: w.woType, supplierName: w.supplierName, supplierContact: w.supplierContact, totalAmount: w.totalAmount })),
    employees: db.employees.map((e) => ({ empCode: e.empCode, name: e.empName, designation: e.designation, department: e.department, salary: e.grossSalary, phone: e.phone, email: e.email, payMode: e.payMode, status: e.status })),
    attendance: db.attendances.slice(0, 20).map((a) => ({ empName: a.employee.empName, date: toDateKey(a.attendDate), status: a.status, lateMin: a.lateMinutes, otHours: a.overtimeHours })),
    leaves: db.leaves.map((l) => ({ empName: l.employee.empName, type: l.leaveType, days: l.totalDays, status: l.status, reason: l.reason })),
    manpowerBudgets: db.manpowerBudgets.map((m) => ({ department: m.department, designation: m.designationGroup, existing: m.existingManpower, budget: m.budgetManpower })),
    productionLinesCount: db.lines.length,
    finishingTargetsCount: db.finishingTargets.length,
    sewingTargetsCount: db.sewingTargets.length,
    accountHeads: db.accountHeads.map((a) => ({ code: a.code, name: a.name, type: a.accountType, opening: a.openingBalance })),
    vouchers: db.vouchers.slice(0, 20).map((v) => ({ no: v.voucherNo, type: v.voucherType, account: v.account.name, party: v.partyName, amount: v.amount, narration: v.narration })),
    exportLcs: db.exportLcs.map((l) => ({ lcNo: l.lcNo, buyer: l.buyerName, lcValue: l.lcValue, realized: l.realizedAmount, status: l.status })),
    payrollRuns: db.payrollRuns.slice(0, 20).map((r) => ({ month: r.monthKey, emp: r.empName, net: r.netPayable, status: r.status })),
    manpowerRequisitions: db.manpowerReqs.map((r) => ({ no: r.requisitionNo, dept: r.department, reqCount: r.requiredCount, status: r.status })),
  };

  const systemPrompt =
    `You are RegardsGarmentsERP AI Assistant. Answer the user's question (which may be in Banglish, Bengali, or English) strictly and ONLY using the live database JSON below. ` +
    `Never invent records or numbers. If something is empty/missing in the DB, say so clearly. ` +
    `Respond in JSON with keys: {"answer": string, "rows": [{"title": string, "subtitle": string, "badge"?: string}]}.\n\n` +
    `Live DB:\n${JSON.stringify(compactDb)}`;

  try {
    if (geminiKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              ...(history || []).slice(-4).map((h) => ({
                role: h.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: h.text }],
              })),
              { role: 'user', parts: [{ text: `${systemPrompt}\n\nUser Question: ${rawQuery}` }] },
            ],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
        }
      );
      if (res.ok) {
        const json = await res.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsedJson = JSON.parse(text);
          if (typeof parsedJson?.answer === 'string') {
            return {
              answer: parsedJson.answer,
              rows: Array.isArray(parsedJson.rows) ? parsedJson.rows : undefined,
              sources: ['LiveERP'],
              timestamp,
            };
          }
        }
      }
    } else if (openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          temperature: 0.1,
          messages: [
            { role: 'system', content: systemPrompt },
            ...(history || []).slice(-4).map((h) => ({ role: h.role, content: h.text })),
            { role: 'user', content: rawQuery },
          ],
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const text = json?.choices?.[0]?.message?.content;
        if (text) {
          const parsedJson = JSON.parse(text);
          if (typeof parsedJson?.answer === 'string') {
            return {
              answer: parsedJson.answer,
              rows: Array.isArray(parsedJson.rows) ? parsedJson.rows : undefined,
              sources: ['LiveERP'],
              timestamp,
            };
          }
        }
      }
    }
  } catch (err) {
    console.warn('Optional LLM fallback failed, using local engine:', err);
  }
  return null;
}

export async function answerFromErpDatabase(
  rawQuery: string,
  lastContext?: ErpChatContext | null,
  history?: ErpChatHistoryItem[],
  currentPath?: string
): Promise<ErpChatResponse> {
  const query = rawQuery.trim();
  const now = new Date();
  const timestamp = now.toISOString();

  if (!query) {
    return {
      answer: 'Proshno likhun — ami ERP database theke exact answer dibo.',
      sources: [],
      timestamp,
    };
  }

  const parsed = parseErpQuery(query);
  const rawLower = query.toLowerCase();
  const db = await loadErpSnapshot();

  // 1. Direct Entity Matching (PO, Employee, Style, Requisition, WorkOrder, Buyer)
  const matchedPos = findMatchingPos(rawLower, db.pos);
  const matchedEmps = findMatchingEmployees(rawLower, parsed.normalized, db.employees);
  const matchedStyles = findMatchingStyles(rawLower, db.styles);
  const matchedReqs = findMatchingReqs(rawLower, db.manpowerReqs);
  const matchedWos = findMatchingWorkOrders(rawLower, db.workOrders);
  const matchedBuyers = findMatchingBuyers(rawLower, parsed.normalized, db.buyers);

  const primaryDomain = parsed.domains[0]?.domain;

  // 1a. Specific PO matched
  if (matchedPos.length > 0 && !parsed.wantAll) {
    const po = matchedPos[0];
    if (parsed.fields.has('bom') || primaryDomain === 'fabricBom') {
      const boms = po.style.fabricBoms;
      const dozens = po.orderQty / 12;
      return {
        answer:
          boms.length === 0
            ? `**${po.poNo}** (Style ${po.style.styleNo})-er jonno kono Fabric BOM entry nei.`
            : `**${po.poNo}** (${po.orderQty.toLocaleString()} Pcs = ${dozens.toFixed(1)} Dzn, Style **${po.style.styleNo}**)-er Fabric requirement:`,
        sources: ['PurchaseOrder', 'StyleFabricBom'],
        rows: boms.map((b) => {
          const reqKg = dozens * b.consumptionPerDzn * (1 + b.wastagePct / 100);
          return {
            title: `${b.gmtPartName}: ${b.fabricStructure} (${b.gsm} GSM)`,
            subtitle: `${b.consumptionPerDzn} Kg/Dzn + ${b.wastagePct}% wastage | Total Req: ~${reqKg.toFixed(1)} Kg`,
            badge: b.yarnCount,
          };
        }),
        links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
        context: { topic: 'order', entityId: po.id, entityIds: [po.id], entityLabel: po.poNo },
        timestamp,
      };
    }

    const totalValue = po.orderQty * po.unitPrice;
    const colors = Array.from(new Set(po.colorBreakdowns.map((b) => b.colorName)));
    return {
      answer: `**${po.poNo}** (Job: ${po.jobNo || 'N/A'}): Buyer **${po.buyer.name}**, Style **${po.style.styleNo}**, Qty **${po.orderQty.toLocaleString()} Pcs** @ **$${po.unitPrice.toFixed(2)}** = **${formatMoney(totalValue)}**. Shipment: **${formatDateReadable(po.shipmentDate)}** (${po.status}).`,
      sources: ['PurchaseOrder', 'PoBreakdown'],
      rows: parsed.fields.has('colorSize')
        ? po.colorBreakdowns.map((cb) => ({
            title: `${cb.colorName} — Size ${cb.sizeLabel}`,
            subtitle: `Quantity: ${cb.quantity.toLocaleString()} Pcs`,
            badge: cb.colorCode || undefined,
          }))
        : [
            {
              title: `Order Date: ${formatDateReadable(po.orderDate)} | Colors: ${colors.join(', ') || 'None'}`,
              subtitle: `Excess Cut: ${po.excessCutPct}% | Breakdowns: ${po.colorBreakdowns.length} | Work Orders: ${po.workOrders.length}`,
              badge: po.status,
            },
          ],
      links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
      suggestions: ['Color size breakdown dekhaw', 'Fabric requirement koto kg?'],
      context: { topic: 'order', entityId: po.id, entityIds: [po.id], entityLabel: po.poNo },
      timestamp,
    };
  }

  // 1b. Specific Requisition matched
  if (matchedReqs.length > 0) {
    const r = matchedReqs[0];
    return {
      answer: `**${r.requisitionNo}** — ${r.department} (${r.section}): Existing **${r.existingCount}**, Budget **${r.budgetCount}**, Required **${r.requiredCount}**. Status: **${r.status}**.`,
      sources: ['ManpowerRequisition'],
      links: [{ label: 'Manpower Requisitions', href: '/payroll/manpower-requisition' }],
      context: { topic: 'manpower', entityId: r.id, entityIds: [r.id] },
      timestamp,
    };
  }

  // 1c. Specific Work Order matched
  if (matchedWos.length > 0 && primaryDomain !== 'suppliers') {
    const w = matchedWos[0];
    return {
      answer: `**${w.workOrderNo}** (${w.woType}) — Supplier: **${w.supplierName}** (${w.supplierContact || '-'}), PO: **${w.purchaseOrder.poNo}**, Amount: **${formatMoney(w.totalAmount)}**, Status: **${w.approvalStatus}**.`,
      sources: ['WorkOrder'],
      links: [{ label: 'Work Orders', href: '/merchandising/work-orders' }],
      context: { topic: 'workOrders', entityId: w.id, entityIds: [w.id] },
      timestamp,
    };
  }

  // 1d. Specific Employee(s) matched
  if (matchedEmps.length > 0 && !parsed.wantAll) {
    if (primaryDomain === 'attendance') {
      return formatAttendanceAnswer(db, parsed, timestamp, now, matchedEmps.map((e) => e.id));
    }
    if (primaryDomain === 'leave') {
      return formatLeaveAnswer(db, parsed, timestamp, matchedEmps.map((e) => e.id));
    }
    return formatEmployeesAnswer(db, parsed, timestamp, matchedEmps);
  }

  // 1e. Specific Style matched
  if (matchedStyles.length > 0 && !parsed.wantAll) {
    return formatStylesOrCostingAnswer(db, parsed, timestamp, matchedStyles);
  }

  // 1f. Specific Buyer(s) matched (supports cross-entity: "AURORA er order koyta?" / "AURORA er style?" / "AURORA er gmail?")
  if (matchedBuyers.length > 0 && !parsed.wantAll) {
    const buyerIds = new Set(matchedBuyers.map((b) => b.id));
    if (primaryDomain === 'buyerBrands') {
      const brands = db.buyerBrands.filter((br) => buyerIds.has(br.buyerId));
      return {
        answer: `${matchedBuyers.map((b) => b.name).join(', ')}-er **${brands.length} ta Brand** ache:`,
        sources: ['BuyerBrand', 'Buyer'],
        rows: brands.map((br) => ({ title: br.name, subtitle: br.remarks || '', badge: br.isActive ? 'Active' : 'Inactive' })),
        links: [{ label: 'Buyer Brands', href: '/merchandising/buyer-brands' }],
        context: { topic: 'buyerBrands', entityIds: matchedBuyers.map((b) => b.id) },
        timestamp,
      };
    }
    if (primaryDomain === 'purchaseOrders' || primaryDomain === 'sales' || primaryDomain === 'shipments') {
      const buyerPos = db.pos.filter((p) => buyerIds.has(p.buyerId));
      return formatPurchaseOrdersOrSalesAnswer(db, parsed, timestamp, now, buyerPos);
    }
    if (primaryDomain === 'styles' || primaryDomain === 'fabricBom' || primaryDomain === 'costing') {
      const buyerStyles = db.styles.filter((s) => buyerIds.has(s.buyerId));
      return formatStylesOrCostingAnswer(db, parsed, timestamp, buyerStyles);
    }
    return formatBuyersAnswer(db, parsed, timestamp, matchedBuyers);
  }

  // 2. Follow-Up Context Resolution ("tader gmail ghula dao", "tar order koyta?", "tader salary koto?")
  if (lastContext && parsed.isFollowUp && !parsed.wantAll) {
    const scopeIds = lastContext.entityIds?.length
      ? lastContext.entityIds
      : lastContext.entityId
        ? [lastContext.entityId]
        : undefined;

    if (lastContext.topic === 'buyers' || lastContext.topic === 'buyer') {
      if (primaryDomain === 'purchaseOrders' || primaryDomain === 'sales' || primaryDomain === 'shipments') {
        const scopedPos = scopeIds ? db.pos.filter((p) => scopeIds.includes(p.buyerId)) : db.pos;
        return formatPurchaseOrdersOrSalesAnswer(db, parsed, timestamp, now, scopedPos);
      }
      if (primaryDomain === 'styles' || primaryDomain === 'fabricBom' || primaryDomain === 'costing') {
        const scopedStyles = scopeIds ? db.styles.filter((s) => scopeIds.includes(s.buyerId)) : db.styles;
        return formatStylesOrCostingAnswer(db, parsed, timestamp, scopedStyles);
      }
      if (parsed.domains.length === 0) {
        const scoped = scopeIds ? db.buyers.filter((b) => scopeIds.includes(b.id)) : db.buyers;
        return formatBuyersAnswer(db, parsed, timestamp, scoped);
      }
    }
    if (lastContext.topic === 'employees' || lastContext.topic === 'employee') {
      if (primaryDomain === 'attendance') {
        return formatAttendanceAnswer(db, parsed, timestamp, now, scopeIds);
      }
      if (primaryDomain === 'leave') {
        return formatLeaveAnswer(db, parsed, timestamp, scopeIds);
      }
      if (parsed.domains.length === 0 || primaryDomain === 'salary' || primaryDomain === 'employees') {
        const scoped = scopeIds ? db.employees.filter((e) => scopeIds.includes(e.id)) : db.employees;
        return formatEmployeesAnswer(db, parsed, timestamp, scoped);
      }
    }
    if (parsed.domains.length === 0) {
      if (lastContext.topic === 'orders' || lastContext.topic === 'order') {
        const scoped = scopeIds ? db.pos.filter((p) => scopeIds.includes(p.id)) : db.pos;
        if (parsed.fields.has('colorSize')) {
          return formatCatalogOrSettingsAnswer(db, 'poBreakdowns', timestamp);
        }
        return formatPurchaseOrdersOrSalesAnswer(db, parsed, timestamp, now, scoped);
      }
      if (lastContext.topic === 'styles' || lastContext.topic === 'style') {
        const scoped = scopeIds ? db.styles.filter((s) => scopeIds.includes(s.id)) : db.styles;
        return formatStylesOrCostingAnswer(db, parsed, timestamp, scoped);
      }
      if (lastContext.topic === 'suppliers') {
        return formatSuppliersAnswer(db, parsed, timestamp);
      }
      if (lastContext.topic === 'attendance') {
        return formatAttendanceAnswer(db, parsed, timestamp, now, scopeIds);
      }
      if (lastContext.topic === 'leave') {
        return formatLeaveAnswer(db, parsed, timestamp, scopeIds);
      }
      if (lastContext.topic === 'manpower') {
        return formatManpowerAnswer(db, parsed, timestamp);
      }
    }
  }

  // 3. Standalone Field-Only Queries (e.g. "gmail ghula dao", "phone number list")
  if (parsed.domains.length === 0 && parsed.fields.size > 0) {
    if (parsed.fields.has('email') || parsed.fields.has('phone') || parsed.fields.has('contact') || parsed.fields.has('colorSize')) {
      return formatStandaloneFieldQuery(db, parsed, timestamp);
    }
  }

  // 4. Greeting, Small-Talk & Conversational Continuity (so conversation never hits a dead end!)
  const isWellBeingReply =
    /\b(alhamdulillah|valo achi|bhalo achi|valo|bhalo|fine|good|great|doing well|kemon acho|kemon achen|ki khobor)\b/i.test(
      rawLower
    ) && parsed.domains.length === 0;

  const isCapabilityHelp =
    /\b(ki ki korte paro|ki korte paro|kivabe bolbo|ki bolbo|bujtasi na|bujhtesi na|bujhlam na|kisui bujtasi na|how to talk|what can you do|example|commands?|guide|bujhen|bojhen|bujho|abol tabol|vul answer)\b/i.test(
      `${rawLower} ${parsed.normalized}`
    );

  const isAckOrContinue =
    /^(ok|okay|achcha|accha|thik ase|thk ase|hmm+|ji|ha+|hae|thanks?|thank you|dhonnobad|tarpor|ar ki|next|continue|bolun|bolo)\b/i.test(
      rawLower
    ) && parsed.domains.length === 0;

  if (isCapabilityHelp) {
    return {
      answer:
        `Khub sohoj! Apni amake **2 vabe** kotha bolte paren (Banglish, Bangla ba English-e):\n` +
        `1️⃣ **Data Jante (Ask)**: *"Buyer der name o gmail dao"*, *"Ajke koyta order?"*, *"Ke absent?"*, *"Accounting summary"*, *"Monthly salary sheet"*\n` +
        `2️⃣ **Kaj Kore Dite (Do Task)**: *"Notun buyer add koro"*, *"Notun PO entry koro"*, *"Pending leave approve koro"*, *"Voucher post koro"*, *"Automation scan chalaw"*\n` +
        `Nicher jekono button click kore try korun, ba nije likhun:`,
      sources: ['AiAgentGuide'],
      suggestions: [
        'Buyer der name o gmail dao',
        'Accounting summary dekhaw',
        'Pending leave approve kore dao',
        'Notun buyer add koro',
      ],
      context: lastContext || { topic: 'overview' },
      timestamp,
    };
  }

  if (isWellBeingReply) {
    const pendingLeavesCount = db.leaves.filter((l) => l.status === 'Pending').length;
    return {
      answer:
        `Alhamdulillah, ami-o khub valo achi! 😊\n` +
        `Ekhon amader ERP-te **${db.pos.length} ta PO**, **${db.buyers.length} ta Buyer**, ebong **${pendingLeavesCount} ta Pending Leave** ache. ` +
        `Apni ki ajker report dekhte chan, naki kono kaj (jemon Leave Approve, PO Entry, ba Voucher Post) kore dibo?`,
      sources: ['LiveERP'],
      suggestions: [
        'Ki ki korte paro?',
        'ERP overview dekhaw',
        'Pending leave approve kore dao',
        'Buyer der name o gmail dao',
      ],
      context: lastContext || { topic: 'overview' },
      timestamp,
    };
  }

  if (isAckOrContinue) {
    return {
      answer:
        `Ji bolun, ami shunchi! 😊 Ar kono data dekhte chan (Buyer, Order, Accounting, Attendance, Salary) naki notun kono kaj entry kore dibo?`,
      sources: ['LiveERP'],
      suggestions: [
        'Automation scan chalaw',
        'Notun PO entry koro',
        'Voucher post koro',
        'Ki ki korte paro?',
      ],
      context: lastContext || { topic: 'overview' },
      timestamp,
    };
  }

  if (parsed.isGreeting && parsed.domains.length === 0) {
    return {
      answer:
        `Assalamu Alaikum! Ami **RegardsGarmentsERP AI Agent** — kemon achen? Apni amar sathe Banglish, Bangla ba English-e kotha bolte paren. ` +
        `Data dekhar jonno prosno korun othoba direct kaj din (jemon *"Notun buyer add koro"* ba *"Voucher post koro"*).`,
      sources: [],
      suggestions: ['Alhamdulillah valo achi', 'Ki ki korte paro?', 'Buyer der name o gmail dao'],
      timestamp,
    };
  }

  // 5. Primary Domain Dispatch (Supports Combined Queries too!)
  if (primaryDomain) {
    // Combined Leave + Attendance
    const domainSet = new Set(parsed.domains.map((d) => d.domain));
    if (domainSet.has('leave') && domainSet.has('attendance')) {
      const pendingLeaves = db.leaves.filter((l) => l.status === 'Pending');
      const pCount = db.attendances.filter((r) => r.status === 'P').length;
      const lCount = db.attendances.filter((r) => r.status === 'L').length;
      const aCount = db.attendances.filter((r) => r.status === 'A').length;
      return {
        answer: `**${pendingLeaves.length} ta Pending Leave** ache. Attendance: Present **${pCount}**, Late **${lCount}**, Absent **${aCount}**.`,
        sources: ['LeaveApplication', 'AttendanceRecord'],
        rows: [
          ...pendingLeaves.slice(0, 3).map((lv) => ({
            title: `Pending Leave: ${lv.employee.empName} (${lv.empCode})`,
            subtitle: `${lv.leaveType} | ${lv.totalDays} days | ${lv.reason}`,
            badge: lv.status,
          })),
          ...db.attendances.filter((r) => r.status !== 'P').slice(0, 3).map((r) => ({
            title: `${r.status === 'A' ? 'Absent' : 'Late'}: ${r.employee.empName} (${r.empCode})`,
            subtitle: `${formatDateReadable(r.attendDate)} | In: ${r.inTime || '-'} | Late: ${r.lateMinutes}m`,
            badge: r.status,
          })),
        ],
        links: [
          { label: 'Leave Approval', href: '/payroll/leave-approval' },
          { label: 'Attendance', href: '/payroll/attendance-details' },
        ],
        context: { topic: 'attendance' },
        timestamp,
      };
    }

    // Combined Buyer + Order / Sales (e.g. "kon buyer er order sabcheye beshi?" or "buyer wise order")
    if (domainSet.has('buyers') && (domainSet.has('purchaseOrders') || domainSet.has('sales'))) {
      if (parsed.operation === 'max' || parsed.operation === 'min' || primaryDomain === 'buyers') {
        return formatBuyersAnswer(db, parsed, timestamp);
      }
      return formatPurchaseOrdersOrSalesAnswer(db, parsed, timestamp, now);
    }

    // Combined Employee + Salary + Attendance
    if (domainSet.has('employees') && domainSet.has('salary')) {
      return formatEmployeesAnswer(db, parsed, timestamp);
    }

    switch (primaryDomain) {
      case 'buyers':
        return formatBuyersAnswer(db, parsed, timestamp);
      case 'suppliers':
        return formatSuppliersAnswer(db, parsed, timestamp);
      case 'workOrders': {
        const total = db.workOrders.reduce((s, w) => s + w.totalAmount, 0);
        return {
          answer:
            db.workOrders.length === 0
              ? 'Database-e ekhono kono Work Order create kora hoyni (**0 records**).'
              : `Database-e **${db.workOrders.length} ta Work Order** ache (Total: **${formatMoney(total)}**).`,
          sources: ['WorkOrder'],
          rows: db.workOrders.slice(0, 6).map((w) => ({
            title: `${w.workOrderNo} (${w.woType})`,
            subtitle: `Supplier: ${w.supplierName} | PO: ${w.purchaseOrder.poNo} | ${formatMoney(w.totalAmount)}`,
            badge: w.approvalStatus,
          })),
          links: [{ label: 'Work Orders', href: '/merchandising/work-orders' }],
          context: { topic: 'workOrders' },
          timestamp,
        };
      }
      case 'purchaseOrders':
      case 'sales':
      case 'shipments':
        return formatPurchaseOrdersOrSalesAnswer(db, parsed, timestamp, now);
      case 'styles':
      case 'fabricBom':
      case 'costing':
      case 'setBreakdowns':
        return formatStylesOrCostingAnswer(db, parsed, timestamp);
      case 'productionLines':
      case 'finishing':
      case 'sewing':
      case 'cutting':
      case 'rejections':
      case 'production':
        return formatProductionAnswer(db, parsed, timestamp);
      case 'employees':
      case 'salary':
        return formatEmployeesAnswer(db, parsed, timestamp);
      case 'attendance':
        return formatAttendanceAnswer(db, parsed, timestamp, now);
      case 'leave':
        return formatLeaveAnswer(db, parsed, timestamp);
      case 'manpowerBudget':
      case 'manpowerRequisition':
        return formatManpowerAnswer(db, parsed, timestamp);
      case 'buyerBrands':
      case 'buyingAgents':
      case 'approvalGroups':
      case 'garmentParts':
      case 'seasons':
      case 'productTypes':
      case 'poBreakdowns':
      case 'jobCombine':
      case 'cuttingLimit':
      case 'jobSerialFormat':
        return formatCatalogOrSettingsAnswer(db, primaryDomain, timestamp);
      case 'accounting':
      case 'vouchers':
      case 'exportLc': {
        const cashOpen = db.accountHeads
          .filter((a) => a.subGroup === 'Cash & Bank')
          .reduce((s, a) => s + a.openingBalance, 0);
        const incomeBdt = db.vouchers
          .filter((v) => v.account.accountType === 'Income')
          .reduce((s, v) => s + v.amount, 0);
        const expenseBdt = db.vouchers
          .filter((v) => v.account.accountType === 'Expense')
          .reduce((s, v) => s + v.amount, 0);
        const lcTotal = db.exportLcs.reduce((s, l) => s + l.lcValue, 0);
        const lcRealized = db.exportLcs.reduce((s, l) => s + l.realizedAmount, 0);

        if (primaryDomain === 'exportLc') {
          return {
            answer: `Export L/C Summary (**${db.exportLcs.length} ta L/C**): Total **$${lcTotal.toLocaleString()}**, Realized **$${lcRealized.toLocaleString()}**, Pending Receivable **$${Math.max(0, lcTotal - lcRealized).toLocaleString()}**.`,
            sources: ['ExportLcInvoice'],
            rows: db.exportLcs.map((l) => ({
              title: `${l.lcNo} — ${l.buyerName}`,
              subtitle: `Invoice: ${l.invoiceNo} | PO: ${l.poNo} | Realized $${l.realizedAmount.toLocaleString()} / $${l.lcValue.toLocaleString()}`,
              badge: l.status,
            })),
            links: [{ label: 'Export L/C & Receivables', href: '/accounting/receivables-payables' }],
            context: { topic: 'accounting' },
            timestamp,
          };
        }

        return {
          answer: `Accounting Summary: Cash & Bank **৳${(cashOpen + incomeBdt - expenseBdt).toLocaleString()}**, Income **৳${incomeBdt.toLocaleString()}**, Expenses **৳${expenseBdt.toLocaleString()}**, Posted Vouchers **${db.vouchers.length} ta**, Account Heads **${db.accountHeads.length} ta**.`,
          sources: ['AccountHead', 'AccountingVoucher', 'ExportLcInvoice'],
          metrics: [
            { label: 'Cash & Bank', value: `৳${(cashOpen + incomeBdt - expenseBdt).toLocaleString()}`, tone: 'blue' },
            { label: 'Income', value: `৳${incomeBdt.toLocaleString()}`, tone: 'emerald' },
            { label: 'Expenses', value: `৳${expenseBdt.toLocaleString()}`, tone: 'rose' },
            { label: 'Vouchers', value: String(db.vouchers.length), tone: 'slate' },
          ],
          rows: db.vouchers.slice(0, 5).map((v) => ({
            title: `${v.voucherNo} (${v.voucherType}) — ${v.account.name}`,
            subtitle: `${v.partyName || '-'} | ${v.narration}`,
            badge: `৳${v.amount.toLocaleString()}`,
          })),
          links: [
            { label: 'Accounting Center', href: '/accounting/overview' },
            { label: 'Vouchers', href: '/accounting/vouchers' },
          ],
          context: { topic: 'accounting' },
          timestamp,
        };
      }
      case 'salarySheet': {
        const latestMonth = db.payrollRuns[0]?.monthKey;
        const latestRuns = latestMonth ? db.payrollRuns.filter((r) => r.monthKey === latestMonth) : [];
        const totalNet = latestRuns.reduce((s, r) => s + r.netPayable, 0);
        return {
          answer:
            latestRuns.length === 0
              ? 'Database-e ekhono kono Monthly Salary Sheet generate kora hoyni.'
              : `Salary Sheet (**${latestMonth}**): **${latestRuns.length} jon Employee**, Total Net Payable **৳${totalNet.toLocaleString()}**.`,
          sources: ['PayrollRun'],
          rows: latestRuns.map((r) => ({
            title: `${r.empName} (${r.empCode})`,
            subtitle: `Gross: ৳${r.grossSalary.toLocaleString()} | OT: ৳${r.otAmount.toLocaleString()} | Bonus: ৳${r.attendanceBonus.toLocaleString()} | Net: ৳${r.netPayable.toLocaleString()}`,
            badge: r.status,
          })),
          links: [{ label: 'Salary Sheet & Payslips', href: '/payroll/salary-sheet' }],
          context: { topic: 'employees' },
          timestamp,
        };
      }
      case 'overview':
        return formatOverviewAnswer(db, timestamp);
    }
  }

  // 6. Optional LLM Fallback (if GEMINI_API_KEY or OPENAI_API_KEY is configured)
  const llmAnswer = await optionalLlmFallback(query, db, history, timestamp);
  if (llmAnswer) return llmAnswer;

  // 7. Helpful Page-Aware Guided Fallback
  const pathLower = (currentPath || '').toLowerCase();
  if (pathLower.includes('/buyers')) {
    return {
      answer:
        `Apni ekhon **Buyer Setup** page-e achen — bolun Buyer-der list/email dekhte chan naki notun Buyer add korbo? ` +
        `(Sample try korte bolun: *"Dummy buyer add koro"* ba *"Buyer der name o gmail dao"*)`,
      sources: [],
      suggestions: ['Dummy buyer add koro', 'Buyer der name o gmail dao', 'Koto ta buyer ase?'],
      links: [{ label: 'Buyer Master', href: '/merchandising/buyers' }],
      outOfScope: true,
      context: lastContext || { topic: 'buyers' },
      timestamp,
    };
  }
  if (pathLower.includes('/purchase-orders')) {
    return {
      answer:
        `Apni ekhon **Purchase Order** page-e achen — order report dekhte ba notun PO add korte bolun (jemon *"Dummy order add koro"* ba *"Total PO value koto?"*).`,
      sources: [],
      suggestions: ['Dummy order add koro', 'Ajke koyta order asche?', 'Highest value PO konta?'],
      links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
      outOfScope: true,
      context: lastContext || { topic: 'orders' },
      timestamp,
    };
  }
  if (pathLower.includes('/accounting')) {
    return {
      answer:
        `Apni ekhon **Accounting & Finance** section-e achen — bolun *"Accounting summary dekhaw"* ba *"25000 taka DESCO utility bill"*.`,
      sources: [],
      suggestions: ['Accounting summary dekhaw', 'Dummy voucher add koro', 'Export L/C status dekhaw'],
      links: [{ label: 'Accounting Overview', href: '/accounting/overview' }],
      outOfScope: true,
      context: lastContext || { topic: 'accounting' },
      timestamp,
    };
  }
  if (pathLower.includes('/payroll') || pathLower.includes('/hr')) {
    return {
      answer:
        `Apni ekhon **HR & Payroll** section-e achen — bolun *"Pending leave approve koro"*, *"Salary sheet dekhaw"*, ba *"Ke absent?"*.`,
      sources: [],
      suggestions: ['Pending leave approve kore dao', 'Salary sheet dekhaw', 'Ke absent?'],
      outOfScope: true,
      context: lastContext || { topic: 'employees' },
      timestamp,
    };
  }

  return {
    answer:
      `Dukkhito, ami thik bujhte parini ba eti **RegardsGarmentsERP** database-er baire. ` +
      `Apni **Buyer (name/gmail/contact), Supplier/Work Order, Purchase Order/Sale/Shipment, Style/BOM/Costing, Production/Line/Finishing, Employee/Salary, Attendance, Leave, Manpower** ba **Master Settings** niye proshno korun.`,
    sources: [],
    suggestions: ['ERP overview dekhaw', 'Buyer der name o gmail dao', 'Dummy buyer add koro'],
    outOfScope: true,
    context: lastContext || undefined,
    timestamp,
  };
}
