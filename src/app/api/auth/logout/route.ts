import { NextRequest, NextResponse } from 'next/server';
import {
  clearAuthCookies,
  REFRESH_COOKIE_NAME,
  revokeRefreshToken,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const rawRefresh = req.cookies.get(REFRESH_COOKIE_NAME)?.value;
  await revokeRefreshToken(rawRefresh);

  const res = NextResponse.json({ ok: true });
  clearAuthCookies(res, req);
  return res;
}
