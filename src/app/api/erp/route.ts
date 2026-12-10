import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isEntityWriteAuthorized, requireApiSession, safeApiError } from '@/lib/api-guard';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const guard = requireApiSession(req);
  if (!guard.ok) return guard.response;

  const entity = req.nextUrl.searchParams.get('entity');
  try {
    switch (entity) {
      case 'buyers': {
        const buyers = await prisma.buyer.findMany({
          include: { _count: { select: { styles: true, purchaseOrders: true } } },
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: buyers });
      }
      case 'buyerBrands': {
        const [brands, buyers] = await Promise.all([
          prisma.buyerBrand.findMany({ orderBy: { createdAt: 'desc' } }),
          prisma.buyer.findMany(),
        ]);
        const buyerMap = new Map(buyers.map((b) => [b.id, b.name]));
        const formatted = brands.map((br) => ({
          id: br.id,
          buyerId: br.buyerId,
          buyer: buyerMap.get(br.buyerId) || 'AURORA TEXTILES',
          brandName: br.name,
          remarks: br.remarks || '',
          status: br.isActive ? 'Active' : 'Inactive',
        }));
        return NextResponse.json({ data: formatted, buyers });
      }
      case 'seasons': {
        const seasons = await prisma.season.findMany({ orderBy: { createdAt: 'desc' } });
        return NextResponse.json({
          data: seasons.map((s) => ({
            id: s.id,
            buyer: 'All Buyers',
            seasonName: s.name,
            seasonCode: s.code || s.name.slice(0, 4).toUpperCase(),
            remarks: 'Active seasonal export calendar',
            status: s.isActive ? 'Active' : 'Inactive',
          })),
        });
      }
      case 'styles': {
        const styles = await prisma.style.findMany({
          include: {
            buyer: true,
            fabricBoms: true,
            _count: { select: { purchaseOrders: true } },
          },
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: styles });
      }
      case 'purchaseOrders': {
        const pos = await prisma.purchaseOrder.findMany({
          include: { buyer: true, style: true, colorBreakdowns: true },
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: pos });
      }
      case 'employees': {
        const employees = await prisma.employeePayroll.findMany({
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: employees });
      }
      case 'attendance': {
        const records = await prisma.attendanceRecord.findMany({
          include: { employee: true },
          orderBy: { attendDate: 'desc' },
        });
        return NextResponse.json({ data: records });
      }
      case 'leaveApplications': {
        const leaves = await prisma.leaveApplication.findMany({
          include: { employee: true },
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: leaves });
      }
      case 'manpowerBudgets': {
        const budgets = await prisma.manpowerBudget.findMany({
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: budgets });
      }
      case 'manpowerRequisitions': {
        const reqs = await prisma.manpowerRequisition.findMany({
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: reqs });
      }
      case 'approvalGroups': {
        const groups = await prisma.approvalGroup.findMany({
          include: { members: { orderBy: { levelNumber: 'desc' } } },
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: groups });
      }
      case 'finishingTargets': {
        const targets = await prisma.dailyFinishingTarget.findMany({
          include: { allocations: true, hourlyOutputs: true },
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: targets });
      }
      case 'accounts': {
        const accounts = await prisma.accountHead.findMany({
          include: { vouchers: true },
          orderBy: { code: 'asc' },
        });
        return NextResponse.json({ data: accounts });
      }
      case 'vouchers': {
        const vouchers = await prisma.accountingVoucher.findMany({
          include: { account: true },
          orderBy: { voucherDate: 'desc' },
        });
        return NextResponse.json({ data: vouchers });
      }
      case 'exportLcs': {
        const lcs = await prisma.exportLcInvoice.findMany({
          orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json({ data: lcs });
      }
      case 'payrollRuns': {
        const runs = await prisma.payrollRun.findMany({
          orderBy: [{ monthKey: 'desc' }, { empCode: 'asc' }],
        });
        return NextResponse.json({ data: runs });
      }
      default:
        return NextResponse.json({ error: 'Unknown entity' }, { status: 400 });
    }
  } catch (error) {
    return safeApiError(error, 'Failed to fetch ERP records.');
  }
}

export async function POST(req: NextRequest) {
  const guard = requireApiSession(req);
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const { entity, data } = body || {};
    if (!entity || typeof entity !== 'string' || !data || typeof data !== 'object') {
      return NextResponse.json({ error: 'Valid entity and data payload are required.' }, { status: 400 });
    }

    if (!isEntityWriteAuthorized(guard.session.role, entity)) {
      return NextResponse.json(
        { error: `Forbidden: Role ${guard.session.role} cannot mutate '${entity}'.` },
        { status: 403 }
      );
    }

    switch (entity) {
      case 'buyer': {
        const buyer = await prisma.buyer.create({
          data: {
            code: String(data.code).toUpperCase().trim(),
            name: String(data.name).trim(),
            country: data.country || null,
            contactPerson: data.contactPerson || null,
            email: data.email || null,
            incoterms: data.incoterms || 'FOB',
          },
          include: { _count: { select: { styles: true, purchaseOrders: true } } },
        });
        return NextResponse.json({ data: buyer });
      }

      case 'buyerBrand': {
        let targetBuyer = await prisma.buyer.findFirst({
          where: { OR: [{ id: data.buyerId || '' }, { name: data.buyer || '' }, { code: data.buyer || '' }] },
        });
        if (!targetBuyer) {
          targetBuyer = await prisma.buyer.findFirst();
        }
        if (!targetBuyer) {
          return NextResponse.json({ error: 'No buyer found' }, { status: 400 });
        }
        const brand = await prisma.buyerBrand.create({
          data: {
            buyerId: targetBuyer.id,
            name: String(data.brandName).trim(),
            remarks: data.remarks || null,
          },
        });
        return NextResponse.json({
          data: {
            id: brand.id,
            buyerId: brand.buyerId,
            buyer: targetBuyer.name,
            brandName: brand.name,
            remarks: brand.remarks || '',
            status: 'Active',
          },
        });
      }

      case 'season': {
        const season = await prisma.season.create({
          data: {
            name: String(data.seasonName).trim(),
            code: data.seasonCode || String(data.seasonName).slice(0, 4).toUpperCase(),
          },
        });
        return NextResponse.json({
          data: {
            id: season.id,
            buyer: data.buyer || 'All Buyers',
            seasonName: season.name,
            seasonCode: season.code,
            remarks: data.remarks || 'Active seasonal export calendar',
            status: 'Active',
          },
        });
      }

      case 'style': {
        const style = await prisma.style.create({
          data: {
            buyerId: data.buyerId,
            styleNo: String(data.styleNo).trim(),
            description: data.description || null,
            productType: data.productType || 'Basic T-Shirt',
            season: data.season || 'Summer 2026',
            department: data.department || 'Men',
            smv: Number(data.smv || 6.5),
            fobPrice: Number(data.fobPrice || 3.5),
            fabricBoms: {
              create: [
                {
                  gmtPartName: 'BODY',
                  fabricStructure: 'Single Jersey',
                  yarnCount: '30/1 Ne',
                  gsm: 160,
                  composition: '100% Cotton',
                  consumptionPerDzn: 2.4,
                },
              ],
            },
          },
          include: {
            buyer: true,
            fabricBoms: true,
            _count: { select: { purchaseOrders: true } },
          },
        });
        return NextResponse.json({ data: style });
      }

      case 'purchaseOrder': {
        const po = await prisma.purchaseOrder.create({
          data: {
            buyerId: data.buyerId,
            styleId: data.styleId,
            poNo: String(data.poNo).trim(),
            jobNo: data.jobNo || null,
            orderDate: new Date(),
            shipmentDate: new Date(data.shipmentDate || '2026-12-20'),
            orderQty: Number(data.orderQty || 10000),
            unitPrice: Number(data.unitPrice || 3.45),
            status: 'Confirmed',
            colorBreakdowns: {
              create: [
                { colorName: 'NAVY', sizeLabel: 'M', quantity: Math.floor(Number(data.orderQty || 10000) / 2) },
                { colorName: 'NAVY', sizeLabel: 'L', quantity: Math.ceil(Number(data.orderQty || 10000) / 2) },
              ],
            },
          },
          include: { buyer: true, style: true, colorBreakdowns: true },
        });
        return NextResponse.json({ data: po });
      }

      case 'employee': {
        const emp = await prisma.employeePayroll.create({
          data: {
            empCode: String(data.empCode).trim(),
            empName: String(data.empName).trim(),
            designation: data.designation || 'Sewing Operator',
            department: data.department || 'Sewing',
            section: data.section || 'Line-01',
            category: data.category || 'Worker',
            grossSalary: Number(data.grossSalary || 16000),
            proximityCard: data.proximityCard || null,
            payMode: data.payMode || 'Bank Transfer (DBBL)',
            phone: data.phone || '+880 1700 000000',
            status: 'Active',
          },
        });
        return NextResponse.json({ data: emp });
      }

      case 'attendance': {
        const emp = await prisma.employeePayroll.findUnique({ where: { empCode: data.empCode } });
        if (!emp) {
          return NextResponse.json({ error: `Employee ${data.empCode} not found` }, { status: 400 });
        }
        const attendDate = new Date(data.attendDate || '2026-11-27T00:00:00Z');
        const record = await prisma.attendanceRecord.upsert({
          where: { empCode_attendDate: { empCode: emp.empCode, attendDate } },
          update: {
            inTime: data.inTime,
            outTime: data.outTime,
            lateMinutes: Number(data.lateMinutes || 0),
            workingHours: Number(data.workingHours || 8),
            overtimeHours: Number(data.overtimeHours || 0),
            status: data.status || 'P',
            shiftName: data.shiftName || 'General 8H',
          },
          create: {
            empId: emp.id,
            empCode: emp.empCode,
            attendDate,
            inTime: data.inTime || '08:00 AM',
            outTime: data.outTime || '05:00 PM',
            lateMinutes: Number(data.lateMinutes || 0),
            workingHours: Number(data.workingHours || 8),
            overtimeHours: Number(data.overtimeHours || 0),
            status: data.status || 'P',
            shiftName: data.shiftName || 'General 8H',
          },
          include: { employee: true },
        });
        return NextResponse.json({ data: record });
      }

      case 'leaveApplication': {
        let emp = await prisma.employeePayroll.findUnique({ where: { empCode: data.empCode } });
        if (!emp) emp = await prisma.employeePayroll.findFirst();
        if (!emp) return NextResponse.json({ error: 'No employees in system' }, { status: 400 });

        const leave = await prisma.leaveApplication.create({
          data: {
            empId: emp.id,
            empCode: emp.empCode,
            leaveType: data.leaveType || 'Casual Leave (CL)',
            startDate: new Date(data.startDate),
            endDate: new Date(data.endDate),
            totalDays: Number(data.totalDays || 1),
            reason: data.reason || 'Personal leave',
            status: 'Pending',
            currentLevel: 2,
            finalApproved: false,
            appliedBy: data.appliedBy || 'Self',
          },
          include: { employee: true },
        });
        return NextResponse.json({ data: leave });
      }

      case 'leaveAction': {
        const updated = await prisma.leaveApplication.update({
          where: { id: data.id },
          data: {
            status: data.action === 'approve' ? 'Approved' : 'Rejected',
            finalApproved: data.action === 'approve',
            currentLevel: 1,
          },
          include: { employee: true },
        });
        return NextResponse.json({ data: updated });
      }

      case 'manpowerBudget': {
        const budget = await prisma.manpowerBudget.upsert({
          where: {
            unit_department_section_designationGroup: {
              unit: data.unit || 'Regards Fashion Ltd.',
              department: data.department,
              section: data.section,
              designationGroup: data.group,
            },
          },
          update: {
            existingManpower: Number(data.existing),
            budgetManpower: Number(data.budget),
            lineNumber: data.line || null,
          },
          create: {
            unit: data.unit || 'Regards Fashion Ltd.',
            empCategory: data.category || 'Worker',
            department: data.department,
            section: data.section,
            lineNumber: data.line || null,
            designationGroup: data.group,
            existingManpower: Number(data.existing),
            budgetManpower: Number(data.budget),
          },
        });
        return NextResponse.json({ data: budget });
      }

      case 'manpowerRequisition': {
        const count = await prisma.manpowerRequisition.count();
        const serial = `RFL-MPREQ-${String(count + 1).padStart(7, '0')}`;
        const reqRecord = await prisma.manpowerRequisition.create({
          data: {
            requisitionNo: serial,
            unit: data.unit || 'Regards Fashion Ltd.',
            department: data.department,
            section: data.section,
            lineNumber: data.line || null,
            existingCount: Number(data.existing),
            budgetCount: Number(data.budget),
            requiredCount: Number(data.newRequired),
            status: 'Pending',
            remarks: data.remarks || null,
          },
        });
        return NextResponse.json({ data: reqRecord });
      }

      case 'approvalGroup': {
        const levelsCount = Number(data.levelsCount || 2);
        const membersData = Array.from({ length: levelsCount }, (_, idx) => {
          const levelNum = levelsCount - idx;
          return {
            levelNumber: levelNum,
            username: levelNum === 1 ? 'SUPERADMIN' : 'PRODUCTION',
            userRole:
              levelNum === 1
                ? 'Level 1 Final Signoff (Super Admin)'
                : `Level ${levelNum} Reviewer`,
          };
        });
        const group = await prisma.approvalGroup.create({
          data: {
            groupName: String(data.groupName).trim(),
            factoryName: 'Regards Fashion Ltd.',
            approvalType: data.approvalType || 'Leave Application',
            levelsCount,
            members: { create: membersData },
          },
          include: { members: { orderBy: { levelNumber: 'desc' } } },
        });
        return NextResponse.json({ data: group });
      }

      case 'finishingTarget': {
        const targetDate = new Date((data.dateTime || '2026-11-27T08:00').split('T')[0] + 'T08:00:00Z');
        const target = await prisma.dailyFinishingTarget.upsert({
          where: {
            factoryName_floorName_lineNo_targetDate: {
              factoryName: data.factory || 'Regards Fashion Ltd.',
              floorName: data.floor || 'Floor-01',
              lineNo: data.lineNo || 'Line-01',
              targetDate,
            },
          },
          update: {
            targetHour: Number(data.targetHour || 8),
            targetEfficiencyPct: Number(data.targetEffi || 85),
            qualityManCount: Number(data.qualityCount || 2),
            ironManCount: Number(data.ironCount || 4),
            suckerManCount: Number(data.suckerCount || 2),
            polyManCount: Number(data.polyCount || 4),
            packingManCount: Number(data.packingCount || 4),
            remarks: data.remarks || null,
          },
          create: {
            factoryName: data.factory || 'Regards Fashion Ltd.',
            floorName: data.floor || 'Floor-01',
            lineNo: data.lineNo || 'Line-01',
            targetDate,
            targetHour: Number(data.targetHour || 8),
            targetEfficiencyPct: Number(data.targetEffi || 85),
            qualityManCount: Number(data.qualityCount || 2),
            ironManCount: Number(data.ironCount || 4),
            suckerManCount: Number(data.suckerCount || 2),
            polyManCount: Number(data.polyCount || 4),
            packingManCount: Number(data.packingCount || 4),
            remarks: data.remarks || null,
          },
          include: { allocations: true, hourlyOutputs: true },
        });
        return NextResponse.json({ data: target });
      }

      case 'account': {
        const account = await prisma.accountHead.create({
          data: {
            code: String(data.code).trim(),
            name: String(data.name).trim(),
            accountType: String(data.accountType || 'Expense'),
            subGroup: String(data.subGroup || 'Factory Overhead'),
            openingBalance: Number(data.openingBalance || 0),
          },
          include: { vouchers: true },
        });
        return NextResponse.json({ data: account });
      }

      case 'voucher': {
        const vType = String(data.voucherType || 'Payment');
        const prefix = vType === 'Receipt' ? 'RV' : vType === 'Journal' ? 'JV' : vType === 'Contra' ? 'CV' : 'PV';
        const count = await prisma.accountingVoucher.count();
        const voucherNo = `${prefix}-2026-${String(count + 1).padStart(4, '0')}`;
        const voucher = await prisma.accountingVoucher.create({
          data: {
            voucherNo,
            voucherType: vType,
            voucherDate: data.voucherDate ? new Date(data.voucherDate) : new Date(),
            accountId: String(data.accountId),
            contraAccount: String(data.contraAccount || 'DBBL Corporate Bank A/C'),
            partyType: data.partyType || null,
            partyName: data.partyName || null,
            referenceNo: data.referenceNo || null,
            amount: Number(data.amount || 0),
            drCr: data.drCr || (vType === 'Receipt' ? 'Credit' : 'Debit'),
            narration: String(data.narration || 'ERP voucher entry'),
            status: 'Posted',
          },
          include: { account: true },
        });
        return NextResponse.json({ data: voucher });
      }

      case 'exportLc': {
        const lc = await prisma.exportLcInvoice.create({
          data: {
            lcNo: String(data.lcNo).trim(),
            invoiceNo: String(data.invoiceNo).trim(),
            buyerName: String(data.buyerName).trim(),
            poNo: String(data.poNo).trim(),
            lcValue: Number(data.lcValue || 0),
            realizedAmount: Number(data.realizedAmount || 0),
            issueDate: data.issueDate ? new Date(data.issueDate) : new Date(),
            maturityDate: data.maturityDate ? new Date(data.maturityDate) : new Date(),
            bankName: String(data.bankName || 'Dutch-Bangla Bank PLC'),
            status: Number(data.realizedAmount || 0) >= Number(data.lcValue || 0) ? 'Realized' : Number(data.realizedAmount || 0) > 0 ? 'Partial' : 'Open',
          },
        });
        return NextResponse.json({ data: lc });
      }

      case 'realizeLc': {
        const addUsd = Number(data.amountUsd || 0);
        if (!Number.isFinite(addUsd) || addUsd <= 0) {
          return NextResponse.json({ error: 'Valid positive USD amount is required.' }, { status: 400 });
        }
        const updatedLc = await prisma.$transaction(async (tx) => {
          const existing = await tx.exportLcInvoice.findUnique({ where: { id: String(data.id) } });
          if (!existing) throw Object.assign(new Error('Not found'), { code: 'P2025' });
          const nextRealized = Math.min(existing.lcValue, existing.realizedAmount + addUsd);
          const nextStatus = nextRealized >= existing.lcValue ? 'Realized' : 'Partial';
          const lc = await tx.exportLcInvoice.update({
            where: { id: existing.id },
            data: { realizedAmount: nextRealized, status: nextStatus },
          });
          const salesHead = await tx.accountHead.findUnique({ where: { code: '4001' } });
          if (salesHead && addUsd > 0) {
            const count = await tx.accountingVoucher.count();
            await tx.accountingVoucher.create({
              data: {
                voucherNo: `RV-2026-${String(count + 1).padStart(4, '0')}`,
                voucherType: 'Receipt',
                accountId: salesHead.id,
                contraAccount: 'DBBL Corporate Bank A/C',
                partyType: 'Buyer',
                partyName: existing.buyerName,
                referenceNo: existing.lcNo,
                amount: Math.round(addUsd * 120),
                drCr: 'Credit',
                narration: `Export L/C realization $${addUsd.toLocaleString()} (${existing.invoiceNo})`,
                status: 'Posted',
              },
            });
          }
          return lc;
        });
        return NextResponse.json({ data: updatedLc });
      }

      case 'generatePayrollRun': {
        const monthKey = String(data.monthKey || '2026-12');
        const [emps, atts] = await Promise.all([
          prisma.employeePayroll.findMany({ where: { status: 'Active' } }),
          prisma.attendanceRecord.findMany(),
        ]);

        const createdRuns = [];
        for (const emp of emps) {
          const empAtts = atts.filter((a) => a.empId === emp.id);
          const absentDays = empAtts.filter((a) => a.status === 'A').length;
          const lateDays = empAtts.filter((a) => a.status === 'L' || a.lateMinutes > 0).length;
          const otHours = empAtts.reduce((s, a) => s + a.overtimeHours, 0);
          const gross = emp.grossSalary;
          const medicalAllow = 750;
          const conveyanceAllow = 450;
          const foodAllow = 1250;
          const basicSalary = Math.max(4000, Math.round((gross - (medicalAllow + conveyanceAllow + foodAllow)) / 1.5));
          const houseRent = Math.round(basicSalary * 0.5);
          const otAmount = Math.round((basicSalary / 208) * 2 * otHours);
          const absentDeduction = Math.round((basicSalary / 30) * absentDays);
          const attendanceBonus = absentDays === 0 && lateDays === 0 ? 1000 : 0;
          const netPayable = Math.max(0, gross + otAmount + attendanceBonus - absentDeduction);

          const run = await prisma.payrollRun.upsert({
            where: { monthKey_empCode: { monthKey, empCode: emp.empCode } },
            update: {
              grossSalary: gross,
              basicSalary,
              houseRent,
              presentDays: Math.max(0, 26 - absentDays),
              absentDays,
              lateDays,
              otHours,
              otAmount,
              attendanceBonus,
              absentDeduction,
              netPayable,
              payMode: emp.payMode,
            },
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
              medicalAllow,
              conveyanceAllow,
              foodAllow,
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
          createdRuns.push(run);
        }
        return NextResponse.json({ data: createdRuns });
      }

      case 'payPayrollRun': {
        const monthKey = String(data.monthKey);
        const updated = await prisma.$transaction(async (tx) => {
          const runs = await tx.payrollRun.findMany({ where: { monthKey } });
          if (runs.length === 0) {
            return null;
          }
          await tx.payrollRun.updateMany({
            where: { monthKey },
            data: { status: 'Paid' },
          });
          const totalNet = runs.reduce((s, r) => s + r.netPayable, 0);
          const salaryHead = await tx.accountHead.findUnique({ where: { code: '5101' } });
          if (salaryHead && totalNet > 0) {
            const count = await tx.accountingVoucher.count();
            await tx.accountingVoucher.create({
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
                narration: `Monthly salary disbursement for ${monthKey} (${runs.length} employees)`,
                status: 'Posted',
              },
            });
          }
          return tx.payrollRun.findMany({ where: { monthKey }, orderBy: { empCode: 'asc' } });
        });
        if (!updated) {
          return NextResponse.json({ error: 'No salary sheet found for this month' }, { status: 400 });
        }
        return NextResponse.json({ data: updated });
      }

      default:
        return NextResponse.json({ error: 'Unknown entity' }, { status: 400 });
    }
  } catch (error) {
    return safeApiError(error, 'Failed to process ERP write operation.');
  }
}
