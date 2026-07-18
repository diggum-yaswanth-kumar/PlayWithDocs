/**
 * Loads every tool handler. Import this once in the worker (and anywhere that
 * needs to *execute* tools) — importing `@/lib/tools` alone gives you the
 * definitions but no implementations.
 */
import '@/lib/tools'; // registers definitions first

import './pdf-lib';
import './external';
import './convert-from-pdf';
import './browser';

export const HANDLERS_LOADED = true;
