/** @jest-environment node */

import {
  authenticateUserInDb,
  createAccessToken,
  hashPassword,
  issueTokenPair,
  revokeRefreshToken,
  rotateRefreshToken,
  verifyAccessToken,
  verifyPassword,
} from '@/lib/auth';
import { isEntityWriteAuthorized } from '@/lib/api-guard';
import { planAgentAction } from '@/lib/erp-agent-actions';
import { buildGarmentsReportHtml } from '@/lib/erp-export';

describe('Enterprise Auth (scrypt + JWT Access + Rotating Refresh), API RBAC & AI Agent', () => {
  test('1. scrypt password hashing uses unique salts, timing-safe check, and authenticates DB users', async () => {
    const h1 = hashPassword('Super@2026');
    const h2 = hashPassword('Super@2026');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('Super@2026', h1)).toBe(true);
    expect(verifyPassword('WrongPass', h1)).toBe(false);

    const badUser = await authenticateUserInDb('RANDOM_USER', '1234');
    expect(badUser.ok).toBe(false);

    const badPass = await authenticateUserInDb('SUPERADMIN', 'wrong-pass');
    expect(badPass.ok).toBe(false);

    const goodSuper = await authenticateUserInDb('superadmin', 'Super@2026', 'Regards Fashion Ltd.');
    expect(goodSuper.ok).toBe(true);
    if (goodSuper.ok) {
      expect(goodSuper.user.role).toBe('SUPERADMIN');
    }

    const goodMerch = await authenticateUserInDb('REGARDSTECH', 'Merch@2026');
    expect(goodMerch.ok).toBe(true);
    if (goodMerch.ok) {
      expect(goodMerch.user.role).toBe('MERCHANDISER');
    }
  });

  test('2. HS256 JWT Access Token validates intact claims, rejects tampered payloads & expired tokens', () => {
    const jwt = createAccessToken({
      id: 'u-1',
      username: 'REGARDSTECH',
      name: 'REGARDS TECH',
      role: 'MERCHANDISER',
      roleName: 'Production Merchandiser',
      baseRole: 'MERCHANDISER',
      factory: 'Regards Fashion Ltd.',
      tokenVersion: 0,
    });

    expect(jwt.split('.').length).toBe(3);
    const claims = verifyAccessToken(jwt);
    expect(claims?.username).toBe('REGARDSTECH');
    expect(claims?.baseRole).toBe('MERCHANDISER');
    expect(claims?.typ).toBe('access');

    // Attempt privilege escalation by altering JWT payload
    const [hdr, pay, sig] = jwt.split('.');
    const decoded = JSON.parse(Buffer.from(pay, 'base64url').toString('utf8'));
    decoded.role = 'SUPERADMIN';
    decoded.baseRole = 'SUPERADMIN';
    const forgedPay = Buffer.from(JSON.stringify(decoded), 'utf8').toString('base64url');
    expect(verifyAccessToken(`${hdr}.${forgedPay}.${sig}`)).toBeNull();

    // Expired access token rejected
    const expiredJwt = createAccessToken(
      {
        username: 'SUPERADMIN',
        name: 'MD. NAIMUR RAHMAN',
        role: 'SUPERADMIN',
        roleName: 'System Super Admin',
        baseRole: 'SUPERADMIN',
        factory: 'Regards Fashion Ltd.',
      },
      -10
    );
    expect(verifyAccessToken(expiredJwt)).toBeNull();
  });

  test('2b. Rotating Refresh Tokens work, detect token reuse attacks, and enforce entity RBAC', async () => {
    const auth = await authenticateUserInDb('SUPERADMIN', 'Super@2026');
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;

    const pair1 = await issueTokenPair({ user: auth.user, activeRole: 'ACCOUNTANT' });
    expect(pair1.user.role).toBe('ACCOUNTANT');
    expect(pair1.user.baseRole).toBe('SUPERADMIN');

    // Rotate -> preserves Super Admin activeRole and issues new token pair
    const pair2 = await rotateRefreshToken(pair1.refreshToken);
    expect(pair2).not.toBeNull();
    expect(pair2?.user.role).toBe('ACCOUNTANT');
    expect(pair2?.refreshToken).not.toBe(pair1.refreshToken);

    // Reuse detection: replaying already-rotated pair1 token revokes the entire session family!
    const replay = await rotateRefreshToken(pair1.refreshToken);
    expect(replay).toBeNull();
    const afterReuse = await rotateRefreshToken(pair2!.refreshToken);
    expect(afterReuse).toBeNull();

    // Clean logout revocation
    const pair3 = await issueTokenPair({ user: auth.user });
    await revokeRefreshToken(pair3.refreshToken);
    expect(await rotateRefreshToken(pair3.refreshToken)).toBeNull();

    // Per-entity RBAC write protection
    expect(isEntityWriteAuthorized('MERCHANDISER', 'buyer')).toBe(true);
    expect(isEntityWriteAuthorized('MERCHANDISER', 'payPayrollRun')).toBe(false);
    expect(isEntityWriteAuthorized('MERCHANDISER', 'voucher')).toBe(false);
    expect(isEntityWriteAuthorized('ACCOUNTANT', 'voucher')).toBe(true);
    expect(isEntityWriteAuthorized('ACCOUNTANT', 'buyer')).toBe(false);
    expect(isEntityWriteAuthorized('SUPERADMIN', 'payPayrollRun')).toBe(true);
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
