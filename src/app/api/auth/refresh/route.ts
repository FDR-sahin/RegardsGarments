import { NextRequest, NextResponse } from 'next/server';
import {
  applyAuthCookies,
  clearAuthCookies,
  REFRESH_COOKIE_NAME,
  rotateRefreshToken,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    let rawRefresh = req.cookies.get(REFRESH_COOKIE_NAME)?.value || '';
    if (!rawRefresh) {
      try {
        const body = await req.json();
        if (typeof body?.refreshToken === 'string') {
          rawRefresh = body.refreshToken;
        }
      } catch {}
    }

    if (!rawRefresh) {
      const res = NextResponse.json({ error: 'Refresh token missing.' }, { status: 401 });
      clearAuthCookies(res, req);
      return res;
    }

    const rotated = await rotateRefreshToken(rawRefresh, {
      userAgent: req.headers.get('user-agent'),
      ipAddress: req.headers.get('x-forwarded-for') || null,
    });

    if (!rotated) {
      const res = NextResponse.json({ error: 'Invalid or expired refresh token.' }, { status: 401 });
      clearAuthCookies(res, req);
      return res;
    }

    const res = NextResponse.json({
      user: rotated.user,
      accessToken: rotated.accessToken,
      expiresIn: rotated.expiresIn,
    });
    applyAuthCookies(res, req, rotated);
    return res;
  } catch {
    return NextResponse.json({ error: 'Token refresh failed.' }, { status: 400 });
  }
}
