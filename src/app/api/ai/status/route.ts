import { NextResponse } from 'next/server';

import { isAiEnabled } from '@/config/ai';

// Must be evaluated per-request: pages that mount the assistant are statically
// prerendered at build time, when OPENROUTER_API_KEY is not yet set.
export const dynamic = 'force-dynamic';

/** Cheap runtime probe: is the assistant available on this instance? */
export async function GET() {
  return NextResponse.json({ enabled: isAiEnabled() });
}
