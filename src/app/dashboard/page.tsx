import { prisma } from '@/lib/prisma';
import DashboardClient from '@/components/DashboardClient';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const [buyersCount, stylesCount, poCount, pos] = await Promise.all([
    prisma.buyer.count(),
    prisma.style.count(),
    prisma.purchaseOrder.count(),
    prisma.purchaseOrder.findMany({
      include: { buyer: true, style: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const serializedPos = pos.map((po) => ({
    id: po.id,
    poNo: po.poNo,
    orderDate: po.orderDate.toISOString(),
    shipmentDate: po.shipmentDate.toISOString(),
    orderQty: po.orderQty,
    unitPrice: po.unitPrice,
    status: po.status,
    buyerName: po.buyer.name,
    styleNo: po.style.styleNo,
    productType: po.style.productType,
    targetCm: po.style.targetCm,
    smv: po.style.smv,
  }));

  return (
    <DashboardClient
      buyersCount={buyersCount}
      stylesCount={stylesCount}
      poCount={poCount}
      pos={serializedPos}
    />
  );
}
