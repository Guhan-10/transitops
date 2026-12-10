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
