import { limits } from '@/config/limits';

/**
 * In-memory token-bucket rate limiter, keyed by sessionId (fallback: IP).
 * Deliberately not distributed — this app runs as a single Node process per
 * instance; no paid rate-limit service is involved. The worker process never
 * imports this module.
 */

type BucketName = 'api' | 'jobs' | 'ai';

interface Bucket {
  tokens: number;
  lastRefill: number;
}

const CAPACITY: Record<BucketName, number> = {
  api: limits.rateLimit.maxRequests,
  jobs: limits.rateLimit.maxJobs,
  ai: limits.rateLimit.maxAiMessages,
};

const stores: Record<BucketName, Map<string, Bucket>> = {
  api: new Map(),
  jobs: new Map(),
  ai: new Map(),
};

let lastSweep = Date.now();

/** Drop buckets idle for > 10 windows so the maps cannot grow unbounded. */
function sweep(now: number): void {
  if (now - lastSweep < limits.rateLimit.windowMs * 10) return;
  lastSweep = now;
  const cutoff = now - limits.rateLimit.windowMs * 10;
  for (const store of Object.values(stores)) {
    for (const [key, bucket] of store) {
      if (bucket.lastRefill < cutoff) store.delete(key);
    }
  }
}

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until a token is available (only when !allowed). */
  retryAfterSec: number;
  remaining: number;
}

export function rateLimit(bucket: BucketName, key: string): RateLimitResult {
  const now = Date.now();
  sweep(now);

  const capacity = CAPACITY[bucket];
  const refillPerMs = capacity / limits.rateLimit.windowMs;
  const store = stores[bucket];

  let entry = store.get(key);
  if (!entry) {
    entry = { tokens: capacity, lastRefill: now };
    store.set(key, entry);
  } else {
    entry.tokens = Math.min(capacity, entry.tokens + (now - entry.lastRefill) * refillPerMs);
    entry.lastRefill = now;
  }

  if (entry.tokens >= 1) {
    entry.tokens -= 1;
    return { allowed: true, retryAfterSec: 0, remaining: Math.floor(entry.tokens) };
  }
  return {
    allowed: false,
    retryAfterSec: Math.ceil((1 - entry.tokens) / refillPerMs / 1000),
    remaining: 0,
  };
}
