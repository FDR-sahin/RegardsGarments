import { prisma } from '@/lib/prisma';
import PoCombineClient from './PoCombineClient';

export default async function PoCombinePage() {
  const pos = await prisma.purchaseOrder.findMany({
    include: { buyer: true, style: true },
  });

  return <PoCombineClient initialPos={pos} />;
}
