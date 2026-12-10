import { NextRequest, NextResponse } from 'next/server';
import {
  applyAuthCookies,
  clearAuthCookies,
  getSessionFromRequest,
  REFRESH_COOKIE_NAME,
  rotateRefreshToken,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (session) {
    return NextResponse.json({
      authenticated: true,
      user: {
        username: session.username,
        name: session.name,
        role: session.role,
        roleName: session.roleName,
        baseRole: session.baseRole,
        factory: session.factory,
      },
    });
  }

  // Silently rotate using DB RefreshToken if short-lived Access Token expired
  const rawRefresh = req.cookies.get(REFRESH_COOKIE_NAME)?.value;
  if (rawRefresh) {
    const rotated = await rotateRefreshToken(rawRefresh, {
      userAgent: req.headers.get('user-agent'),
      ipAddress: req.headers.get('x-forwarded-for') || null,
    });
    if (rotated) {
      const res = NextResponse.json({
        authenticated: true,
        refreshed: true,
        user: rotated.user,
      });
      applyAuthCookies(res, req, rotated);
      return res;
    }
  }

  const res = NextResponse.json({ authenticated: false, user: null }, { status: 401 });
  clearAuthCookies(res, req);
  return res;
}
