import { NextResponse, type NextRequest } from 'next/server';
import { ZodError } from 'zod';

import { rateLimit } from '@/lib/security/rate-limit';
import { NoSessionError, requireSessionId } from '@/lib/session';
import type { ApiResult } from '@/types';

/**
 * Uniform API envelope + route wrapper: every handler gets a verified
 * sessionId, rate limiting, and structured error mapping for free.
 */

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function jsonOk<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ ok: true, data } satisfies ApiResult<T>, init);
}

export function jsonFail(
  code: string,
  message: string,
  status = 400,
  details?: unknown,
  init?: ResponseInit,
): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code, message, details } } satisfies ApiResult<never>,
    { status, ...init },
  );
}

type Handler<Ctx> = (
  req: NextRequest,
  ctx: Ctx & { sessionId: string },
) => Promise<NextResponse>;

interface RouteOptions {
  /** Which rate-limit bucket to charge. Default: 'api'. */
  bucket?: 'api' | 'jobs' | 'ai';
}

export function withRoute<Ctx = object>(
  handler: Handler<Ctx>,
  options: RouteOptions = {},
): (req: NextRequest, ctx: Ctx) => Promise<NextResponse> {
  return async (req, ctx) => {
    try {
      const sessionId = await requireSessionId();

      const limited = rateLimit(options.bucket ?? 'api', sessionId);
      if (!limited.allowed) {
        return jsonFail(
          'RATE_LIMITED',
          'Too many requests. Slow down a little.',
          429,
          undefined,
          { headers: { 'Retry-After': String(limited.retryAfterSec) } },
        );
      }

      return await handler(req, { ...ctx, sessionId });
    } catch (error) {
      if (error instanceof NoSessionError) {
        return jsonFail('NO_SESSION', error.message, 401);
      }
      if (error instanceof ApiError) {
        return jsonFail(error.code, error.message, error.status, error.details);
      }
      if (error instanceof ZodError) {
        return jsonFail('VALIDATION', 'Invalid input.', 422, error.flatten());
      }
      console.error('[api] unhandled error:', error);
      return jsonFail('INTERNAL', 'Something went wrong on our side.', 500);
    }
  };
}
