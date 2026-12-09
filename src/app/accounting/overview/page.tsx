import { prisma } from '@/lib/prisma';
import AccountingOverviewClient from './AccountingOverviewClient';

export const dynamic = 'force-dynamic';

export default async function AccountingOverviewPage() {
  const [accounts, vouchers, exportLcs, pos, workOrders, payrollRuns, employees] = await Promise.all([
    prisma.accountHead.findMany({ include: { vouchers: true }, orderBy: { code: 'asc' } }),
    prisma.accountingVoucher.findMany({ include: { account: true }, orderBy: { voucherDate: 'desc' } }),
    prisma.exportLcInvoice.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.purchaseOrder.findMany({ include: { buyer: true } }),
    prisma.workOrder.findMany(),
    prisma.payrollRun.findMany({ orderBy: { monthKey: 'desc' } }),
    prisma.employeePayroll.findMany({ where: { status: 'Active' } }),
  ]);

  const serializedAccounts = accounts.map((a) => ({
    id: a.id,
    code: a.code,
    name: a.name,
    accountType: a.accountType,
    subGroup: a.subGroup,
    openingBalance: a.openingBalance,
    voucherTotal: a.vouchers.reduce((s, v) => s + v.amount, 0),
  }));

  const serializedVouchers = vouchers.slice(0, 8).map((v) => ({
    id: v.id,
    voucherNo: v.voucherNo,
    voucherType: v.voucherType,
    voucherDate: v.voucherDate.toISOString(),
    accountName: v.account.name,
    partyName: v.partyName || '-',
    referenceNo: v.referenceNo || '-',
    amount: v.amount,
    drCr: v.drCr,
    narration: v.narration,
  }));

  const totalOrderFobUsd = pos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);
  const totalLcValueUsd = exportLcs.reduce((s, l) => s + l.lcValue, 0);
  const totalLcRealizedUsd = exportLcs.reduce((s, l) => s + l.realizedAmount, 0);
  const totalWoPayableUsd = workOrders.reduce((s, w) => s + w.totalAmount, 0);
  const monthlySalaryLiabilityBdt = employees.reduce((s, e) => s + e.grossSalary, 0);
  const paidPayrollTotalBdt = payrollRuns.filter((r) => r.status === 'Paid').reduce((s, r) => s + r.netPayable, 0);

  return (
    <AccountingOverviewClient
      accounts={serializedAccounts}
      recentVouchers={serializedVouchers}
      totalOrderFobUsd={totalOrderFobUsd}
      totalLcValueUsd={totalLcValueUsd}
      totalLcRealizedUsd={totalLcRealizedUsd}
      totalWoPayableUsd={totalWoPayableUsd}
      monthlySalaryLiabilityBdt={monthlySalaryLiabilityBdt}
      paidPayrollTotalBdt={paidPayrollTotalBdt}
    />
  );
}
