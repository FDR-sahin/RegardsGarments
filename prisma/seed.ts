import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding RegardsGarmentsERP Postgres database...');

  // 1. Buyers
  const buyers = [
    { code: 'AURORA TEXTILES', name: 'AURORA TEXTILES', country: 'France', contactPerson: 'Pierre Dubois', email: 'purchasing@aurora.fr' },
    { code: 'ZENITH APPAREL', name: 'ZENITH APPAREL CO.', country: 'Italy', contactPerson: 'Marco Rossi', email: 'production@zenithapparel.it' },
    { code: 'CNA', name: 'VANGUARD FASHION LTD.', country: 'Germany', contactPerson: 'Hans Weber', email: 'orders@vanguardfashion.de' },
    { code: 'SUMMIT WEAR', name: 'SUMMIT WEAR INC.', country: 'Spain', contactPerson: 'Sofia Gomez', email: 'info@summitwear.es' },
  ];

  for (const b of buyers) {
    await prisma.buyer.upsert({
      where: { code: b.code },
      update: {},
      create: b,
    });
  }

  const buyerAurora = await prisma.buyer.findUnique({ where: { code: 'AURORA TEXTILES' } });
  const buyerZenith = await prisma.buyer.findUnique({ where: { code: 'ZENITH APPAREL' } });

  // 1b. Buyer Brands
  if ((await prisma.buyerBrand.count()) === 0 && buyerAurora && buyerZenith) {
    await prisma.buyerBrand.createMany({
      data: [
        { buyerId: buyerAurora.id, name: 'Aurora Basic Collection', remarks: 'Essential knitwear basics' },
        { buyerId: buyerZenith.id, name: 'Nordic Winter Tech', remarks: 'Heavy fleece & outerwear' },
        { buyerId: buyerAurora.id, name: 'Pacific Casuals', remarks: 'Menswear polo & woven casual' },
      ],
    });
  }

  // 2. Product Types
  const productTypes = [
    { name: 'Basic T-Shirt', category: 'Knit' },
    { name: 'Polo Shirt', category: 'Knit' },
    { name: 'Drop Shoulder T-Shirt', category: 'Knit' },
    { name: 'Hoodie / Sweatshirt', category: 'Knit' },
    { name: 'Jogger Pant', category: 'Knit' },
    { name: 'Long Sleeve Sweater', category: 'Sweater' },
  ];

  for (const pt of productTypes) {
    await prisma.productType.upsert({
      where: { name: pt.name },
      update: {},
      create: pt,
    });
  }

  // 3. Seasons
  const seasons = [
    { name: 'Summer 2026', code: 'SS26' },
    { name: 'Winter 2026', code: 'AW26' },
    { name: 'Spring 2027', code: 'SP27' },
  ];

  for (const s of seasons) {
    await prisma.season.upsert({
      where: { name: s.name },
      update: {},
      create: s,
    });
  }

  // 4. Garment Parts (11 Anatomical Panels)
  const gmtParts = [
    { name: 'BODY', useArea: 'Body', sortingOrder: 1, considerAsRib: false },
    { name: 'NECK RIB', useArea: 'Trims', sortingOrder: 2, considerAsRib: true },
    { name: 'COLLAR', useArea: 'Trims', sortingOrder: 3, considerAsRib: true },
    { name: 'CUFF', useArea: 'Trims', sortingOrder: 4, considerAsRib: true },
    { name: 'CUFF+BOTTOM', useArea: 'Trims', sortingOrder: 5, considerAsRib: true },
    { name: 'BACK TAPE', useArea: 'Binding', sortingOrder: 6, considerAsRib: false },
    { name: 'HOOD LINING', useArea: 'Body', sortingOrder: 7, considerAsRib: false },
    { name: 'BODY-TOP', useArea: 'Body', sortingOrder: 8, considerAsRib: false },
    { name: 'BODY-BOTTOM', useArea: 'Body', sortingOrder: 9, considerAsRib: false },
    { name: 'FRONT+BACK PART', useArea: 'Body', sortingOrder: 10, considerAsRib: false },
    { name: 'BODY+NECK BINDING', useArea: 'Binding', sortingOrder: 11, considerAsRib: false },
  ];

  for (const gp of gmtParts) {
    await prisma.garmentPart.upsert({
      where: { name: gp.name },
      update: {},
      create: gp,
    });
  }

  // 5. Job Serial Format (idempotent)
  if ((await prisma.jobSerialFormat.count()) === 0) {
    await prisma.jobSerialFormat.create({
      data: {
        company: 'Regards Fashion Ltd.',
        pattern1: 'YY',
        pattern2: 'Buyer',
        pattern3: '0001',
        separator: '-',
        sameForPo: true,
      },
    });
  }

  // 6. Production Lines
  const lines = [
    { factoryName: 'Regards Fashion Ltd.', floorName: 'Floor-01', lineNumber: 'Line-01' },
    { factoryName: 'Regards Fashion Ltd.', floorName: 'Floor-01', lineNumber: 'Line-02' },
    { factoryName: 'Regards Fashion Ltd.', floorName: 'Floor-02', lineNumber: 'Line-03' },
    { factoryName: 'Regards Fashion Ltd.', floorName: 'Floor-02', lineNumber: 'Line-04' },
  ];

  for (const l of lines) {
    await prisma.productionLine.upsert({
      where: {
        factoryName_floorName_lineNumber: {
          factoryName: l.factoryName,
          floorName: l.floorName,
          lineNumber: l.lineNumber,
        },
      },
      update: {},
      create: l,
    });
  }

  // 7. Sample Style & Purchase Order
  if (buyerAurora) {
    const style = await prisma.style.upsert({
      where: {
        buyerId_styleNo: {
          buyerId: buyerAurora.id,
          styleNo: 'PU0481UOAY17',
        },
      },
      update: {},
      create: {
        buyerId: buyerAurora.id,
        styleNo: 'PU0481UOAY17',
        description: 'MEN BASIC ROUND NECK T-SHIRT 100% COTTON',
        productType: 'Basic T-Shirt',
        season: 'Summer 2026',
        department: 'Men',
        smv: 6.5,
        fobPrice: 3.45,
        targetCm: 0.85,
        currency: 'USD',
      },
    });

    if ((await prisma.styleFabricBom.count({ where: { styleId: style.id } })) === 0) {
      await prisma.styleFabricBom.create({
        data: {
          styleId: style.id,
          gmtPartName: 'BODY',
          fabricStructure: 'Single Jersey',
          yarnCount: '30/1 Ne Carded',
          gsm: 160,
          composition: '100% Cotton',
          dyeingType: 'Piece Dye',
          consumptionPerDzn: 2.45,
          wastagePct: 5.0,
        },
      });
    }

    const po = await prisma.purchaseOrder.upsert({
      where: {
        poNo_styleId: {
          poNo: 'PO-2026-00412',
          styleId: style.id,
        },
      },
      update: {},
      create: {
        buyerId: buyerAurora.id,
        styleId: style.id,
        poNo: 'PO-2026-00412',
        jobNo: '26-AU-0001',
        orderDate: new Date('2026-11-01'),
        shipmentDate: new Date('2026-12-15'),
        orderQty: 25000,
        unitPrice: 3.45,
        excessCutPct: 3.0,
        status: 'Confirmed',
      },
    });

    if ((await prisma.poBreakdown.count({ where: { poId: po.id } })) === 0) {
      const sizes = ['S', 'M', 'L', 'XL', 'XXL'];
      const colors = ['NAVY BLUE', 'WHITE', 'HEATHER GREY'];
      for (const c of colors) {
        for (const s of sizes) {
          await prisma.poBreakdown.create({
            data: {
              poId: po.id,
              colorName: c,
              colorCode: c === 'NAVY BLUE' ? '#000080' : c === 'WHITE' ? '#FFFFFF' : '#808080',
              sizeLabel: s,
              quantity: Math.floor(25000 / (colors.length * sizes.length)),
            },
          });
        }
      }
    }
  }

  // 8. Employees & Payroll Master
  const employeesData = [
    {
      empCode: 'EMP-00101',
      empName: 'Md. Nazrul Islam',
      designation: 'Floor In-charge',
      department: 'Sewing',
      section: 'Sewing Floor',
      category: 'Staff',
      floorName: 'Floor-01',
      lineNumber: 'Line-01',
      grossSalary: 32000,
      dateOfJoining: new Date('2022-01-15'),
      proximityCard: 'CRD-88210',
      payMode: 'Bank Transfer (DBBL)',
      phone: '+880 1711 111111',
      status: 'Active',
    },
    {
      empCode: 'EMP-00102',
      empName: 'Md. Al-Amin',
      designation: 'Senior Sewing Operator',
      department: 'Sewing',
      section: 'Line-01',
      category: 'Worker',
      floorName: 'Floor-01',
      lineNumber: 'Line-01',
      grossSalary: 16500,
      dateOfJoining: new Date('2023-05-01'),
      proximityCard: 'CRD-88214',
      payMode: 'bKash / Mobile',
      phone: '+880 1722 222222',
      status: 'Active',
    },
    {
      empCode: 'EMP-00105',
      empName: 'Nasima Akter',
      designation: 'Quality Inspector',
      department: 'Finishing',
      section: 'Packing Line',
      category: 'Worker',
      floorName: 'Floor-01',
      lineNumber: 'Line-01',
      grossSalary: 18000,
      dateOfJoining: new Date('2023-08-10'),
      proximityCard: 'CRD-88220',
      payMode: 'Bank Transfer (DBBL)',
      phone: '+880 1733 333333',
      status: 'Active',
    },
    {
      empCode: 'EMP-00108',
      empName: 'Abdul Karim',
      designation: 'Cutter Helper',
      department: 'Cutting',
      section: 'Spreading Table',
      category: 'Worker',
      floorName: 'Floor-01',
      lineNumber: 'Table-01',
      grossSalary: 14500,
      dateOfJoining: new Date('2024-02-01'),
      proximityCard: 'CRD-88231',
      payMode: 'Cash',
      phone: '+880 1744 444444',
      status: 'Active',
    },
  ];

  for (const emp of employeesData) {
    await prisma.employeePayroll.upsert({
      where: { empCode: emp.empCode },
      update: {},
      create: emp,
    });
  }

  // 9. Attendance Records
  const allEmps = await prisma.employeePayroll.findMany();
  const attendDate = new Date('2026-11-27T00:00:00Z');
  for (const emp of allEmps) {
    const isLate = emp.empCode === 'EMP-00102';
    const isAbsent = emp.empCode === 'EMP-00108';
    await prisma.attendanceRecord.upsert({
      where: {
        empCode_attendDate: {
          empCode: emp.empCode,
          attendDate,
        },
      },
      update: {},
      create: {
        empId: emp.id,
        empCode: emp.empCode,
        attendDate,
        inTime: isAbsent ? '-' : isLate ? '08:15 AM' : '07:56 AM',
        outTime: isAbsent ? '-' : isLate ? '07:00 PM' : '05:00 PM',
        lateMinutes: isLate ? 15 : 0,
        workingHours: isAbsent ? 0 : 8.0,
        overtimeHours: isLate ? 2.5 : emp.empCode === 'EMP-00101' ? 1.5 : 0,
        earlyOut: false,
        status: isAbsent ? 'A' : isLate ? 'L' : 'P',
        shiftName: 'General 8H',
      },
    });
  }

  // 10. Leave Applications
  if ((await prisma.leaveApplication.count()) === 0) {
    const alAmin = allEmps.find((e) => e.empCode === 'EMP-00102');
    const nasima = allEmps.find((e) => e.empCode === 'EMP-00105');
    if (alAmin) {
      await prisma.leaveApplication.create({
        data: {
          empId: alAmin.id,
          empCode: alAmin.empCode,
          leaveType: 'Casual Leave (CL)',
          startDate: new Date('2026-11-28'),
          endDate: new Date('2026-11-29'),
          totalDays: 2,
          reason: 'Family urgent medical emergency',
          status: 'Pending',
          currentLevel: 2,
          finalApproved: false,
          appliedBy: 'Self',
        },
      });
    }
    if (nasima) {
      await prisma.leaveApplication.create({
        data: {
          empId: nasima.id,
          empCode: nasima.empCode,
          leaveType: 'Earned Leave (EL)',
          startDate: new Date('2026-12-01'),
          endDate: new Date('2026-12-05'),
          totalDays: 5,
          reason: 'Annual earned leave encashment / travel',
          status: 'Approved',
          currentLevel: 1,
          finalApproved: true,
          appliedBy: 'Proxy Line Supervisor',
        },
      });
    }
  }

  // 11. Manpower Budget Lock
  const budgets = [
    { unit: 'Regards Fashion Ltd.', empCategory: 'Worker', department: 'Sewing', section: 'Sewing Line', lineNumber: 'Line-01', designationGroup: 'Sewing Operator', existingManpower: 48, budgetManpower: 50 },
    { unit: 'Regards Fashion Ltd.', empCategory: 'Worker', department: 'Cutting', section: 'Spreading Table', lineNumber: 'Table-01', designationGroup: 'Cutter Man', existingManpower: 12, budgetManpower: 12 },
    { unit: 'Regards Fashion Ltd.', empCategory: 'Worker', department: 'Finishing', section: 'Iron & Poly', lineNumber: 'Finishing Line-01', designationGroup: 'Iron Man', existingManpower: 16, budgetManpower: 18 },
    { unit: 'Regards Fashion Ltd.', empCategory: 'Staff', department: 'Merchandising', section: 'Knit Team', lineNumber: '-', designationGroup: 'Merchandiser', existingManpower: 6, budgetManpower: 8 },
  ];

  for (const b of budgets) {
    await prisma.manpowerBudget.upsert({
      where: {
        unit_department_section_designationGroup: {
          unit: b.unit,
          department: b.department,
          section: b.section,
          designationGroup: b.designationGroup,
        },
      },
      update: {},
      create: b,
    });
  }

  // 12. Manpower Requisitions
  if ((await prisma.manpowerRequisition.count()) === 0) {
    await prisma.manpowerRequisition.createMany({
      data: [
        {
          requisitionNo: 'RFL-MPREQ-0000001',
          unit: 'Regards Fashion Ltd.',
          department: 'Sewing',
          section: 'Line-01',
          lineNumber: 'Line-01',
          existingCount: 48,
          budgetCount: 50,
          requiredCount: 2,
          status: 'Approved',
          remarks: 'Urgent replenishment for Line-01 bottleneck',
        },
        {
          requisitionNo: 'RFL-MPREQ-0000002',
          unit: 'Regards Fashion Ltd.',
          department: 'Finishing',
          section: 'Iron & Poly',
          lineNumber: 'Finishing Line-01',
          existingCount: 16,
          budgetCount: 18,
          requiredCount: 2,
          status: 'Pending',
          remarks: 'Peak shipment carton packing requirement',
        },
      ],
    });
  }

  // 13. Multi-Level Approval Groups
  if ((await prisma.approvalGroup.count()) === 0) {
    await prisma.approvalGroup.create({
      data: {
        groupName: 'Floor Leave Approval Hierarchy',
        factoryName: 'Regards Fashion Ltd.',
        approvalType: 'Leave Application',
        levelsCount: 2,
        members: {
          create: [
            { levelNumber: 2, username: 'PRODUCTION', userRole: 'Floor Line In-charge (Reviewer)' },
            { levelNumber: 1, username: 'SUPERADMIN', userRole: 'Factory GM / Super Admin (Final Approver)' },
          ],
        },
      },
    });
    await prisma.approvalGroup.create({
      data: {
        groupName: 'Manpower Requisition Workflow',
        factoryName: 'Regards Fashion Ltd.',
        approvalType: 'Manpower Requisition',
        levelsCount: 3,
        members: {
          create: [
            { levelNumber: 3, username: 'PLANNER', userRole: 'Department Head (Recommendation)' },
            { levelNumber: 2, username: 'HRADMIN', userRole: 'HR & Payroll Controller (Budget Verify)' },
            { levelNumber: 1, username: 'SUPERADMIN', userRole: 'Managing Director (Final Budget Lock)' },
          ],
        },
      },
    });
  }

  // 14. Daily Finishing Target
  if ((await prisma.dailyFinishingTarget.count()) === 0) {
    await prisma.dailyFinishingTarget.create({
      data: {
        factoryName: 'Regards Fashion Ltd.',
        floorName: 'Floor-01',
        lineNo: 'Line-01',
        targetDate: new Date('2026-11-27T08:00:00Z'),
        targetHour: 8.0,
        targetEfficiencyPct: 85.0,
        qualityManCount: 2,
        ironManCount: 4,
        suckerManCount: 2,
        polyManCount: 4,
        packingManCount: 4,
        remarks: 'Standard export finishing plan',
        allocations: {
          create: [
            {
              buyerName: 'AURORA TEXTILES',
              styleNo: 'PU0481UOAY17',
              poNo: 'PO-2026-00412',
              orderQty: 25000,
              dayTarget: 1600,
              targetPerHour: 200,
              requiredHour: 8.0,
              efficiencyPct: 85,
              remarks: 'Standard poly pack carton ratio 24 pcs',
            },
          ],
        },
      },
    });
  }

  // 15. Accounting Chart of Accounts, Vouchers & Export L/C
  const accountHeads = [
    { code: '1001', name: 'Petty Cash (Factory Floor)', accountType: 'Asset', subGroup: 'Cash & Bank', openingBalance: 250000 },
    { code: '1002', name: 'DBBL Corporate Bank A/C', accountType: 'Asset', subGroup: 'Cash & Bank', openingBalance: 4850000 },
    { code: '1101', name: 'Buyer Export Receivable (L/C)', accountType: 'Asset', subGroup: 'Receivable', openingBalance: 1200000 },
    { code: '2001', name: 'Fabric & Trims Supplier Payable', accountType: 'Liability', subGroup: 'Payable', openingBalance: 650000 },
    { code: '2002', name: 'Accrued Salary & Wages Payable', accountType: 'Liability', subGroup: 'Payable', openingBalance: 0 },
    { code: '4001', name: 'Garments Export Sales (FOB)', accountType: 'Income', subGroup: 'Export Revenue', openingBalance: 0 },
    { code: '5001', name: 'Yarn, Fabric & Dyeing Cost (COGS)', accountType: 'Expense', subGroup: 'COGS - Fabric & Trims', openingBalance: 0 },
    { code: '5002', name: 'Trims & Accessories Cost (COGS)', accountType: 'Expense', subGroup: 'COGS - Fabric & Trims', openingBalance: 0 },
    { code: '5101', name: 'Factory Salaries, Wages & OT', accountType: 'Expense', subGroup: 'Payroll & Wages', openingBalance: 0 },
    { code: '5201', name: 'Factory Electricity, Gas & Boiler', accountType: 'Expense', subGroup: 'Factory Overhead', openingBalance: 0 },
  ];

  for (const acc of accountHeads) {
    await prisma.accountHead.upsert({
      where: { code: acc.code },
      update: {},
      create: acc,
    });
  }

  if ((await prisma.accountingVoucher.count()) === 0) {
    const accSales = await prisma.accountHead.findUnique({ where: { code: '4001' } });
    const accFabric = await prisma.accountHead.findUnique({ where: { code: '5001' } });
    const accUtility = await prisma.accountHead.findUnique({ where: { code: '5201' } });
    if (accSales && accFabric && accUtility) {
      await prisma.accountingVoucher.createMany({
        data: [
          {
            voucherNo: 'RV-2026-0001',
            voucherType: 'Receipt',
            voucherDate: new Date('2026-11-20T10:00:00Z'),
            accountId: accSales.id,
            contraAccount: 'DBBL Corporate Bank A/C',
            partyType: 'Buyer',
            partyName: 'AURORA TEXTILES',
            referenceNo: 'LC-AU-2026-881',
            amount: 3450000,
            drCr: 'Credit',
            narration: 'Advance L/C export realization against PO-2026-00412 (40%)',
            status: 'Posted',
          },
          {
            voucherNo: 'PV-2026-0001',
            voucherType: 'Payment',
            voucherDate: new Date('2026-11-22T14:30:00Z'),
            accountId: accFabric.id,
            contraAccount: 'DBBL Corporate Bank A/C',
            partyType: 'Supplier',
            partyName: 'Square Knit & Dyeing Ltd.',
            referenceNo: 'PO-2026-00412',
            amount: 1420000,
            drCr: 'Debit',
            narration: 'Single Jersey 160 GSM grey & dyeing bill payment',
            status: 'Posted',
          },
          {
            voucherNo: 'PV-2026-0002',
            voucherType: 'Payment',
            voucherDate: new Date('2026-11-25T11:15:00Z'),
            accountId: accUtility.id,
            contraAccount: 'Petty Cash (Factory Floor)',
            partyType: 'Utility',
            partyName: 'DESCO & Titas Gas',
            referenceNo: 'UTIL-NOV-26',
            amount: 185000,
            drCr: 'Debit',
            narration: 'November factory power & boiler gas utility settlement',
            status: 'Posted',
          },
        ],
      });
    }
  }

  if ((await prisma.exportLcInvoice.count()) === 0) {
    await prisma.exportLcInvoice.create({
      data: {
        lcNo: 'LC-AU-2026-881',
        invoiceNo: 'EXP-INV-2026-0412',
        buyerName: 'AURORA TEXTILES',
        poNo: 'PO-2026-00412',
        lcValue: 86250,
        realizedAmount: 34500,
        issueDate: new Date('2026-11-05T00:00:00Z'),
        maturityDate: new Date('2026-12-25T00:00:00Z'),
        bankName: 'Dutch-Bangla Bank PLC',
        status: 'Partial',
      },
    });
  }

  // 16. Monthly Payroll Run Seed (2026-11)
  if ((await prisma.payrollRun.count()) === 0) {
    for (const emp of allEmps) {
      const gross = emp.grossSalary;
      const medicalAllow = 750;
      const conveyanceAllow = 450;
      const foodAllow = 1250;
      const basicSalary = Math.round((gross - (medicalAllow + conveyanceAllow + foodAllow)) / 1.5);
      const houseRent = Math.round(basicSalary * 0.5);
      const isLate = emp.empCode === 'EMP-00102';
      const isAbsent = emp.empCode === 'EMP-00108';
      const otHours = isLate ? 2.5 : emp.empCode === 'EMP-00101' ? 1.5 : 0;
      const otAmount = Math.round((basicSalary / 208) * 2 * otHours);
      const absentDays = isAbsent ? 1 : 0;
      const lateDays = isLate ? 1 : 0;
      const absentDeduction = Math.round((basicSalary / 30) * absentDays);
      const attendanceBonus = absentDays === 0 && lateDays === 0 ? 1000 : 0;
      const netPayable = gross + otAmount + attendanceBonus - absentDeduction;

      await prisma.payrollRun.create({
        data: {
          monthKey: '2026-11',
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
          presentDays: 26 - absentDays,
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
  }

  // 17. AI Agent Automation Rules
  const automationRules = [
    {
      code: 'AUTO_MORNING_BRIEFING',
      name: 'Daily Morning Executive Briefing',
      description: 'Greets logged-in users with pending leave approvals, L/C dues, active POs, and cash balance.',
      triggerType: 'DailyBriefing',
      isEnabled: true,
    },
    {
      code: 'AUTO_SHIPMENT_WATCHDOG',
      name: 'PO Shipment & Delivery Watchdog',
      description: 'Monitors Purchase Orders with upcoming or overdue shipment deadlines within 7 days.',
      triggerType: 'Schedule',
      isEnabled: true,
    },
    {
      code: 'AUTO_LC_MATURITY_ALERT',
      name: 'Export L/C Maturity & Receivable Alert',
      description: 'Flags unrealized Export L/Cs nearing bank maturity date so finance can follow up.',
      triggerType: 'Schedule',
      isEnabled: true,
    },
    {
      code: 'AUTO_ABSENT_LEAVE_MONITOR',
      name: 'Attendance Absent & Leave Queue Monitor',
      description: 'Tracks absent employees, overtime spikes, and pending multi-tier leave approvals.',
      triggerType: 'Event',
      isEnabled: true,
    },
    {
      code: 'AUTO_PAYROLL_ACCOUNTING_SYNC',
      name: 'Payroll & L/C Auto-Voucher Sync',
      description: 'Automatically posts Accounting Payment/Receipt vouchers whenever salary runs or L/Cs settle.',
      triggerType: 'Event',
      isEnabled: true,
    },
  ];

  for (const rule of automationRules) {
    await prisma.automationRule.upsert({
      where: { code: rule.code },
      update: {},
      create: rule,
    });
  }

  // 14. Seed Default Hashed User Accounts (salted scrypt hashes)
  const seedAccounts = [
    {
      username: 'SUPERADMIN',
      name: 'MD. NAIMUR RAHMAN',
      email: 'superadmin@regardsgarments.com',
      password: process.env.SUPERADMIN_PASSWORD || 'Super@2026',
      role: 'SUPERADMIN',
    },
    {
      username: 'REGARDSTECH',
      name: 'REGARDS TECH',
      email: 'merchandiser@regardsgarments.com',
      password: process.env.MERCHANDISER_PASSWORD || 'Merch@2026',
      role: 'MERCHANDISER',
    },
    {
      username: 'PLANNER',
      name: 'KAMAL HOSSAIN',
      email: 'planner@regardsgarments.com',
      password: process.env.PLANNER_PASSWORD || 'Plan@2026',
      role: 'PLANNER',
    },
    {
      username: 'PRODUCTION',
      name: 'RAFIQUL ISLAM',
      email: 'production@regardsgarments.com',
      password: process.env.PRODUCTION_PASSWORD || 'Prod@2026',
      role: 'PRODUCTION',
    },
    {
      username: 'HRADMIN',
      name: 'TARIQUL HASAN',
      email: 'hr@regardsgarments.com',
      password: process.env.HRADMIN_PASSWORD || 'Hr@2026',
      role: 'HR_ADMIN',
    },
    {
      username: 'ACCOUNTS',
      name: 'FARHANA RAHMAN',
      email: 'accounts@regardsgarments.com',
      password: process.env.ACCOUNTS_PASSWORD || 'Acc@2026',
      role: 'ACCOUNTANT',
    },
  ];

  for (const acct of seedAccounts) {
    await prisma.userAccount.upsert({
      where: { username: acct.username },
      update: {},
      create: {
        username: acct.username,
        name: acct.name,
        email: acct.email,
        passwordHash: hashPassword(acct.password),
        role: acct.role,
        factory: 'Regards Fashion Ltd.',
        isActive: true,
      },
    });
  }

  console.log('Seed completed successfully across all ERP & HRMS tables.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
