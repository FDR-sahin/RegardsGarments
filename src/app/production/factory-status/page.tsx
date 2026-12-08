import { prisma } from '@/lib/prisma';
import FactoryStatusClient from '@/components/FactoryStatusClient';

export const dynamic = 'force-dynamic';

export default async function FactoryStatusPage() {
  const [purchaseOrders, linesCount, sewingTargets, finishingTargets] = await Promise.all([
    prisma.purchaseOrder.findMany({
      include: { buyer: true, style: true },
      take: 10,
    }),
    prisma.productionLine.count(),
    prisma.dailySewingTarget.findMany({ include: { hourlyOutputs: true } }),
    prisma.dailyFinishingTarget.findMany({ include: { allocations: true, hourlyOutputs: true } }),
  ]);

  const sewingTarget = sewingTargets.reduce((s, t) => s + t.totalDailyTarget, 0);
  const sewingOutput = sewingTargets.reduce(
    (s, t) => s + t.hourlyOutputs.reduce((h, o) => h + o.actualOutput, 0),
    0
  );
  const sewingOperators = sewingTargets.reduce((s, t) => s + t.operatorsCount, 0);
  const sewingHelpers = sewingTargets.reduce((s, t) => s + t.helpersCount, 0);

  const finishingTarget = finishingTargets.reduce(
    (s, ft) => s + ft.allocations.reduce((a, x) => a + x.dayTarget, 0),
    0
  );
  const finishingPacked = finishingTargets.reduce(
    (s, ft) => s + ft.hourlyOutputs.reduce((h, o) => h + o.actualPacked, 0),
    0
  );

  return (
    <FactoryStatusClient
      purchaseOrders={purchaseOrders.map((po) => ({
        id: po.id,
        poNo: po.poNo,
        buyerName: po.buyer.name,
        styleNo: po.style.styleNo,
        orderQty: po.orderQty,
        unitPrice: po.unitPrice,
        targetCm: po.style.targetCm,
        smv: po.style.smv,
      }))}
      linesCount={linesCount}
      finishingPacked={finishingPacked}
      finishingTarget={finishingTarget}
      sewingOutput={sewingOutput}
      sewingTarget={sewingTarget}
      sewingOperators={sewingOperators}
      sewingHelpers={sewingHelpers}
    />
  );
}
