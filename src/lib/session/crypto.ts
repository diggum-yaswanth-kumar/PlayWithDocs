/**
 * Anonymous session cookie: `<uuid>.<hmac>`.
 *
 * Uses Web Crypto exclusively so the exact same code runs in the edge
 * middleware (which mints cookies) and Node route handlers (which verify).
 * The cookie is httpOnly and signed — a client can discard it but cannot
 * forge one, so a sessionId in the DB can be trusted as an ownership scope.
 */

export const SESSION_COOKIE = 'pwd_session';

const encoder = new TextEncoder();

function getSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.startsWith('replace-me')) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SESSION_SECRET must be set in production');
    }
    return 'playwithdocs-dev-only-secret';
  }
  return secret;
}

async function hmacKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(getSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function sign(id: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(), encoder.encode(id));
  return toBase64Url(new Uint8Array(sig));
}

export async function mintSessionCookie(): Promise<{ id: string; value: string }> {
  const id = crypto.randomUUID();
  return { id, value: `${id}.${await sign(id)}` };
}

/** Returns the sessionId if the cookie is authentic, else null. */
export async function verifySessionCookie(
  value: string | undefined,
): Promise<string | null> {
  if (!value) return null;
  const dot = value.indexOf('.');
  if (dot <= 0) return null;
  const id = value.slice(0, dot);
  const givenSig = value.slice(dot + 1);
  const expected = await sign(id);

  // Constant-time comparison; both strings are same-alphabet base64url.
  if (expected.length !== givenSig.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ givenSig.charCodeAt(i);
  }
  return diff === 0 ? id : null;
}
