import { NextRequest, NextResponse } from 'next/server';
import {
  applyAuthCookies,
  authenticateUserInDb,
  issueTokenPair,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = typeof body?.username === 'string' ? body.username : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const company = typeof body?.company === 'string' ? body.company : undefined;

    const auth = await authenticateUserInDb(username, password, company);
    if (!auth.ok) {
      if (auth.reason === 'locked') {
        return NextResponse.json(
          { error: `Too many failed attempts. Account temporarily locked for ${auth.lockedMinutes || 5} minute(s).` },
          { status: 429 }
        );
      }
      if (auth.reason === 'inactive') {
        return NextResponse.json(
          { error: 'This account has been deactivated by System Super Admin.' },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: 'Invalid user name or password. Unauthorized access blocked.' },
        { status: 401 }
      );
    }

    const issued = await issueTokenPair({
      user: auth.user,
      userAgent: req.headers.get('user-agent'),
      ipAddress: req.headers.get('x-forwarded-for') || null,
    });

    const res = NextResponse.json({
      user: issued.user,
      accessToken: issued.accessToken,
      expiresIn: issued.expiresIn,
    });
    applyAuthCookies(res, req, issued);
    return res;
  } catch {
    return NextResponse.json({ error: 'Authentication failed.' }, { status: 400 });
  }
}
