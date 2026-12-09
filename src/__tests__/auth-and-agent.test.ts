import {
  createSignedSessionToken,
  verifySignedSessionToken,
  verifyUserCredentials,
} from '@/lib/auth';
import { planAgentAction } from '@/lib/erp-agent-actions';
import { buildGarmentsReportHtml } from '@/lib/erp-export';

describe('Authentication, Signed Session Security & Enhanced AI Agent', () => {
  test('1. Rejects unknown demo users and invalid passwords; verifies valid Super Admin & Staff logins', () => {
    expect(verifyUserCredentials('RANDOM_USER', '1234')).toBeNull();
    expect(verifyUserCredentials('SUPERADMIN', 'wrong-pass')).toBeNull();
    expect(verifyUserCredentials('SUPERADMIN', '')).toBeNull();

    const superUser = verifyUserCredentials('superadmin', 'Super@2026', 'Regards Fashion Ltd.');
    expect(superUser).not.toBeNull();
    expect(superUser?.role).toBe('SUPERADMIN');
    expect(superUser?.baseRole).toBe('SUPERADMIN');

    const merchUser = verifyUserCredentials('REGARDSTECH', 'Merch@2026');
    expect(merchUser).not.toBeNull();
    expect(merchUser?.role).toBe('MERCHANDISER');
    expect(merchUser?.baseRole).toBe('MERCHANDISER');
  });

  test('2. Signed session tokens validate intact payloads and reject forged/tampered tokens', () => {
    const token = createSignedSessionToken({
      username: 'REGARDSTECH',
      name: 'REGARDS TECH',
      role: 'MERCHANDISER',
      roleName: 'Production Merchandiser',
      baseRole: 'MERCHANDISER',
      factory: 'Regards Fashion Ltd.',
    });

    const parsed = verifySignedSessionToken(token);
    expect(parsed?.username).toBe('REGARDSTECH');
    expect(parsed?.baseRole).toBe('MERCHANDISER');

    // Attempt privilege escalation by swapping baseRole to SUPERADMIN in payload
    const [enc, sig] = token.split('.');
    const decoded = JSON.parse(Buffer.from(enc, 'base64url').toString('utf8'));
    decoded.role = 'SUPERADMIN';
    decoded.baseRole = 'SUPERADMIN';
    const forgedEnc = Buffer.from(JSON.stringify(decoded), 'utf8').toString('base64url');
    expect(verifySignedSessionToken(`${forgedEnc}.${sig}`)).toBeNull();
    expect(verifySignedSessionToken('invalid.token')).toBeNull();
  });

  test('3. AI Agent handles word-order variations, Bengali filler stripping, and RBAC-guarded navigation', async () => {
    // Name BEFORE "buyer add koro"
    const beforeName = await planAgentAction('H&M buyer add koro', 'MERCHANDISER', 'MERCHANDISER');
    expect(beforeName.handled).toBe(true);
    expect(beforeName.pendingAction?.actionType).toBe('CREATE_BUYER');
    expect(beforeName.pendingAction?.payload.name).toBe('H&M');

    // Pure Bengali command with no buyer name should ask for Buyer Name cleanly (NOT create bogus buyer)
    const missingName = await planAgentAction('নতুন বায়ার অ্যাড করেন', 'MERCHANDISER', 'MERCHANDISER');
    expect(missingName.handled).toBe(true);
    expect(missingName.pendingAction).toBeUndefined();
    expect(missingName.response?.context?.awaitingSlot?.actionType).toBe('CREATE_BUYER');

    // Natural page navigation respects RBAC
    const navAllowed = await planAgentAction('Buyers page e jao', 'SUPERADMIN', 'SUPERADMIN');
    expect(navAllowed.handled).toBe(true);
    expect(navAllowed.response?.navigateTo).toBe('/merchandising/buyers');

    const navBlocked = await planAgentAction('Roles security page kholo', 'MERCHANDISER', 'MERCHANDISER');
    expect(navBlocked.handled).toBe(true);
    expect(navBlocked.response?.navigateTo).toBeUndefined();
    expect(navBlocked.response?.outOfScope).toBe(true);
  });

  test('4. Garments Print & Excel builder generates factory KPI header, cyan banner, borders, and escapes HTML', () => {
    const html = buildGarmentsReportHtml(
      {
        headerTag: 'H&M',
        periodLabel: 'WEEK-1',
        subPeriodLabel: 'Cutoff 1st',
        bannerTitle: 'H&M CUT OFF SUMMARY',
        alerts: [{ label: 'Still Input Balance PO', value: 0, tone: 'green' }],
        kpis: [
          { label: 'CUT OFF QTY:', value: '356,945', tone: 'cyan' },
          { label: 'Total NO of PO', value: 157, tone: 'magenta' },
        ],
        columns: [
          { header: 'SL NO', align: 'center' },
          { header: 'ORDER NO', align: 'center' },
          { header: 'STYLE', align: 'left' },
          { header: 'REASON', align: 'left' },
        ],
        rows: [
          {
            rowTone: 'yellow',
            cellTones: { 3: 'green' },
            cells: [1, '542194', 'Tiffany <script>alert(1)</script>', 'Monday Shipment'],
          },
        ],
      },
      true
    );

    expect(html).toContain('urn:schemas-microsoft-com:office:excel');
    expect(html).toContain('H&amp;M CUT OFF SUMMARY');
    expect(html).toContain('background:#b2ffff');
    expect(html).toContain('background:#00ffff');
    expect(html).toContain('background:#ffff00');
    expect(html).toContain('background:#00ff00');
    expect(html).toContain('border:1px solid #000');
    expect(html).not.toContain('<script>');
  });
});
