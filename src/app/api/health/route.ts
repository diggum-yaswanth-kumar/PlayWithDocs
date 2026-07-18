import { NextResponse } from 'next/server';

import { db } from '@/lib/db';
import { getToolAvailability } from '@/lib/tools';
import { isAiEnabled } from '@/config/ai';

export const dynamic = 'force-dynamic';

/** Liveness + capability probe. Used by Render's health check and for debugging. */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    const availability = await getToolAvailability();
    const ready = Object.values(availability).filter(Boolean).length;
    return NextResponse.json({
      ok: true,
      status: 'healthy',
      tools: { total: Object.keys(availability).length, ready },
      ai: isAiEnabled(),
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, status: 'unhealthy', error: error instanceof Error ? error.message : 'unknown' },
      { status: 503 },
    );
  }
}
