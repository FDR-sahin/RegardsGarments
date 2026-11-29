import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Garments ERP initial master records...');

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

  // 4. Garment Parts (All 11 Reverse-Engineered Anatomical Parts)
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

  // 5. Job Serial Format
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

  // 7. Seed Sample Style & Purchase Order
  const buyerAurora = await prisma.buyer.findUnique({ where: { code: 'AURORA TEXTILES' } });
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

    // Fabric BOM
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

    // Purchase Order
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

    // Matrix breakdown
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

  console.log('Seed completed successfully with Buyers, Parts, Lines, and Sample Orders.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
