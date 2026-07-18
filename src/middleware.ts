import { NextResponse, type NextRequest } from 'next/server';

import {
  SESSION_COOKIE,
  mintSessionCookie,
  verifySessionCookie,
} from '@/lib/session/crypto';

/**
 * Assigns the anonymous session cookie. Runs on every page and API request;
 * an authentic existing cookie passes straight through.
 */
export async function middleware(request: NextRequest) {
  const existing = request.cookies.get(SESSION_COOKIE)?.value;
  if (await verifySessionCookie(existing)) return NextResponse.next();

  const { value } = await mintSessionCookie();
  const response = NextResponse.next();
  response.cookies.set(SESSION_COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}

export const config = {
  // Skip static assets; everything else (pages + API) gets a session.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|brand/).*)'],
};
