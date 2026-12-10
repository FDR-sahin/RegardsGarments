import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  ACCESS_COOKIE_NAME,
  extractBearerToken,
  REFRESH_COOKIE_NAME,
  verifyAccessToken,
} from '@/lib/auth';

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname === '/login' ||
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/_next/') ||
    pathname === '/favicon.ico' ||
    /\.(png|jpg|jpeg|svg|gif|ico|css|js|webp|woff2?)$/i.test(pathname)
  ) {
    return NextResponse.next();
  }

  const accessToken = extractBearerToken(request) || request.cookies.get(ACCESS_COOKIE_NAME)?.value;
  const session = verifyAccessToken(accessToken);

  if (session) {
    return NextResponse.next();
  }

  // For browser page loads: if a refresh token cookie exists, allow shell load so /api/auth/session rotates seamlessly
  const hasRefreshCookie = Boolean(request.cookies.get(REFRESH_COOKIE_NAME)?.value);
  if (!pathname.startsWith('/api/') && hasRefreshCookie) {
    return NextResponse.next();
  }

  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid access token required.' },
      { status: 401 }
    );
  }

  const loginUrl = new URL('/login', request.url);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
