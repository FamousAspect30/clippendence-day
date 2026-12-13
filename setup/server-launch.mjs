import { scheduleCheck } from './maintenance.mjs';

// A failed optional background check must never interfere with stdio.
scheduleCheck(import.meta.dirname).catch(() => {});
await import('./clippendence-day.mjs');
