import { prisma } from '@/lib/prisma';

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
  | 'orders'
  | 'order'
  | 'styles'
  | 'style'
  | 'workOrders'
  | 'production'
  | 'finishing'
  | 'sewing'
  | 'lines'
  | 'rejections'
  | 'employees'
  | 'employee'
  | 'attendance'
  | 'leave'
  | 'manpower'
  | 'settings'
  | 'overview';

export interface ErpChatContext {
  topic: ErpTopic;
  entityId?: string;
  entityLabel?: string;
}

export interface ErpChatResponse {
  answer: string;
  sources: string[];
  metrics?: ErpChatMetric[];
  rows?: ErpChatRow[];
  links?: ErpChatLink[];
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

function normalizeBanglish(text: string): string {
  let s = text.toLowerCase().replace(/[^a-z0-9@\s.-]/g, ' ').replace(/\s+/g, ' ').trim();
  const replacements: Array<[RegExp, string]> = [
    [/\b(buyar|byer|bayer|bayers|byers)\b/g, 'buyer'],
    [/\b(ordar|oders|ordars)\b/g, 'order'],
    [/\b(salari|selary|selari)\b/g, 'salary'],
    [/\b(attendence|atendens|atendance)\b/g, 'attendance'],
    [/\b(emil|e-mail|gamil)\b/g, 'email'],
    [/\b(phn|fon|mbl|nmbr)\b/g, 'phone'],
    [/\b(styel|styl)\b/g, 'style'],
    [/\b(employe|employes|emploee)\b/g, 'employee'],
    [/\b(chhuti)\b/g, 'chuti'],
    [/\b(ghula|gula|gulo|gulor|gular)\b/g, ''],
  ];
  for (const [pattern, replacement] of replacements) {
    s = s.replace(pattern, replacement);
  }
  return s.replace(/\s+/g, ' ').trim();
}

function matchesAny(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => {
    if (kw.includes(' ') || kw.includes('-')) return text.includes(kw);
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text);
  });
}

function isSameDay(dateVal: Date | string, localKey: string, utcKey: string): boolean {
  return toDateKey(dateVal) === localKey || toUtcDateKey(dateVal) === utcKey;
}

