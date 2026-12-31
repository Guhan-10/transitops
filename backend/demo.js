/**
 * Live demo (step 6.7): one-click login per role and a nightly data reset.
 *
 * Off unless DEMO_MODE=true. Never turn it on for a database that holds real data:
 * POST /api/demo/reset wipes every TransitOps table, users included, and reloads the
 * reference dataset (seeds/reference.js). The reset also needs DEMO_RESET_TOKEN, a
 * random string of at least 32 characters that only the nightly GitHub Actions job knows.
 */
const crypto = require('crypto');
const data   = require('./seeds/reference');
const { loadReference } = require('./scripts/seed-reference');

const MIN_TOKEN_LENGTH = 32;

// What each demo button says, so a visitor can pick a role without instructions.
const ROLES = [
  { role: 'FleetManager',     label: 'Fleet Manager',     summary: 'Runs the fleet: vehicles, drivers, trips, maintenance and costs.' },
  { role: 'Driver',           label: 'Driver',            summary: 'Looks up vehicles and trips. Read-only.' },
  { role: 'SafetyOfficer',    label: 'Safety Officer',    summary: 'Keeps drivers and vehicles road-legal: licences, duty status, maintenance.' },
  { role: 'FinancialAnalyst', label: 'Financial Analyst', summary: 'Logs fuel and expenses and reads cost and trip-profit reports.' },
];

const demoEnabled = () => process.env.DEMO_MODE === 'true';

/** The configured reset token, or null if it is missing or too short to be safe. */
function resetToken() {
  const token = process.env.DEMO_RESET_TOKEN || '';
  return token.length >= MIN_TOKEN_LENGTH ? token : null;
}

/** Constant-time check of an "Authorization: Bearer <token>" header against DEMO_RESET_TOKEN. */
function resetAuthorized(header) {
  const expected = resetToken();
  if (!expected || typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const digest = s => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(digest(header.slice(7)), digest(expected));
}

/** The reference user who stands in for `role` in the demo. */
const demoEmail = role => data.users.find(u => u.role === role)?.email;
const demoEmails = () => data.users.map(u => u.email);

/** In the live demo, visitors can't change the shared demo accounts (role, deactivate). */
const isDemoAccount = email => demoEnabled() && demoEmails().includes(email);

/** Wipes every table and reloads the reference dataset in one transaction. */
async function resetDemoData(pool) {
  await loadReference(pool, { password: process.env.SEED_PASSWORD || data.DEFAULT_PASSWORD, reset: true });
  // The log was wiped with everything else; start it with a note of why.
  await require('./audit').writeEntry(pool, null, {
    action: 'demo.reset', entity: 'demo', summary: 'System reloaded the demo data (nightly reset)',
  });
  return {
    vehicles: data.vehicles.length,
    drivers:  data.drivers.length,
    trips:    data.trips.length,
    users:    data.users.length,
  };
}

module.exports = { ROLES, MIN_TOKEN_LENGTH, demoEnabled, isDemoAccount, resetToken, resetAuthorized, demoEmail, demoEmails, resetDemoData };
