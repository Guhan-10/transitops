/**
 * Role-aware UI (Stage 1.5). The matrix comes from the backend: generated/permissions.json
 * is written by `npm run permissions:doc` in backend/, and a backend test fails if it drifts.
 */
import MATRIX from './generated/permissions.json';

export const ROLE_LABELS = {
  FleetManager:     'Fleet Manager',
  Driver:           'Driver',
  SafetyOfficer:    'Safety Officer',
  FinancialAnalyst: 'Financial Analyst',
};

/** "FleetManager" → "Fleet Manager"; unknown roles are shown as they are. */
export const roleLabel = role => ROLE_LABELS[role] || role;

/** True if `role` may call the API endpoint `key`, e.g. can('Driver', 'POST /api/vehicles'). */
export function can(role, key) {
  const roles = MATRIX[key];
  if (!roles) throw new Error(`Unknown permission "${key}"`);
  return roles.includes(role);
}

// Every endpoint a page loads when it opens. A role sees the page only if it can call all of
// them, so nobody lands on a page that then refuses them.
export const PAGES = [
  { to: '/dashboard',   label: 'Dashboard',       needs: ['GET /api/reports/dashboard', 'GET /api/vehicles'] },
  { to: '/vehicles',    label: 'Vehicles',        needs: ['GET /api/vehicles'] },
  { to: '/drivers',     label: 'Drivers',         needs: ['GET /api/drivers'] },
  { to: '/trips',       label: 'Trips',           needs: ['GET /api/trips'] },
  { to: '/maintenance', label: 'Maintenance',     needs: ['GET /api/maintenance', 'GET /api/vehicles'] },
  { to: '/fuel',        label: 'Fuel & Expenses', needs: ['GET /api/fuel-logs', 'GET /api/expenses', 'GET /api/vehicles', 'GET /api/trips', 'GET /api/reports/summary'] },
  { to: '/reports',     label: 'Reports',         needs: ['GET /api/reports/summary'] },
  { to: '/team',        label: 'Team',            needs: ['GET /api/users', 'GET /api/invites'] },
  { to: '/audit',       label: 'Audit Log',       needs: ['GET /api/audit'] },
];

// Stage 4.3: who may ask for what. Mirrors TYPES in backend/routes/requests.js, which enforces it.
export const REQUEST_TYPES = {
  archive_driver: { role: 'SafetyOfficer', label: 'Archive driver', ask: 'Ask the Fleet Manager to archive this driver' },
  cancel_trip:    { role: 'Driver',        label: 'Cancel trip',    ask: 'Ask the Fleet Manager to cancel this trip' },
};

/** True if `role` may ask for a request of `type`, e.g. canRequest('Driver', 'cancel_trip'). */
export const canRequest = (role, type) => can(role, 'POST /api/requests') && REQUEST_TYPES[type]?.role === role;

export const canSee = (role, page) => page.needs.every(key => can(role, key));

export const visiblePages = role => PAGES.filter(page => canSee(role, page));
