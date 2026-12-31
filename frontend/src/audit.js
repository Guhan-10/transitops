// Stage 4.2: turning an audit entry's old/new values into short readable lines.

import { localDateTime } from './format';

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const FLAGS = new Set(['active']); // stored as 1/0

// One value as the viewer reads it: timestamps in local time, flags as yes/no.
function show(v, key) {
  if (v === null || v === undefined || v === '') return '—';
  if (FLAGS.has(key)) return v ? 'yes' : 'no';
  if (typeof v === 'string' && TIMESTAMP.test(v)) return localDateTime(v);
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

/** "status: Available → Retired" lines for an update; the main fields for a create or delete. */
export function changeLines(oldValue, newValue) {
  if (oldValue && newValue) {
    return Object.keys(newValue).map(k => `${k}: ${show(oldValue[k], k)} → ${show(newValue[k], k)}`);
  }
  const row = newValue || oldValue;
  if (!row) return [];
  const skip = new Set(['id', 'created_at', 'archived_at', 'deactivated_at', 'query']);
  const lines = Object.entries(row).filter(([k, v]) => !skip.has(k) && v !== null).map(([k, v]) => `${k}: ${show(v, k)}`);
  if (row.query) lines.push(`filters: ${show(row.query)}`);
  return lines;
}
