import { NextRequest, NextResponse } from 'next/server';
import {
  createSignedSessionToken,
  isHttpsRequest,
  SESSION_COOKIE_NAME,
  verifyUserCredentials,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = typeof body?.username === 'string' ? body.username : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const company = typeof body?.company === 'string' ? body.company : undefined;

    const verified = verifyUserCredentials(username, password, company);
    if (!verified) {
      return NextResponse.json(
        { error: 'Invalid user name or password. Unauthorized access blocked.' },
        { status: 401 }
      );
    }

    const token = createSignedSessionToken(verified);
    const res = NextResponse.json({
      user: {
        username: verified.username,
        name: verified.name,
        role: verified.role,
        roleName: verified.roleName,
        baseRole: verified.baseRole,
        factory: verified.factory,
      },
    });

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: isHttpsRequest(req),
      maxAge: 60 * 60 * 12,
    });

    return res;
  } catch {
    return NextResponse.json({ error: 'Authentication failed.' }, { status: 400 });
  }
}