export async function answerFromErpDatabase(
  rawQuery: string,
  lastContext?: ErpChatContext | null
): Promise<ErpChatResponse> {
  const query = rawQuery.trim();
  const q = normalizeBanglish(query);
  const now = new Date();
  const todayLocalKey = toDateKey(now);
  const todayUtcKey = toUtcDateKey(now);
  const timestamp = now.toISOString();

  if (!query) {
    return {
      answer: 'Proshno likhun — ami ERP database theke exact answer dibo.',
      sources: [],
      timestamp,
    };
  }

  // Load core master/transaction records once per query
  const [allBuyers, allStyles, allPos, allEmployees, allReqs, allWorkOrders] = await Promise.all([
    prisma.buyer.findMany({
      include: { _count: { select: { styles: true, purchaseOrders: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.style.findMany({
      include: { buyer: true, fabricBoms: true, setBreakdowns: true, _count: { select: { purchaseOrders: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.purchaseOrder.findMany({
      include: { buyer: true, style: true, colorBreakdowns: true, workOrders: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.employeePayroll.findMany({
      include: { attendances: { orderBy: { attendDate: 'desc' } }, leaveRequests: { orderBy: { createdAt: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.manpowerRequisition.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.workOrder.findMany({
      include: { purchaseOrder: { include: { buyer: true } }, items: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  // Field-level intent flags (work both standalone and with context)
  const wantEmail = matchesAny(q, ['email', 'emails', 'mail', 'mails']);
  const wantPhone = matchesAny(q, ['phone', 'phones', 'mobile', 'number', 'numbers', 'tel', 'whatsapp']);
  const wantContact = matchesAny(q, ['contact', 'contact person', 'representative', 'person']);
  const wantCountry = matchesAny(q, ['country', 'countries', 'desh', 'nation']);
  const wantIncoterms = matchesAny(q, ['incoterm', 'incoterms', 'term', 'terms']);
  const wantBank = matchesAny(q, ['bank', 'account', 'bkash', 'pay mode', 'paymode', 'payment']);
  const wantCard = matchesAny(q, ['card', 'proximity', 'nid', 'blood', 'gender', 'joining', 'join']);
  const wantColorSize = matchesAny(q, ['color', 'colors', 'size', 'sizes', 'breakdown', 'sku']);
  const wantBom = matchesAny(q, ['bom', 'fabric', 'kapor', 'gsm', 'yarn', 'suta', 'consumption', 'wastage', 'composition', 'dyeing']);
  const wantName = matchesAny(q, ['name', 'names', 'nam', 'list', 'talika', 'ke ke', 'kon kon']);
  const isFollowUpPronoun = matchesAny(q, [
    'tader', 'taderke', 'tar', 'oder', 'oderke', 'oigular', 'oigulo', 'egular', 'egulo',
    'segular', 'segulo', 'their', 'them', 'his', 'her', 'its', 'those', 'these',
    'details', 'detail', 'more', 'aro', 'ar ki',
  ]);

  // Helper formatters for Buyer / Employee / PO specific field responses
  const formatBuyerFieldsResponse = (
    buyersList: typeof allBuyers,
    ctx: ErpChatContext
  ): ErpChatResponse => {
    if (buyersList.length === 0) {
      return { answer: 'Database-e kono Buyer record nei.', sources: ['Buyer'], context: ctx, timestamp };
    }
    if (wantEmail && !wantPhone && !wantContact && !wantCountry) {
      return {
        answer: `Buyer-der email address (${buyersList.length} ta):`,
        sources: ['Buyer'],
        rows: buyersList.map((b) => ({
          title: b.name,
          subtitle: b.email || 'Email not set in DB',
          badge: b.code,
        })),
        links: [{ label: 'Buyer Setup', href: '/merchandising/buyers' }],
        context: ctx,
        timestamp,
      };
    }
    if (wantPhone || wantContact) {
      return {
        answer: `Buyer-der contact details (${buyersList.length} ta):`,
        sources: ['Buyer'],
        rows: buyersList.map((b) => ({
          title: `${b.name} (${b.code})`,
          subtitle: `Contact: ${b.contactPerson || '-'} | Phone: ${b.phone || 'Not set'} | Email: ${b.email || '-'}`,
          badge: b.country || 'N/A',
        })),
        links: [{ label: 'Buyer Setup', href: '/merchandising/buyers' }],
        context: ctx,
        timestamp,
      };
    }
    if (wantCountry || wantIncoterms) {
      return {
        answer: `Buyer-der country o terms (${buyersList.length} ta):`,
        sources: ['Buyer'],
        rows: buyersList.map((b) => ({
          title: `${b.name} (${b.code})`,
          subtitle: `Country: ${b.country || 'Not set'} | Incoterms: ${b.incoterms || 'FOB'}`,
          badge: b.isActive ? 'Active' : 'Inactive',
        })),
        links: [{ label: 'Buyer Setup', href: '/merchandising/buyers' }],
        context: ctx,
        timestamp,
      };
    }
    return {
      answer: `Database-e **${buyersList.length} ta Buyer** ache: ${buyersList.map((b) => b.name).join(', ')}.`,
      sources: ['Buyer'],
      rows: buyersList.map((b) => ({
        title: `${b.name} (${b.code})`,
        subtitle: `${b.country || 'N/A'} | Email: ${b.email || '-'} | Styles: ${b._count.styles} | POs: ${b._count.purchaseOrders}`,
        badge: b.isActive ? 'Active' : 'Inactive',
      })),
      links: [{ label: 'Buyer Setup', href: '/merchandising/buyers' }],
      context: ctx,
      timestamp,
    };
  };

  const formatEmployeeFieldsResponse = (
    empList: typeof allEmployees,
    ctx: ErpChatContext
  ): ErpChatResponse => {
    if (empList.length === 0) {
      return { answer: 'Database-e kono Employee record nei.', sources: ['EmployeePayroll'], context: ctx, timestamp };
    }
    if (wantEmail) {
      return {
        answer: `Employee-der email status (${empList.length} jon):`,
        sources: ['EmployeePayroll'],
        rows: empList.map((e) => ({
          title: `${e.empName} (${e.empCode})`,
          subtitle: e.email || 'Email database-e set kora nei',
          badge: e.department,
        })),
        links: [{ label: 'Employee Directory', href: '/payroll/employees' }],
        context: ctx,
        timestamp,
      };
    }
    if (wantPhone || wantContact) {
      return {
        answer: `Employee-der phone number (${empList.length} jon):`,
        sources: ['EmployeePayroll'],
        rows: empList.map((e) => ({
          title: `${e.empName} (${e.empCode})`,
          subtitle: `${e.designation} | Phone: ${e.phone || 'Not set'}`,
          badge: e.department,
        })),
        links: [{ label: 'Employee Directory', href: '/payroll/employees' }],
        context: ctx,
        timestamp,
      };
    }
    if (wantBank || wantCard) {
      return {
        answer: `Employee payment & ID info (${empList.length} jon):`,
        sources: ['EmployeePayroll'],
        rows: empList.map((e) => ({
          title: `${e.empName} (${e.empCode})`,
          subtitle: `Pay: ${e.payMode} | Card: ${e.proximityCard || '-'} | Joined: ${formatDateReadable(e.dateOfJoining)}`,
          badge: `৳${e.grossSalary.toLocaleString()}`,
        })),
        links: [{ label: 'Employee Directory', href: '/payroll/employees' }],
        context: ctx,
        timestamp,
      };
    }
    const activeEmps = empList.filter((e) => e.status === 'Active');
    const totalGross = activeEmps.reduce((s, e) => s + e.grossSalary, 0);
    return {
      answer: `Total Employee: **${empList.length} jon** (**${activeEmps.length} Active**). Monthly Gross: **৳${totalGross.toLocaleString()}**.`,
      sources: ['EmployeePayroll'],
      rows: empList.slice(0, 6).map((e) => ({
        title: `${e.empName} (${e.empCode}) — ${e.designation}`,
        subtitle: `${e.department} | Gross: ৳${e.grossSalary.toLocaleString()} | Phone: ${e.phone || '-'}`,
        badge: e.status,
      })),
      links: [{ label: 'Employee Directory', href: '/payroll/employees' }],
      context: ctx,
      timestamp,
    };
  };

  // 1. Direct Record Lookups (PO, Job No, Style No, Requisition No, Employee Code/Name, Buyer)
  const matchedPo = allPos.find(
    (p) =>
      q.includes(p.poNo.toLowerCase()) ||
      (p.jobNo && q.includes(p.jobNo.toLowerCase()))
  );
  if (matchedPo) {
    const totalValue = matchedPo.orderQty * matchedPo.unitPrice;
    const colors = Array.from(new Set(matchedPo.colorBreakdowns.map((b) => b.colorName)));
    return {
      answer: `**${matchedPo.poNo}** (Job: ${matchedPo.jobNo || 'N/A'}): Buyer **${matchedPo.buyer.name}**, Style **${matchedPo.style.styleNo}**, Qty **${matchedPo.orderQty.toLocaleString()} Pcs** @ **$${matchedPo.unitPrice.toFixed(2)}** = **${formatMoney(totalValue)}**. Shipment: **${formatDateReadable(matchedPo.shipmentDate)}** (${matchedPo.status}).`,
      sources: ['PurchaseOrder'],
      rows: wantColorSize
        ? matchedPo.colorBreakdowns.map((cb) => ({
            title: `${cb.colorName} — Size ${cb.sizeLabel}`,
            subtitle: `Quantity: ${cb.quantity.toLocaleString()} Pcs`,
            badge: cb.colorCode || undefined,
          }))
        : [
            {
              title: `Order Date: ${formatDateReadable(matchedPo.orderDate)} | Colors: ${colors.join(', ') || 'None'}`,
              subtitle: `Excess Cut: ${matchedPo.excessCutPct}% | Breakdowns: ${matchedPo.colorBreakdowns.length} | Work Orders: ${matchedPo.workOrders.length}`,
              badge: matchedPo.status,
            },
          ],
      links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
      context: { topic: 'order', entityId: matchedPo.id, entityLabel: matchedPo.poNo },
      timestamp,
    };
  }

  const matchedEmp = allEmployees.find((e) => {
    if (q.includes(e.empCode.toLowerCase())) return true;
    if (q.includes(e.empName.toLowerCase())) return true;
    const tokens = normalizeBanglish(e.empName)
      .split(' ')
      .filter((t) => t.length >= 4 && !['islam', 'akter'].includes(t));
    return tokens.some((t) => matchesAny(q, [t]));
  });
  if (matchedEmp) {
    const ctx: ErpChatContext = { topic: 'employee', entityId: matchedEmp.id, entityLabel: matchedEmp.empCode };
    if (wantEmail) {
      return {
        answer: `**${matchedEmp.empName}** (${matchedEmp.empCode}) er email: ${matchedEmp.email || 'Database-e set kora nei'}. Phone: ${matchedEmp.phone || '-'}.`,
        sources: ['EmployeePayroll'],
        context: ctx,
        timestamp,
      };
    }
    if (wantPhone || wantContact) {
      return {
        answer: `**${matchedEmp.empName}** (${matchedEmp.empCode}) er phone: **${matchedEmp.phone || 'Not set'}**.`,
        sources: ['EmployeePayroll'],
        context: ctx,
        timestamp,
      };
    }
    const latestAtt = matchedEmp.attendances[0];
    const attText = latestAtt
      ? ` Latest Attendance (${formatDateReadable(latestAtt.attendDate)}): **${latestAtt.status}** (${latestAtt.inTime || '-'} – ${latestAtt.outTime || '-'}).`
      : '';
    return {
      answer: `**${matchedEmp.empName}** (${matchedEmp.empCode}) — ${matchedEmp.designation}, ${matchedEmp.department} (${matchedEmp.section}). Gross Salary: **৳${matchedEmp.grossSalary.toLocaleString()}** (${matchedEmp.payMode}). Phone: ${matchedEmp.phone || '-'}. Status: **${matchedEmp.status}**.${attText}`,
      sources: ['EmployeePayroll'],
      links: [{ label: 'Employee Directory', href: '/payroll/employees' }],
      context: ctx,
      timestamp,
    };
  }

  const matchedStyle = allStyles.find((s) => q.includes(s.styleNo.toLowerCase()));
  if (matchedStyle) {
    return {
      answer: `Style **${matchedStyle.styleNo}** (${matchedStyle.productType}, ${matchedStyle.season}) — Buyer: **${matchedStyle.buyer.name}**. SMV: **${matchedStyle.smv} min**, FOB: **$${matchedStyle.fobPrice.toFixed(2)}/pc** ($${(matchedStyle.fobPrice * 12).toFixed(2)}/dzn), Target CM: **$${matchedStyle.targetCm.toFixed(2)}/pc**.`,
      sources: ['Style', 'StyleFabricBom'],
      rows: matchedStyle.fabricBoms.map((b) => ({
        title: `${b.gmtPartName}: ${b.fabricStructure} (${b.gsm} GSM)`,
        subtitle: `${b.yarnCount} | ${b.composition} | ${b.consumptionPerDzn} Kg/Dzn`,
        badge: b.dyeingType || 'Fabric',
      })),
      links: [{ label: 'Style Master', href: '/merchandising/styles' }],
      context: { topic: 'style', entityId: matchedStyle.id, entityLabel: matchedStyle.styleNo },
      timestamp,
    };
  }

  const matchedReq = allReqs.find((r) => q.includes(r.requisitionNo.toLowerCase()));
  if (matchedReq) {
    return {
      answer: `**${matchedReq.requisitionNo}** — ${matchedReq.department} (${matchedReq.section}): Existing **${matchedReq.existingCount}**, Budget **${matchedReq.budgetCount}**, Required **${matchedReq.requiredCount}**. Status: **${matchedReq.status}**.`,
      sources: ['ManpowerRequisition'],
      links: [{ label: 'Manpower Requisitions', href: '/payroll/manpower-requisition' }],
      context: { topic: 'manpower', entityId: matchedReq.id },
      timestamp,
    };
  }

  const matchedBuyer = allBuyers.find(
    (b) => matchesAny(q, [b.code.toLowerCase()]) || q.includes(b.name.toLowerCase())
  );
  if (matchedBuyer && !matchesAny(q, ['all buyer', 'koyta buyer', 'total buyer', 'list buyer', 'sob buyer'])) {
    const ctx: ErpChatContext = { topic: 'buyer', entityId: matchedBuyer.id, entityLabel: matchedBuyer.name };
    if (wantEmail || wantPhone || wantContact || wantCountry || wantIncoterms) {
      return formatBuyerFieldsResponse([matchedBuyer], ctx);
    }
    const buyerPos = allPos.filter((p) => p.buyerId === matchedBuyer.id);
    const buyerQty = buyerPos.reduce((s, p) => s + p.orderQty, 0);
    const buyerFob = buyerPos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);
    return {
      answer: `**${matchedBuyer.name}** (${matchedBuyer.code}, ${matchedBuyer.country || 'N/A'}): **${buyerPos.length} PO** (${buyerQty.toLocaleString()} Pcs, **${formatMoney(buyerFob)}**), **${matchedBuyer._count.styles} Style**. Contact: ${matchedBuyer.contactPerson || '-'} (${matchedBuyer.email || '-'}).`,
      sources: ['Buyer', 'PurchaseOrder'],
      rows: buyerPos.slice(0, 4).map((p) => ({
        title: `${p.poNo} — ${p.style.styleNo}`,
        subtitle: `${p.orderQty.toLocaleString()} Pcs | ${formatMoney(p.orderQty * p.unitPrice)} | Ship: ${formatDateReadable(p.shipmentDate)}`,
        badge: p.status,
      })),
      links: [{ label: 'Buyer Master', href: '/merchandising/buyers' }],
      context: ctx,
      timestamp,
    };
  }

  // 2. Intent Extraction (Banglish + English)
  const isGreeting = matchesAny(q, ['hi', 'hello', 'hey', 'salam', 'assalamu alaikum', 'hlw', 'kemon acho', 'good morning', 'good afternoon', 'good evening']);
  const isToday = matchesAny(q, ['today', 'ajke', 'aajke', 'ajker', 'aajker', 'ajk', 'notun']);

  const isSales = matchesAny(q, [
    'sale', 'sales', 'sell', 'bikri', 'bikroy', 'taka', 'takar', 'tk', 'dollar', 'usd',
    'revenue', 'turnover', 'earning', 'income', 'fob value', 'total value', 'koto dollar', 'koto taka',
  ]);
  const isShipment = matchesAny(q, ['shipment', 'ship', 'delivery', 'dispatch']);
  const isOrders = matchesAny(q, ['order', 'orders', 'po', 'purchase order', 'job', 'batch', 'combine', 'qty', 'volume', 'pieces', 'pcs']);
  const isBuyers = matchesAny(q, ['buyer', 'buyers', 'brand', 'brands', 'customer', 'client']);
  const isCosting = matchesAny(q, ['costing', 'pre-costing', 'profit', 'margin', 'lav', 'khoroch', 'cm']);
  const isStyles = matchesAny(q, ['style', 'styles', 'smv']) || wantBom;
  const isWorkOrders = matchesAny(q, ['work order', 'work orders', 'wo', 'procurement', 'supplier']);

  const isCutting = matchesAny(q, ['cutting', 'cut', 'katakati']);
  const isSewing = matchesAny(q, ['sewing', 'selai', 'efficiency', 'effi']);
  const isFinishing = matchesAny(q, ['finishing', 'packing', 'packed', 'pack', 'iron', 'poly']);
  const isRejection = matchesAny(q, ['reject', 'rejection', 'rejects', 'defect', 'defects', 'bhanga', 'nosto']);
  const isLines = matchesAny(q, ['production line', 'production lines', 'lines', 'line']);
  const isProduction = isCutting || isSewing || isFinishing || isRejection || isLines || matchesAny(q, ['production', 'prod', 'floor', 'hourly', 'target', 'output', 'wip', 'pipeline']);

  const isAbsent = matchesAny(q, ['absent', 'onuposthit']);
  const isLate = matchesAny(q, ['late', 'deri']);
  const isPresent = matchesAny(q, ['present', 'uposthit']);
  const isOvertime = matchesAny(q, ['overtime', 'ot']);
  const isAttendance = isAbsent || isLate || isPresent || isOvertime || matchesAny(q, ['attendance', 'hazira', 'timecard', 'shift']);

  const isPendingLeave = matchesAny(q, ['pending leave', 'pending chuti']) || (matchesAny(q, ['pending']) && matchesAny(q, ['leave', 'chuti']));
  const isLeave = isPendingLeave || matchesAny(q, ['leave', 'chuti', 'sick', 'casual', 'earned']);

  const isSalary = matchesAny(q, ['salary', 'beton', 'payroll', 'gross', 'pay']);
  const isEmployees = isSalary || wantBank || wantCard || matchesAny(q, ['employee', 'employees', 'staff', 'worker', 'workers', 'operator', 'lok', 'manush', 'kormi', 'roster']);
  const isManpower = matchesAny(q, ['manpower', 'budget', 'requisition', 'mpreq', 'shortfall', 'vacancy', 'hiring', 'recruitment']);
  const isSettings = matchesAny(q, ['approval group', 'garment part', 'garment parts', 'panel', 'panels', 'rib', 'cutting limit', 'serial format', 'season', 'seasons', 'product type', 'rbac', 'role', 'roles']);
  const isOverview = matchesAny(q, ['summary', 'overview', 'dashboard', 'full report', 'all report', 'sob hisab', 'shob hisab', 'sob data', 'shob data', 'sob kisu', 'ki ki ase', 'help']);

  const hasExplicitTopic =
    isSales ||
    isShipment ||
    isOrders ||
    isBuyers ||
    isCosting ||
    isStyles ||
    isWorkOrders ||
    isProduction ||
    isAttendance ||
    isLeave ||
    isEmployees ||
    isManpower ||
    isSettings ||
    isOverview;

  const hasFieldIntent =
    wantEmail || wantPhone || wantContact || wantCountry || wantIncoterms || wantBank || wantCard || wantColorSize || wantBom || wantName;

  // 3. Follow-up Context Resolution (e.g. "tader email ghula din", "tader phone?", "tar order koyta?")
  if (!hasExplicitTopic && lastContext && (isFollowUpPronoun || hasFieldIntent)) {
    if (lastContext.topic === 'buyers') {
      return formatBuyerFieldsResponse(allBuyers, lastContext);
    }
    if (lastContext.topic === 'buyer' && lastContext.entityId) {
      const b = allBuyers.find((x) => x.id === lastContext.entityId);
      if (b) return formatBuyerFieldsResponse([b], lastContext);
    }
    if (lastContext.topic === 'employees') {
      return formatEmployeeFieldsResponse(allEmployees, lastContext);
    }
    if (lastContext.topic === 'employee' && lastContext.entityId) {
      const emp = allEmployees.find((x) => x.id === lastContext.entityId);
      if (emp) return formatEmployeeFieldsResponse([emp], lastContext);
    }
    if (lastContext.topic === 'order' && lastContext.entityId) {
      const po = allPos.find((p) => p.id === lastContext.entityId);
      if (po) {
        if (wantColorSize) {
          return {
            answer: `**${po.poNo}** er Color & Size breakdown (${po.colorBreakdowns.length} slots):`,
            sources: ['PoBreakdown'],
            rows: po.colorBreakdowns.slice(0, 8).map((cb) => ({
              title: `${cb.colorName} — Size ${cb.sizeLabel}`,
              subtitle: `${cb.quantity.toLocaleString()} Pcs`,
            })),
            context: lastContext,
            timestamp,
          };
        }
        return {
          answer: `**${po.poNo}** — Buyer: ${po.buyer.name}, Style: ${po.style.styleNo}, Qty: ${po.orderQty.toLocaleString()} Pcs, Ship: ${formatDateReadable(po.shipmentDate)} (${po.status}).`,
          sources: ['PurchaseOrder'],
          context: lastContext,
          timestamp,
        };
      }
    }
    if (lastContext.topic === 'orders') {
      if (wantColorSize) {
        const breakdowns = await prisma.poBreakdown.findMany({ include: { po: true }, take: 8 });
        return {
          answer: `PO Color/Size breakdowns:`,
          sources: ['PoBreakdown'],
          rows: breakdowns.map((cb) => ({
            title: `${cb.po.poNo}: ${cb.colorName} (${cb.sizeLabel})`,
            subtitle: `${cb.quantity.toLocaleString()} Pcs`,
          })),
          context: lastContext,
          timestamp,
        };
      }
      return {
        answer: `Active POs (${allPos.length} ta):`,
        sources: ['PurchaseOrder'],
        rows: allPos.slice(0, 5).map((p) => ({
          title: `${p.poNo} — ${p.buyer.name}`,
          subtitle: `${p.orderQty.toLocaleString()} Pcs @ $${p.unitPrice.toFixed(2)} | Ship: ${formatDateReadable(p.shipmentDate)}`,
          badge: p.status,
        })),
        context: lastContext,
        timestamp,
      };
    }
    if (lastContext.topic === 'style' && lastContext.entityId) {
      const st = allStyles.find((s) => s.id === lastContext.entityId);
      if (st) {
        return {
          answer: `**${st.styleNo}** Fabric BOM (${st.fabricBoms.length} items):`,
          sources: ['StyleFabricBom'],
          rows: st.fabricBoms.map((b) => ({
            title: `${b.gmtPartName}: ${b.fabricStructure} (${b.gsm} GSM)`,
            subtitle: `${b.yarnCount} | ${b.composition} | ${b.consumptionPerDzn} Kg/Dzn`,
          })),
          context: lastContext,
          timestamp,
        };
      }
    }
    if (lastContext.topic === 'styles') {
      return {
        answer: `Styles list (${allStyles.length} ta):`,
        sources: ['Style'],
        rows: allStyles.slice(0, 5).map((s) => ({
          title: `${s.styleNo} — ${s.buyer.name}`,
          subtitle: `${s.productType} | SMV ${s.smv}m | FOB $${s.fobPrice.toFixed(2)}`,
        })),
        context: lastContext,
        timestamp,
      };
    }
  }

  // 4. Standalone Field Queries (when user didn't name a table AND has no matching context)
  if (!hasExplicitTopic && (wantEmail || wantPhone || wantContact)) {
    const buyerRows = allBuyers.map((b) => ({
      title: `Buyer: ${b.name}`,
      subtitle: `Email: ${b.email || '-'} | Contact: ${b.contactPerson || '-'} | Phone: ${b.phone || '-'}`,
      badge: b.code,
    }));
    const empWithContact = allEmployees
      .filter((e) => (wantEmail ? Boolean(e.email) : Boolean(e.phone)))
      .map((e) => ({
        title: `Employee: ${e.empName} (${e.empCode})`,
        subtitle: wantEmail ? `Email: ${e.email}` : `Phone: ${e.phone}`,
        badge: e.department,
      }));
    const combinedRows = wantEmail
      ? [...buyerRows, ...empWithContact]
      : [...buyerRows.slice(0, 4), ...empWithContact.slice(0, 4)];
    return {
      answer: wantEmail
        ? `Database-e **${allBuyers.length} ta Buyer**-er email address pawa geche:`
        : `Database-er contact/phone list:`,
      sources: ['Buyer', 'EmployeePayroll'],
      rows: combinedRows,
      context: { topic: 'buyers' },
      timestamp,
    };
  }

  if (!hasExplicitTopic && wantColorSize) {
    const breakdowns = await prisma.poBreakdown.findMany({ include: { po: true }, take: 8 });
    return {
      answer: `PO Color & Size Breakdown (${breakdowns.length} entries shown):`,
      sources: ['PoBreakdown'],
      rows: breakdowns.map((cb) => ({
        title: `${cb.po.poNo} — ${cb.colorName} (${cb.sizeLabel})`,
        subtitle: `Qty: ${cb.quantity.toLocaleString()} Pcs`,
      })),
      context: { topic: 'orders' },
      timestamp,
    };
  }

  // Pure greeting
  if (isGreeting && !hasExplicitTopic) {
    return {
      answer: `Assalamu Alaikum! RegardsGarmentsERP database niye jekono proshno korun (jemon order, sale, buyer, style, production, attendance, leave, salary).`,
      sources: [],
      timestamp,
    };
  }

  // 5. Sales / Revenue / FOB Value
  if (isSales) {
    const todayOrderDatePos = allPos.filter((p) => isSameDay(p.orderDate, todayLocalKey, todayUtcKey));
    const todayCreatedPos = allPos.filter((p) => isSameDay(p.createdAt, todayLocalKey, todayUtcKey));
    const totalAllFob = allPos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);
    const totalAllQty = allPos.reduce((s, p) => s + p.orderQty, 0);

    if (isToday) {
      const todayOrderDateFob = todayOrderDatePos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);
      const todayCreatedFob = todayCreatedPos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);

      if (todayOrderDatePos.length > 0) {
        return {
          answer: `Ajke (${todayLocalKey}) **${todayOrderDatePos.length} ta** order-e mot **${formatMoney(todayOrderDateFob)}** sale hoyeche (${todayOrderDatePos.reduce((s, p) => s + p.orderQty, 0).toLocaleString()} Pcs).`,
          sources: ['PurchaseOrder'],
          rows: todayOrderDatePos.slice(0, 5).map((p) => ({
            title: `${p.poNo} — ${p.buyer.name}`,
            subtitle: `${p.orderQty.toLocaleString()} Pcs @ $${p.unitPrice.toFixed(2)} = ${formatMoney(p.orderQty * p.unitPrice)}`,
            badge: p.status,
          })),
          links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
          context: { topic: 'orders' },
          timestamp,
        };
      }

      if (todayCreatedPos.length > 0) {
        return {
          answer: `Ajke (${todayLocalKey}) Order Date onujayi kono notun sale/PO nei (**$0.00**). Tobe ajke ERP system-e **${todayCreatedPos.length} ta PO** entry hoyeche jar mot FOB sale value **${formatMoney(todayCreatedFob)}** (${todayCreatedPos.reduce((s, p) => s + p.orderQty, 0).toLocaleString()} Pcs).`,
          sources: ['PurchaseOrder'],
          rows: todayCreatedPos.slice(0, 5).map((p) => ({
            title: `${p.poNo} — ${p.buyer.name}`,
            subtitle: `Order Date: ${formatDateReadable(p.orderDate)} | ${p.orderQty.toLocaleString()} Pcs | ${formatMoney(p.orderQty * p.unitPrice)}`,
            badge: p.status,
          })),
          links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
          context: { topic: 'orders' },
          timestamp,
        };
      }

      return {
        answer: `Ajke (${todayLocalKey}) kono sale/order entry hoyni (**$0.00**). Database-e sob miliye **${allPos.length} ta** PO ache jar total FOB value **${formatMoney(totalAllFob)}**.`,
        sources: ['PurchaseOrder'],
        context: { topic: 'orders' },
        timestamp,
      };
    }

    return {
      answer: `Database-e mot **${allPos.length} ta** PO-te total FOB sale value **${formatMoney(totalAllFob)}** (${totalAllQty.toLocaleString()} Pcs).`,
      sources: ['PurchaseOrder'],
      rows: allPos.slice(0, 5).map((p) => ({
        title: `${p.poNo} — ${p.buyer.name}`,
        subtitle: `${p.orderQty.toLocaleString()} Pcs @ $${p.unitPrice.toFixed(2)} = ${formatMoney(p.orderQty * p.unitPrice)}`,
        badge: p.status,
      })),
      links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
      context: { topic: 'orders' },
      timestamp,
    };
  }

  // 6. Shipment Schedule
  if (isShipment) {
    if (allPos.length === 0) {
      return { answer: 'Database-e ekhono kono Purchase Order / shipment schedule nei.', sources: ['PurchaseOrder'], context: { topic: 'orders' }, timestamp };
    }
    const sorted = [...allPos].sort((a, b) => new Date(a.shipmentDate).getTime() - new Date(b.shipmentDate).getTime());
    const nextPo = sorted[0];
    return {
      answer: `Next shipment: **${nextPo.poNo}** (${nextPo.buyer.name}, ${nextPo.orderQty.toLocaleString()} Pcs) — Ship Date: **${formatDateReadable(nextPo.shipmentDate)}**.`,
      sources: ['PurchaseOrder'],
      rows: sorted.slice(0, 5).map((p) => ({
        title: `${p.poNo} — ${p.buyer.name} (${p.style.styleNo})`,
        subtitle: `Qty: ${p.orderQty.toLocaleString()} Pcs | Ship: ${formatDateReadable(p.shipmentDate)}`,
        badge: p.status,
      })),
      links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
      context: { topic: 'orders' },
      timestamp,
    };
  }

  // 7. Combined Buyer + Style
  if (isBuyers && isStyles) {
    const brands = await prisma.buyerBrand.findMany();
    return {
      answer: `Database-e **${allBuyers.length} ta Buyer** (${brands.length} Brands) ebong **${allStyles.length} ta Style** ache.`,
      sources: ['Buyer', 'Style'],
      rows: [
        ...allBuyers.map((b) => ({
          title: `Buyer: ${b.name} (${b.code})`,
          subtitle: `${b.country || 'N/A'} | ${b._count.styles} Styles, ${b._count.purchaseOrders} POs`,
        })),
        ...allStyles.slice(0, 3).map((s) => ({
          title: `Style: ${s.styleNo} (${s.buyer.name})`,
          subtitle: `${s.productType} | SMV ${s.smv} | FOB $${s.fobPrice.toFixed(2)}`,
        })),
      ],
      links: [
        { label: 'Buyers', href: '/merchandising/buyers' },
        { label: 'Styles', href: '/merchandising/styles' },
      ],
      context: { topic: 'buyers' },
      timestamp,
    };
  }

  // 8. Orders / Purchase Orders
  if (isOrders) {
    const todayOrderDatePos = allPos.filter((p) => isSameDay(p.orderDate, todayLocalKey, todayUtcKey));
    const todayCreatedPos = allPos.filter((p) => isSameDay(p.createdAt, todayLocalKey, todayUtcKey));
    const totalQty = allPos.reduce((s, p) => s + p.orderQty, 0);
    const totalFob = allPos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);

    if (isToday) {
      if (todayOrderDatePos.length > 0) {
        return {
          answer: `Ajke (${todayLocalKey}) **${todayOrderDatePos.length} ta** order asche (${todayOrderDatePos.reduce((s, p) => s + p.orderQty, 0).toLocaleString()} Pcs).`,
          sources: ['PurchaseOrder'],
          rows: todayOrderDatePos.slice(0, 5).map((p) => ({
            title: `${p.poNo} — ${p.buyer.name}`,
            subtitle: `Style: ${p.style.styleNo} | ${p.orderQty.toLocaleString()} Pcs | Ship: ${formatDateReadable(p.shipmentDate)}`,
            badge: p.status,
          })),
          links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
          context: { topic: 'orders' },
          timestamp,
        };
      }
      if (todayCreatedPos.length > 0) {
        return {
          answer: `Ajke (${todayLocalKey}) Order Date onujayi **0 ta** order, tobe ajke system-e **${todayCreatedPos.length} ta** PO entry hoyeche (**${todayCreatedPos[0].poNo}**, ${todayCreatedPos[0].orderQty.toLocaleString()} Pcs, ${formatMoney(todayCreatedPos[0].orderQty * todayCreatedPos[0].unitPrice)}).`,
          sources: ['PurchaseOrder'],
          rows: todayCreatedPos.slice(0, 5).map((p) => ({
            title: `${p.poNo} — ${p.buyer.name}`,
            subtitle: `Order Date: ${formatDateReadable(p.orderDate)} | ${p.orderQty.toLocaleString()} Pcs | Ship: ${formatDateReadable(p.shipmentDate)}`,
            badge: p.status,
          })),
          links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
          context: { topic: 'orders' },
          timestamp,
        };
      }
      return {
        answer: `Ajke (${todayLocalKey}) kono notun order nei (**0 ta**). Mot active order ache **${allPos.length} ta** (${totalQty.toLocaleString()} Pcs).`,
        sources: ['PurchaseOrder'],
        context: { topic: 'orders' },
        timestamp,
      };
    }

    return {
      answer: `Database-e mot **${allPos.length} ta Purchase Order** ache (${totalQty.toLocaleString()} Pcs, Total FOB: **${formatMoney(totalFob)}**).`,
      sources: ['PurchaseOrder'],
      rows: allPos.slice(0, 5).map((p) => ({
        title: `${p.poNo} — ${p.buyer.name}`,
        subtitle: `Style: ${p.style.styleNo} | ${p.orderQty.toLocaleString()} Pcs @ $${p.unitPrice.toFixed(2)} | Ship: ${formatDateReadable(p.shipmentDate)}`,
        badge: p.status,
      })),
      links: [{ label: 'Purchase Orders', href: '/merchandising/purchase-orders' }],
      context: { topic: 'orders' },
      timestamp,
    };
  }

  // 9. Buyers & Brands
  if (isBuyers) {
    const includeBrands = matchesAny(q, ['brand', 'brands']);
    if (includeBrands) {
      const brands = await prisma.buyerBrand.findMany();
      return {
        answer: `Database-e **${allBuyers.length} ta Buyer** ebong **${brands.length} ta Buyer Brand** ache.`,
        sources: ['Buyer', 'BuyerBrand'],
        rows: brands.map((br) => ({ title: br.name, subtitle: br.remarks || '', badge: br.isActive ? 'Active' : 'Inactive' })),
        links: [{ label: 'Buyer Brands', href: '/merchandising/buyer-brands' }],
        context: { topic: 'buyerBrands' },
        timestamp,
      };
    }
    return formatBuyerFieldsResponse(allBuyers, { topic: 'buyers' });
  }

  // 10. Costing / Profit
  if (isCosting) {
    if (allStyles.length === 0) {
      return { answer: 'Database-e kono style costing record nei.', sources: ['Style'], context: { topic: 'styles' }, timestamp };
    }
    return {
      answer: `Pre-Costing summary (**${allStyles.length} Style**):`,
      sources: ['Style'],
      rows: allStyles.slice(0, 5).map((s) => {
        const fobDzn = s.fobPrice * 12;
        const cmDzn = s.targetCm * 12;
        const estProfit = fobDzn - fobDzn * 0.03 - (21.5 + 4.2 + 2.1 + 1.2 + cmDzn + 1.5);
        return {
          title: `${s.styleNo} (${s.buyer.name})`,
          subtitle: `FOB: $${fobDzn.toFixed(2)}/dzn | CM: $${cmDzn.toFixed(2)}/dzn | Est. Net Profit: $${estProfit.toFixed(2)}/dzn`,
          badge: `${((estProfit / (fobDzn || 1)) * 100).toFixed(1)}%`,
        };
      }),
      links: [{ label: 'Pre-Costing Engine', href: '/merchandising/costing' }],
      context: { topic: 'styles' },
      timestamp,
    };
  }

  // 11. Styles & BOM
  if (isStyles) {
    return {
      answer: `Database-e mot **${allStyles.length} ta Style** ache.`,
      sources: ['Style', 'StyleFabricBom'],
      rows: allStyles.slice(0, 5).map((s) => ({
        title: `${s.styleNo} — ${s.buyer.name}`,
        subtitle: `${s.productType} | ${s.season} | SMV ${s.smv}m | FOB $${s.fobPrice.toFixed(2)} | ${s.fabricBoms.length} BOM`,
        badge: s.isActive ? 'Active' : 'Inactive',
      })),
      links: [{ label: 'Style Master', href: '/merchandising/styles' }],
      context: { topic: 'styles' },
      timestamp,
    };
  }

  // 12. Work Orders
  if (isWorkOrders) {
    const totalAmount = allWorkOrders.reduce((s, w) => s + w.totalAmount, 0);
    return {
      answer:
        allWorkOrders.length === 0
          ? 'Database-e ekhono kono Work Order create kora hoyni (**0 records**).'
          : `Database-e **${allWorkOrders.length} ta Work Order** ache (Total: **${formatMoney(totalAmount)}**).`,
      sources: ['WorkOrder'],
      rows: allWorkOrders.slice(0, 5).map((w) => ({
        title: `${w.workOrderNo} (${w.woType})`,
        subtitle: `${w.supplierName} | PO: ${w.purchaseOrder.poNo} | ${formatMoney(w.totalAmount)}`,
        badge: w.approvalStatus,
      })),
      links: [{ label: 'Work Orders', href: '/merchandising/work-orders' }],
      context: { topic: 'workOrders' },
      timestamp,
    };
  }

  // 13. Production
  if (isProduction) {
    const [lines, sewingTargets, finishingTargets, rejections] = await Promise.all([
      prisma.productionLine.findMany(),
      prisma.dailySewingTarget.findMany({
        include: { line: true, purchaseOrder: true, hourlyOutputs: true },
        orderBy: { targetDate: 'desc' },
      }),
      prisma.dailyFinishingTarget.findMany({
        include: { allocations: true, hourlyOutputs: true },
        orderBy: { targetDate: 'desc' },
      }),
      prisma.garmentRejection.findMany({
        include: { purchaseOrder: true },
        orderBy: { recordedDate: 'desc' },
      }),
    ]);

    if (isFinishing && !isSewing && !isCutting) {
      if (finishingTargets.length === 0) {
        return { answer: 'Database-e kono Daily Finishing Target entry nei (0 records).', sources: ['DailyFinishingTarget'], context: { topic: 'finishing' }, timestamp };
      }
      const totalDayTgt = finishingTargets.reduce((sum, ft) => sum + ft.allocations.reduce((a, x) => a + x.dayTarget, 0), 0);
      const totalPacked = finishingTargets.reduce((sum, ft) => sum + ft.hourlyOutputs.reduce((a, x) => a + x.actualPacked, 0), 0);
      return {
        answer: `Finishing Target: **${finishingTargets.length} ta** plan ache (Day Target: **${totalDayTgt.toLocaleString()} Pcs**, Hourly Packed: **${totalPacked.toLocaleString()} Pcs**).`,
        sources: ['DailyFinishingTarget', 'FinishingTargetAllocation'],
        rows: finishingTargets.slice(0, 4).map((ft) => ({
          title: `${ft.floorName} / ${ft.lineNo} (${formatDateReadable(ft.targetDate)})`,
          subtitle: `Effi: ${ft.targetEfficiencyPct}% | Manpower: ${ft.qualityManCount + ft.ironManCount + ft.suckerManCount + ft.polyManCount + ft.packingManCount} | ${ft.allocations.map((a) => `${a.poNo}: ${a.dayTarget} pcs`).join(', ') || 'No PO'}`,
          badge: `${ft.targetHour}h`,
        })),
        links: [{ label: 'Finishing Target', href: '/production/finishing-target' }],
        context: { topic: 'finishing' },
        timestamp,
      };
    }

    if (isRejection && !isSewing && !isFinishing) {
      const totalRejects = rejections.reduce((s, r) => s + r.totalReject, 0);
      return {
        answer:
          rejections.length === 0
            ? 'Database-e ekhono kono Garment Rejection record nei (**0 rejects**).'
            : `Total Rejection: **${totalRejects} Pcs** (${rejections.length} records).`,
        sources: ['GarmentRejection'],
        context: { topic: 'rejections' },
        timestamp,
      };
    }

    if (isSewing && !isFinishing) {
      return {
        answer:
          sewingTargets.length === 0
            ? `Database-e **${lines.length} ta Production Line** ache, kintu kono Daily Sewing Target record ekhono DB-te entry hoyni (**0 records**).`
            : `Daily Sewing Target: **${sewingTargets.length} ta** plan ache across ${lines.length} lines.`,
        sources: ['DailySewingTarget', 'ProductionLine'],
        rows: sewingTargets.slice(0, 4).map((st) => ({
          title: `${st.line.floorName} / ${st.line.lineNumber} — ${st.purchaseOrder.poNo}`,
          subtitle: `Target: ${st.totalDailyTarget} pcs (${st.hourlyTarget}/hr) | Ops: ${st.operatorsCount}`,
          badge: `${st.targetEfficiencyPct}%`,
        })),
        links: [{ label: 'Sewing Target', href: '/production/sewing-target' }],
        context: { topic: 'sewing' },
        timestamp,
      };
    }

    if (isLines && !isFinishing && !isSewing) {
      return {
        answer: `Database-e **${lines.length} ta Production Line** active ache: ${lines.map((l) => `${l.floorName} ${l.lineNumber}`).join(', ')}.`,
        sources: ['ProductionLine'],
        context: { topic: 'lines' },
        timestamp,
      };
    }

    const totalDayFin = finishingTargets.reduce((sum, ft) => sum + ft.allocations.reduce((a, x) => a + x.dayTarget, 0), 0);
    return {
      answer: `Production DB: **${lines.length} Lines**, **${sewingTargets.length} Sewing Targets**, **${finishingTargets.length} Finishing Targets** (${totalDayFin.toLocaleString()} Pcs day target), **${rejections.length} Rejections**.`,
      sources: ['ProductionLine', 'DailySewingTarget', 'DailyFinishingTarget', 'GarmentRejection'],
      links: [{ label: 'Factory Pipeline', href: '/production/factory-status' }],
      context: { topic: 'production' },
      timestamp,
    };
  }

  // 14. Combined Leave + Attendance
  if (isLeave && isAttendance) {
    const [leaves, records] = await Promise.all([
      prisma.leaveApplication.findMany({ include: { employee: true }, orderBy: { createdAt: 'desc' } }),
      prisma.attendanceRecord.findMany({ include: { employee: true }, orderBy: { attendDate: 'desc' } }),
    ]);
    const pendingLeaves = leaves.filter((l) => l.status === 'Pending');
    const p = records.filter((r) => r.status === 'P').length;
    const l = records.filter((r) => r.status === 'L').length;
    const a = records.filter((r) => r.status === 'A').length;
    const latestDate = records[0] ? formatDateReadable(records[0].attendDate) : 'N/A';

    return {
      answer: `**${pendingLeaves.length} ta Pending Leave** ache. Attendance (${latestDate}): Present **${p}**, Late **${l}**, Absent **${a}**.`,
      sources: ['LeaveApplication', 'AttendanceRecord'],
      rows: [
        ...pendingLeaves.slice(0, 3).map((lv) => ({
          title: `Pending Leave: ${lv.employee.empName} (${lv.empCode})`,
          subtitle: `${lv.leaveType} | ${lv.totalDays} days | ${lv.reason}`,
          badge: lv.status,
        })),
        ...records.filter((r) => r.status !== 'P').slice(0, 3).map((r) => ({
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

  // 15. Attendance
  if (isAttendance) {
    const records = await prisma.attendanceRecord.findMany({
      include: { employee: true },
      orderBy: { attendDate: 'desc' },
    });
    if (records.length === 0) {
      return { answer: 'Database-e kono attendance record nei.', sources: ['AttendanceRecord'], context: { topic: 'attendance' }, timestamp };
    }
    const todayRecords = records.filter((r) => isSameDay(r.attendDate, todayLocalKey, todayUtcKey));
    const scope = isToday && todayRecords.length > 0 ? todayRecords : records;
    const dateLabel = isToday && todayRecords.length > 0 ? todayLocalKey : formatDateReadable(records[0].attendDate);
    const note = isToday && todayRecords.length === 0 ? `Ajke (${todayLocalKey}) entry nei; latest **${dateLabel}** onujayi: ` : '';

    if (isAbsent) {
      const absents = scope.filter((r) => r.status === 'A');
      return {
        answer:
          absents.length === 0
            ? `${note}Kew absent nei (0 Absent).`
            : `${note}**${absents.length} jon Absent**: ${absents.map((r) => `${r.employee.empName} (${r.empCode}, ${r.employee.department})`).join(', ')}.`,
        sources: ['AttendanceRecord'],
        links: [{ label: 'Attendance Details', href: '/payroll/attendance-details' }],
        context: { topic: 'attendance' },
        timestamp,
      };
    }

    if (isLate) {
      const lates = scope.filter((r) => r.status === 'L' || r.lateMinutes > 0);
      return {
        answer:
          lates.length === 0
            ? `${note}Kew late nei (0 Late).`
            : `${note}**${lates.length} jon Late**: ${lates.map((r) => `${r.employee.empName} (${r.lateMinutes} min)`).join(', ')}.`,
        sources: ['AttendanceRecord'],
        links: [{ label: 'Attendance Details', href: '/payroll/attendance-details' }],
        context: { topic: 'attendance' },
        timestamp,
      };
    }

    const presentCount = scope.filter((r) => r.status === 'P').length;
    const lateCount = scope.filter((r) => r.status === 'L').length;
    const absentCount = scope.filter((r) => r.status === 'A').length;
    const totalOt = scope.reduce((s, r) => s + r.overtimeHours, 0);

    return {
      answer: `${note}Attendance (**${dateLabel}**): Present **${presentCount}**, Late **${lateCount}**, Absent **${absentCount}**, Overtime **${totalOt} hrs**.`,
      sources: ['AttendanceRecord'],
      rows: scope.slice(0, 5).map((r) => ({
        title: `${r.employee.empName} (${r.empCode})`,
        subtitle: `In: ${r.inTime || '-'} | Out: ${r.outTime || '-'} | OT: ${r.overtimeHours}h`,
        badge: r.status,
      })),
      links: [{ label: 'Attendance Details', href: '/payroll/attendance-details' }],
      context: { topic: 'attendance' },
      timestamp,
    };
  }

  // 16. Leave Applications
  if (isLeave) {
    const leaves = await prisma.leaveApplication.findMany({
      include: { employee: true },
      orderBy: { createdAt: 'desc' },
    });
    const pending = leaves.filter((l) => l.status === 'Pending');
    const approved = leaves.filter((l) => l.status === 'Approved');

    if (isPendingLeave) {
      return {
        answer:
          pending.length === 0
            ? 'Kono Pending Leave application nei (0 Pending).'
            : `**${pending.length} ta Pending Leave** ache:`,
        sources: ['LeaveApplication'],
        rows: pending.map((l) => ({
          title: `${l.employee.empName} (${l.empCode}) — ${l.leaveType}`,
          subtitle: `${formatDateReadable(l.startDate)} – ${formatDateReadable(l.endDate)} (${l.totalDays} days) | ${l.reason}`,
          badge: l.status,
        })),
        links: [{ label: 'Leave Approval', href: '/payroll/leave-approval' }],
        context: { topic: 'leave' },
        timestamp,
      };
    }

    return {
      answer: `Total Leave Requests: **${leaves.length}** (**${pending.length} Pending**, **${approved.length} Approved**).`,
      sources: ['LeaveApplication'],
      rows: leaves.slice(0, 5).map((l) => ({
        title: `${l.employee.empName} (${l.empCode}) — ${l.leaveType}`,
        subtitle: `${formatDateReadable(l.startDate)} (${l.totalDays} days) | ${l.reason}`,
        badge: l.status,
      })),
      links: [{ label: 'Leave Approval', href: '/payroll/leave-approval' }],
      context: { topic: 'leave' },
      timestamp,
    };
  }

  // 17. Employees & Salary / Payroll
  if (isEmployees) {
    if (isSalary && !wantEmail && !wantPhone && !wantBank && !wantCard) {
      const activeEmps = allEmployees.filter((e) => e.status === 'Active');
      const totalGross = activeEmps.reduce((s, e) => s + e.grossSalary, 0);
      return {
        answer: `Active **${activeEmps.length} jon Employee**-er mot monthly gross salary **৳${totalGross.toLocaleString()}**.`,
        sources: ['EmployeePayroll'],
        rows: activeEmps.map((e) => ({
          title: `${e.empName} (${e.empCode})`,
          subtitle: `${e.designation} | ${e.payMode}`,
          badge: `৳${e.grossSalary.toLocaleString()}`,
        })),
        links: [{ label: 'Employee Directory', href: '/payroll/employees' }],
        context: { topic: 'employees' },
        timestamp,
      };
    }
    return formatEmployeeFieldsResponse(allEmployees, { topic: 'employees' });
  }

  // 18. Manpower Budget & Requisitions
  if (isManpower) {
    const budgets = await prisma.manpowerBudget.findMany({ orderBy: { createdAt: 'desc' } });
    const totalBudget = budgets.reduce((s, b) => s + b.budgetManpower, 0);
    const totalExisting = budgets.reduce((s, b) => s + b.existingManpower, 0);
    const shortfall = Math.max(0, totalBudget - totalExisting);
    const pendingReqs = allReqs.filter((r) => r.status === 'Pending');

    return {
      answer: `Manpower Budget: **${totalBudget}**, Existing: **${totalExisting}**, Shortfall: **${shortfall}**. Requisitions: **${allReqs.length}** (**${pendingReqs.length} Pending**).`,
      sources: ['ManpowerBudget', 'ManpowerRequisition'],
      rows: budgets.slice(0, 4).map((b) => ({
        title: `${b.department} — ${b.designationGroup}`,
        subtitle: `Existing ${b.existingManpower} / Budget ${b.budgetManpower}`,
        badge: `Gap ${b.budgetManpower - b.existingManpower}`,
      })),
      links: [{ label: 'Manpower Budget', href: '/payroll/manpower-budget' }],
      context: { topic: 'manpower' },
      timestamp,
    };
  }

  // 19. Master Settings
  if (isSettings) {
    const [groups, parts, seasons, productTypes, serialFormats] = await Promise.all([
      prisma.approvalGroup.findMany({ include: { members: true } }),
      prisma.garmentPart.findMany({ orderBy: { sortingOrder: 'asc' } }),
      prisma.season.findMany(),
      prisma.productType.findMany(),
      prisma.jobSerialFormat.findMany(),
    ]);
    const fmt = serialFormats[0];
    const fmtPreview = fmt ? `${fmt.pattern1}${fmt.separator}${fmt.pattern2}${fmt.separator}${fmt.pattern3}` : 'Not set';
    return {
      answer: `Settings: **${groups.length} Approval Groups**, **${parts.length} Garment Parts**, **${seasons.length} Seasons**, **${productTypes.length} Product Types**, Job Serial: \`${fmtPreview}\`.`,
      sources: ['ApprovalGroup', 'GarmentPart', 'Season', 'ProductType', 'JobSerialFormat'],
      links: [{ label: 'Master Config', href: '/settings/approval-groups' }],
      context: { topic: 'settings' },
      timestamp,
    };
  }

  // 20. Full Overview
  if (isOverview) {
    const [pendingLeaves, finishingCount, linesCount] = await Promise.all([
      prisma.leaveApplication.count({ where: { status: 'Pending' } }),
      prisma.dailyFinishingTarget.count(),
      prisma.productionLine.count(),
    ]);
    const totalQty = allPos.reduce((s, p) => s + p.orderQty, 0);
    const totalFob = allPos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);
    const totalGross = allEmployees.filter((e) => e.status === 'Active').reduce((s, e) => s + e.grossSalary, 0);

    return {
      answer: `**ERP Summary**: **${allPos.length} PO** (${totalQty.toLocaleString()} Pcs, **${formatMoney(totalFob)}**), **${allBuyers.length} Buyers**, **${allStyles.length} Styles**, **${linesCount} Lines**, **${finishingCount} Finishing Plan**, **${allEmployees.length} Employees** (Gross ৳${totalGross.toLocaleString()}), **${pendingLeaves} Pending Leave**.`,
      sources: ['PurchaseOrder', 'Buyer', 'Style', 'EmployeePayroll', 'LeaveApplication'],
      links: [{ label: 'Dashboard', href: '/dashboard' }],
      context: { topic: 'overview' },
      timestamp,
    };
  }

  // 21. Strict Out-of-Scope Guard
  return {
    answer: `Dukkhito, ami sudhu **RegardsGarmentsERP** database-er data (Order, Sale, Buyer, Style, Production, Attendance, Leave, Salary, Manpower) niye exact answer dei — bahirer kono information dei na.`,
    sources: [],
    outOfScope: true,
    context: lastContext || undefined,
    timestamp,
  };
}
