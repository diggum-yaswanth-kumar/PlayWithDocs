import { cookies } from 'next/headers';

import { SESSION_COOKIE, verifySessionCookie } from './crypto';

/**
 * Server-side session access for route handlers and Server Actions.
 * The middleware guarantees every browser request carries a valid cookie;
 * a missing/forged one here means a non-browser client skipped the flow.
 */
export async function getSessionId(): Promise<string | null> {
  const store = await cookies();
  return verifySessionCookie(store.get(SESSION_COOKIE)?.value);
}

export class NoSessionError extends Error {
  constructor() {
    super('No valid session. Load the app in a browser first.');
    this.name = 'NoSessionError';
  }
}

export async function requireSessionId(): Promise<string> {
  const id = await getSessionId();
  if (!id) throw new NoSessionError();
  return id;
}
