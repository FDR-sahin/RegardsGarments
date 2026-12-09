/** @jest-environment node */
import { answerFromErpDatabase } from '@/lib/erp-assistant';
import { parseErpQuery } from '@/lib/erp-nlu';

describe('RegardsGarmentsERP NLU & Database Assistant', () => {
  test('1. Handles typos & indirect supplier queries cleanly (not conflated with buyers)', async () => {
    const res = await answerFromErpDatabase('kotoghula supplyer ase?');
    expect(res.outOfScope).toBeFalsy();
    expect(res.answer).toMatch(/0 ta Supplier/i);
    expect(res.sources).toContain('WorkOrder');
  });

  test('2. Multi-turn buyer name -> follow-up "tader gmail ghula dao" returns all buyer emails', async () => {
    const turn1 = await answerFromErpDatabase('buyer der name ki ki ase?');
    expect(turn1.answer).toContain('4 ta Buyer');
    expect(turn1.context?.topic).toBe('buyers');

    const turn2 = await answerFromErpDatabase('tader gmail ghula dao', turn1.context);
    expect(turn2.outOfScope).toBeFalsy();
    expect(turn2.answer).toContain('purchasing@aurora.fr');
    expect(turn2.answer).toContain('production@zenithapparel.it');
    expect(turn2.answer).toContain('orders@vanguardfashion.de');
    expect(turn2.answer).toContain('info@summitwear.es');
    expect(turn2.rows?.length).toBe(4);
  });

  test('3. One-shot buyer names + gmails in same sentence', async () => {
    const res = await answerFromErpDatabase('client ba buyer der name r pase tader gmail dao');
    expect(res.answer).toContain('purchasing@aurora.fr');
    expect(res.rows?.length).toBe(4);
  });

  test('4. Bengali Unicode queries work natively', async () => {
    const res = await answerFromErpDatabase('বায়ারদের ইমেইল দাও');
    expect(res.outOfScope).toBeFalsy();
    expect(res.answer).toContain('purchasing@aurora.fr');
  });

  test('5. Partial buyer name + cross-entity follow-up ("AURORA er order koyta?" / "tar gmail?")', async () => {
    const res1 = await answerFromErpDatabase('aurora er details dao');
    expect(res1.answer).toContain('AURORA TEXTILES');
    expect(res1.context?.topic).toBe('buyer');

    const res2 = await answerFromErpDatabase('tar order koyta?', res1.context);
    expect(res2.answer).toContain('PO-2026-00412');

    const res3 = await answerFromErpDatabase('tar gmail ki?', res1.context);
    expect(res3.answer).toContain('purchasing@aurora.fr');
  });

  test('6. Department filter + scoped follow-up ("sewing department e ke ke?" -> "tader salary koto?")', async () => {
    const res1 = await answerFromErpDatabase('sewing department e ke ke kaj kore?');
    expect(res1.rows?.length).toBe(2);
    expect(res1.context?.entityIds?.length).toBe(2);

    const res2 = await answerFromErpDatabase('tader salary koto?', res1.context);
    expect(res2.rows?.length).toBe(2);
    expect(res2.answer).toContain('48,500');
  });

  test('7. Numeric threshold & max salary ranking ("20k er beshi salary kar?" / "kar salary sabcheye beshi?")', async () => {
    const gtRes = await answerFromErpDatabase('20k er beshi salary kar?');
    expect(gtRes.rows?.length).toBe(1);
    expect(gtRes.rows?.[0].title).toContain('Md. Nazrul Islam');

    const maxRes = await answerFromErpDatabase('kar salary sabcheye beshi?');
    expect(maxRes.answer).toContain('Md. Nazrul Islam');
    expect(maxRes.answer).toContain('32,000');
  });

  test('8. Indirect attendance, leave, manpower & approval queries', async () => {
    const absentRes = await answerFromErpDatabase('ke ajke office e aseni?');
    expect(absentRes.answer).toContain('Abdul Karim');

    const leaveRes = await answerFromErpDatabase('kader chuti baki ase approve howar?');
    expect(leaveRes.answer).toContain('1 ta Pending Leave');

    const manpowerRes = await answerFromErpDatabase('koto jon lok lagbe?');
    expect(manpowerRes.answer).toContain('Shortfall/Vacancy: **6**');

    const approvalRes = await answerFromErpDatabase('leave ke approve kore?');
    expect(approvalRes.rows?.some((r) => r.title.includes('Floor Leave Approval'))).toBe(true);
  });

  test('9. PO fabric consumption & breakdown calculation', async () => {
    const bomRes = await answerFromErpDatabase('PO-2026-00412 er fabric koto kg lagbe?');
    expect(bomRes.answer).toContain('PO-2026-00412');
    expect(bomRes.rows?.[0].subtitle).toContain('Kg');
  });

  test('10. Fuzzy typo correction in NLU parser', () => {
    const p1 = parseErpQuery('atendens ar selary dekhaw');
    expect(p1.domains.map((d) => d.domain)).toContain('attendance');
    expect(p1.domains.map((d) => d.domain)).toContain('salary');

    const p2 = parseErpQuery('kon buyer er gmail nai?');
    expect(p2.missingFilter).toBe(true);
    expect(p2.fields.has('email')).toBe(true);
  });

  test('11. Out-of-scope guard still rejects unrelated questions cleanly', async () => {
    const res = await answerFromErpDatabase('Ajke Dhaka weather kemon?');
    expect(res.outOfScope).toBe(true);
  });
});
