import { prisma } from '@/lib/prisma';
import HrOverviewClient from './HrOverviewClient';

export const dynamic = 'force-dynamic';

export default async function HrOverviewPage() {
  const [employees, attendances, leaves, budgets, requisitions, payrollRuns] = await Promise.all([
    prisma.employeePayroll.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.attendanceRecord.findMany({ include: { employee: true }, orderBy: { attendDate: 'desc' } }),
    prisma.leaveApplication.findMany({ include: { employee: true }, orderBy: { createdAt: 'desc' } }),
    prisma.manpowerBudget.findMany({ orderBy: { department: 'asc' } }),
    prisma.manpowerRequisition.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.payrollRun.findMany({ orderBy: { monthKey: 'desc' } }),
  ]);

  const deptCounts = new Map<string, { count: number; salary: number }>();
  for (const e of employees) {
    const cur = deptCounts.get(e.department) || { count: 0, salary: 0 };
    cur.count += 1;
    cur.salary += e.grossSalary;
    deptCounts.set(e.department, cur);
  }

  return (
    <HrOverviewClient
      totalEmployees={employees.length}
      activeEmployees={employees.filter((e) => e.status === 'Active').length}
      staffCount={employees.filter((e) => e.category === 'Staff').length}
      workerCount={employees.filter((e) => e.category !== 'Staff').length}
      monthlyGross={employees.reduce((s, e) => s + e.grossSalary, 0)}
      presentCount={attendances.filter((a) => a.status === 'P').length}
      lateCount={attendances.filter((a) => a.status === 'L').length}
      absentCount={attendances.filter((a) => a.status === 'A').length}
      totalOtHours={attendances.reduce((s, a) => s + a.overtimeHours, 0)}
      pendingLeaves={leaves.filter((l) => l.status === 'Pending').length}
      totalBudget={budgets.reduce((s, b) => s + b.budgetManpower, 0)}
      totalExisting={budgets.reduce((s, b) => s + b.existingManpower, 0)}
      pendingReqs={requisitions.filter((r) => r.status === 'Pending').length}
      latestPayrollMonth={payrollRuns[0]?.monthKey || 'None'}
      deptSummary={Array.from(deptCounts.entries()).map(([department, info]) => ({
        department,
        count: info.count,
        salary: info.salary,
      }))}
    />
  );
}
