/** @jest-environment node */
import { answerFromErpDatabase } from '@/lib/erp-assistant';
import { parseErpQuery } from '@/lib/erp-nlu';
import { buildProactiveGreeting, planAgentAction, runEnabledAutomations } from '@/lib/erp-agent-actions';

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

  test('12. Accounting, Export L/C, and Monthly Salary Sheet queries work', async () => {
    const accRes = await answerFromErpDatabase('accounting summary ar voucher dekhaw');
    expect(accRes.outOfScope).toBeFalsy();
    expect(accRes.answer).toContain('Accounting Summary');
    expect(accRes.sources).toContain('AccountingVoucher');

    const lcRes = await answerFromErpDatabase('export lc koto takar baki?');
    expect(lcRes.answer).toContain('Export L/C Summary');

    const slipRes = await answerFromErpDatabase('monthly salary sheet koto?');
    expect(slipRes.answer).toContain('Salary Sheet');
    expect(slipRes.rows?.length).toBeGreaterThanOrEqual(4);
  });

  test('13. Proactive Agent Greeting greets user personally with live ERP metrics', async () => {
    const greet = await buildProactiveGreeting('MD. NAIMUR RAHMAN', 'SUPERADMIN');
    expect(greet.answer).toContain('Assalamu Alaikum');
    expect(greet.answer).toContain('MD. NAIMUR RAHMAN');
    expect(greet.metrics?.length).toBe(4);
  });

  test('14. AI Agent plans write commands with confirmation card & enforces RBAC security', async () => {
    // Authorized SUPERADMIN gets confirmation preview for leave approval
    const okPlan = await planAgentAction('Al-Amin er leave approve kore dao', 'SUPERADMIN', 'SUPERADMIN');
    expect(okPlan.handled).toBe(true);
    expect(okPlan.pendingAction?.actionType).toBe('APPROVE_LEAVE');
    expect(okPlan.pendingAction?.fields.some((f) => f.value.includes('Al-Amin'))).toBe(true);

    // Unauthorized PLANNER trying to disburse salary is blocked by RBAC!
    const blockedPlan = await planAgentAction('2026-11 masher salary disburse koro', 'PLANNER', 'PLANNER');
    expect(blockedPlan.handled).toBe(true);
    expect(blockedPlan.pendingAction).toBeUndefined();
    expect(blockedPlan.response?.answer).toContain('RBAC Blocked');

    // Authorized ACCOUNTANT gets confirmation preview for voucher posting
    const voucherPlan = await planAgentAction('DESCO utility bill 15000 taka payment voucher post koro', 'ACCOUNTS', 'ACCOUNTANT');
    expect(voucherPlan.handled).toBe(true);
    expect(voucherPlan.pendingAction?.actionType).toBe('POST_VOUCHER');
  });

  test('15. Automation Watchdog Scan checks enabled rules and generates live alerts', async () => {
    const scan = await runEnabledAutomations();
    expect(scan.rulesChecked).toBeGreaterThanOrEqual(5);
    expect(scan.alerts.length).toBeGreaterThan(0);
  });

  test('16. Continuous conversation: small-talk, help guide, and multi-turn slot filling work seamlessly', async () => {
    const reply1 = await answerFromErpDatabase('Alhamdulillah valo achi');
    expect(reply1.outOfScope).toBeFalsy();
    expect(reply1.answer).toContain('Alhamdulillah');

    const reply2 = await answerFromErpDatabase('ki ki korte paro? kisui bujtasi na');
    expect(reply2.outOfScope).toBeFalsy();
    expect(reply2.answer).toContain('Data Jante');
    expect(reply2.answer).toContain('Kaj Kore Dite');

    // Multi-turn partial command: "Notun buyer add koro" -> asks details -> user provides details -> confirm card!
    const step1 = await planAgentAction('Notun buyer add koro', 'SUPERADMIN', 'SUPERADMIN');
    expect(step1.handled).toBe(true);
    expect(step1.pendingAction).toBeUndefined();
    expect(step1.response?.context?.awaitingSlot?.actionType).toBe('CREATE_BUYER');

    const step2 = await planAgentAction('H&M Sweden, orders@hm.com', 'SUPERADMIN', 'SUPERADMIN', step1.response?.context);
    expect(step2.handled).toBe(true);
    expect(step2.pendingAction?.actionType).toBe('CREATE_BUYER');
    expect(step2.pendingAction?.fields.some((f) => f.value.includes('orders@hm.com'))).toBe(true);
  });

  test('17. Handles "amar buyer ghula dekhao", Bengali ASR variants, frustration phrase, slot escape, and buyer message reply', async () => {
    const banglishBuyers = await answerFromErpDatabase('amar buyer ghula dekhao');
    expect(banglishBuyers.outOfScope).toBeFalsy();
    expect(banglishBuyers.answer).toContain('4 ta Buyer');

    const bnBuyers = await answerFromErpDatabase('আমার বাইয়ার গুলো দেখাও');
    expect(bnBuyers.outOfScope).toBeFalsy();
    expect(bnBuyers.answer).toContain('4 ta Buyer');

    const frustration = await answerFromErpDatabase('আরে ভাই আমার কথা একটু বোঝেন');
    expect(frustration.outOfScope).toBeFalsy();
    expect(frustration.answer).toContain('Data Jante');

    // Escape hatch: even if awaitingSlot was active, asking "amar buyer ghula dekhao" escapes cleanly!
    const inSlot = await planAgentAction('Notun buyer add koro', 'MERCHANDISER', 'MERCHANDISER');
    const escaped = await planAgentAction('amar buyer ghula dekhao', 'MERCHANDISER', 'MERCHANDISER', inSlot.response?.context);
    expect(escaped.handled).toBe(false);

    // Buyer message / email reply command
    const msgPlan = await planAgentAction('AURORA ke order update message pathao', 'MERCHANDISER', 'MERCHANDISER');
    expect(msgPlan.handled).toBe(true);
    expect(msgPlan.pendingAction?.actionType).toBe('SEND_BUYER_MESSAGE');
    expect(msgPlan.pendingAction?.fields.some((f) => f.value.includes('purchasing@aurora.fr'))).toBe(true);
  });

  test('18. Handles Bangla ASR homophones ("সামি ডাটা ... আয়ার অ্যাড"), dummy buyer preset, and page-aware context', async () => {
    // Exact voice transcript from user's screenshot:
    // "আপনি একটা সামি ডাটা নিয়ে একটা আয়ার অ্যাড করে দিন"
    const asrDummyPlan = await planAgentAction(
      'আপনি একটা সামি ডাটা নিয়ে একটা আয়ার অ্যাড করে দিন',
      'SUPERADMIN',
      'SUPERADMIN',
      null,
      '/merchandising/buyers'
    );
    expect(asrDummyPlan.handled).toBe(true);
    expect(asrDummyPlan.pendingAction?.actionType).toBe('CREATE_BUYER');
    expect(asrDummyPlan.pendingAction?.title).toContain('Sample Data');
    expect(asrDummyPlan.pendingAction?.payload.code).toBeTruthy();

    // Even without "buyer" word, being on /merchandising/buyers + "ekta sample add koro" resolves to CREATE_BUYER
    const pageAwarePlan = await planAgentAction(
      'ekta sample add kore din',
      'SUPERADMIN',
      'SUPERADMIN',
      null,
      '/merchandising/buyers'
    );
    expect(pageAwarePlan.handled).toBe(true);
    expect(pageAwarePlan.pendingAction?.actionType).toBe('CREATE_BUYER');

    // Page-aware guidance on /merchandising/buyers replaces the repetitive generic fallback
    const pageGuidance = await answerFromErpDatabase('xyz unknown phrase', null, undefined, '/merchandising/buyers');
    expect(pageGuidance.answer).toContain('Buyer Setup');
    expect(pageGuidance.suggestions?.some((s) => s.includes('Dummy buyer'))).toBe(true);
  });
});
