/**
 * Single import point for the tool registry. Importing this module guarantees
 * the catalog has been registered exactly once (module evaluation is cached).
 */
import './catalog';

export * from './registry';
export { pageRange } from './catalog';
