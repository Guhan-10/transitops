/**
 * Permission matrix (Stage 1.1) — the single source of truth for who may call what.
 *
 * Every endpoint is keyed as "METHOD /api/path" using the Express route path.
 * Routes enforce it with permit('<key>'); tests/permissions.test.js checks that
 * every route in the code has an entry here and tests every endpoint × role cell.
 * docs/PERMISSIONS.md is generated from this file: `npm run permissions:doc`.
 */
const requireRole = require('./middleware/rbac');
const { ACTIONS, auditFor } = require('./audit');

const FM = 'FleetManager';
const DR = 'Driver';
const SO = 'SafetyOfficer';
const FA = 'FinancialAnalyst';
const ROLES = [FM, DR, SO, FA];
const ALL = ROLES;

// public: true → no login needed. Otherwise roles lists who is allowed.
// action completes the sentence "A <role> can't ..." in the 403 message.
const PERMISSIONS = {
  'GET /api/health':                   { public: true, action: 'check API health' },
  'POST /api/auth/login':              { public: true, action: 'sign in' },
  'POST /api/auth/signup':             { public: true, action: 'sign up (closed: always refused)' },
  'POST /api/auth/invite-info':        { public: true, action: 'look up an invite link before accepting it' },
  'POST /api/auth/accept-invite':      { public: true, action: 'accept an invite and set a password' },
  'GET /api/demo':                     { public: true, action: 'see whether the live demo is on' },
  'POST /api/demo/login':              { public: true, action: 'sign in to the live demo as a role (DEMO_MODE only)' },
  'POST /api/demo/reset':              { public: true, action: 'reload the demo data (DEMO_MODE + DEMO_RESET_TOKEN only)' },

  'GET /api/vehicles':                 { roles: ALL,          action: 'view vehicles' },
  'GET /api/vehicles/:id':             { roles: ALL,          action: 'view a vehicle' },
  'POST /api/vehicles':                { roles: [FM],         action: 'add vehicles' },
  'PUT /api/vehicles/:id':             { roles: [FM],         action: 'edit vehicles' },
  'DELETE /api/vehicles/:id':          { roles: [FM],         action: 'delete or archive vehicles' },
  'POST /api/vehicles/:id/status':     { roles: [FM],         action: 'retire or reinstate vehicles' },
  'POST /api/vehicles/:id/restore':    { roles: [FM],         action: 'restore archived vehicles' },

  'GET /api/drivers':                  { roles: [FM, SO],     action: 'view drivers' },
  'GET /api/drivers/:id':              { roles: [FM, SO],     action: 'view a driver' },
  'POST /api/drivers':                 { roles: [FM, SO],     action: 'add drivers' },
  'PUT /api/drivers/:id':              { roles: [FM, SO],     action: 'edit drivers' },
  'DELETE /api/drivers/:id':           { roles: [FM],         action: 'delete or archive drivers' },
  'POST /api/drivers/:id/status':      { roles: [FM, SO],     action: "change a driver's duty status" },
  'POST /api/drivers/:id/restore':     { roles: [FM],         action: 'restore archived drivers' },

  'GET /api/trips':                    { roles: [FM, DR, FA], action: 'view trips' },
  'GET /api/trips/:id':                { roles: [FM, DR, FA], action: 'view a trip' },
  'POST /api/trips':                   { roles: [FM],         action: 'create trips' },
  'PUT /api/trips/:id':                { roles: [FM],         action: 'edit draft trips' },
  'DELETE /api/trips/:id':             { roles: [FM],         action: 'delete draft trips' },
  'POST /api/trips/:id/dispatch':      { roles: [FM],         action: 'dispatch trips' },
  'POST /api/trips/:id/complete':      { roles: [FM],         action: 'complete trips' },
  'POST /api/trips/:id/cancel':        { roles: [FM],         action: 'cancel trips' },

  'GET /api/maintenance':              { roles: [FM, SO],     action: 'view maintenance records' },
  'POST /api/maintenance':             { roles: [FM, SO],     action: 'open maintenance records' },
  'POST /api/maintenance/:id/close':   { roles: [FM, SO],     action: 'close maintenance records' },

  'GET /api/fuel-logs':                { roles: [FM, FA],     action: 'view fuel logs' },
  'POST /api/fuel-logs':               { roles: [FM, FA],     action: 'add fuel logs' },
  'DELETE /api/fuel-logs/:id':         { roles: [FM, FA],     action: 'delete fuel logs' },

  'GET /api/expenses':                 { roles: [FM, FA],     action: 'view expenses' },
  'POST /api/expenses':                { roles: [FM, FA],     action: 'add expenses' },
  'DELETE /api/expenses/:id':          { roles: [FM, FA],     action: 'delete expenses' },

  'GET /api/reports/dashboard':        { roles: ALL,          action: 'view the dashboard' },
  'GET /api/reports/summary':          { roles: [FM, FA],     action: 'view cost reports' },
  'GET /api/reports/csv':              { roles: [FM, FA],     action: 'export cost reports' },
  'GET /api/reports/trips':            { roles: [FM, FA],     action: 'view trip profit reports' },

  // Stage 4.1: the team
  'GET /api/users':                    { roles: [FM],         action: 'view the team' },
  'PUT /api/users/:id':                { roles: [FM],         action: "change users' roles" },
  'POST /api/users/:id/deactivate':    { roles: [FM],         action: 'deactivate users' },
  'POST /api/users/:id/activate':      { roles: [FM],         action: 'reactivate users' },
  'GET /api/invites':                  { roles: [FM],         action: 'view invites' },
  'POST /api/invites':                 { roles: [FM],         action: 'invite users' },
  'POST /api/invites/:id/revoke':      { roles: [FM],         action: 'revoke invites' },

  // Stage 4.2: the audit log (read-only: there is no route that edits or deletes an entry)
  'GET /api/audit':                    { roles: [FM],         action: 'view the audit log' },

  // Stage 4.3: requests and approvals. Which role may ask for what is in routes/requests.js.
  'GET /api/requests':                 { roles: [FM, DR, SO], action: 'view requests' },
  'POST /api/requests':                { roles: [DR, SO],     action: 'make requests' },
  'POST /api/requests/:id/approve':    { roles: [FM],         action: 'approve requests' },
  'POST /api/requests/:id/reject':     { roles: [FM],         action: 'reject requests' },
};

// Stage 4.2: every protected write route must be in the audit log (audit.js ACTIONS).
for (const key of Object.keys(PERMISSIONS)) {
  if (!PERMISSIONS[key].public && /^(POST|PUT|DELETE) /.test(key) && !(key in ACTIONS)) {
    throw new Error(`audit.js has no audit entry for the write route "${key}"`);
  }
}

/**
 * Route middleware enforcing the matrix entry for `key`, followed by the audit log for
 * audited endpoints (Stage 4.2). Throws at startup if the key is missing.
 */
function permit(key) {
  const entry = PERMISSIONS[key];
  if (!entry || entry.public) {
    throw new Error(`permissions.js has no role entry for "${key}"`);
  }
  const middleware = requireRole(entry.roles, entry.action);
  middleware.permissionKey = key; // lets the tests check each route uses its own entry
  return key in ACTIONS ? [middleware, auditFor(key)] : middleware;
}

module.exports = { ROLES, PERMISSIONS, permit };
