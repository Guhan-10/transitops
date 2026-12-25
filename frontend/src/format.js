// Display formats shared by the screens. Rounding happens on the server
// (backend/services/reports.js); these only add symbols and Indian digit grouping,
// so the screen shows exactly the numbers the CSV has.

const IN = 'en-IN';

export function rupees(n) {
  if (n == null) return '—';
  const value = Math.abs(Number(n)).toLocaleString(IN, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${Number(n) < 0 ? '-' : ''}₹${value}`;
}

export function km(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString(IN, { maximumFractionDigits: 2 });
}

export function fixed2(n) {
  return n == null ? '—' : Number(n).toFixed(2);
}

export function percent(n) {
  return n == null ? '—' : `${Number(n).toFixed(2)}%`;
}

const pad = n => String(n).padStart(2, '0');

/**
 * A date for display as YYYY-MM-DD. Calendar days from the API ('2029-03-31': licence expiry,
 * fuel and expense dates) pass through untouched. Timestamps ('2026-12-17T20:00:00.000Z':
 * created_at, closed_at …) become the date where the viewer is: 18 Dec in India, not 17 Dec.
 */
export function localDate(value) {
  if (value == null || value === '') return '—';
  if (value instanceof Date) return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return isNaN(d) ? '—' : localDate(d);
}

/** Today in the viewer's time zone, as YYYY-MM-DD. */
export const todayLocal = () => localDate(new Date());

/** Whole days from `from` (default today) to the calendar day `day`; negative once it has passed. */
export function daysUntil(day, from = todayLocal()) {
  return Math.round((Date.parse(day) - Date.parse(from)) / 86_400_000); // both parse as UTC midnight
}

/** A timestamp as the viewer's local date and time, e.g. "25 Dec 2026, 2:00 am". */
export function localDateTime(value) {
  if (value == null || value === '') return '—';
  const d = new Date(value);
  return isNaN(d) ? '—' : d.toLocaleString(IN, { dateStyle: 'medium', timeStyle: 'short' });
}
