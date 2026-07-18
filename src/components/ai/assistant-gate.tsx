'use client';

import * as React from 'react';

import { Assistant } from '@/components/ai/assistant';

/**
 * Mounts the floating assistant only when OpenRouter is configured.
 *
 * This check MUST happen at runtime on the client, not at render time on the
 * server: the pages that mount this (landing, tools) are statically prerendered
 * during `next build`, when OPENROUTER_API_KEY is not set. A server-side check
 * would bake "assistant disabled" into the HTML permanently, even though the
 * key is present at runtime (exactly what happens in Docker/Render).
 */
export function AssistantGate() {
  const [enabled, setEnabled] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/ai/status')
      .then((r) => r.json())
      .then((body) => {
        if (!cancelled) setEnabled(Boolean(body?.enabled));
      })
      .catch(() => {
        /* leave the assistant hidden if the probe fails */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!enabled) return null;
  return <Assistant />;
}
