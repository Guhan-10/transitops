/**
 * One request per protected endpoint that succeeds for an allowed role, built on fresh data
 * each time: CASES[key](role) → { path, body }. Used by the permission matrix tests (every
 * endpoint × role) and the audit log tests (every write leaves an entry).
 */
const {
  createUser, insertVehicle, insertDriver, insertTrip, insertFuelLog, insertExpense, insertMaintenance,
  insertInvite, insertRequest, archive, pool,
} = require('./helpers');

let n = 0;
// Someone other than the caller, for the team routes (createUser's default email is per role).
async function otherUser({ role = 'Driver', active = true } = {}) {
  const { user } = await createUser({ role, email: `other${++n}@test.local` });
  if (!active) await pool.execute('UPDATE users SET active = 0, deactivated_at = NOW() WHERE id = ?', [user.id]);
  return user;
}

// A request that succeeds for an allowed role, built on fresh data for each cell.
const CASES = {
  'GET /api/vehicles':               async () => ({ path: '/api/vehicles' }),
  'GET /api/vehicles/:id':           async () => ({ path: `/api/vehicles/${(await insertVehicle()).id}` }),
  'POST /api/vehicles':              async () => ({ path: '/api/vehicles', body: { registration_number: 'MH01ZZ9999', name: 'New van', type: 'Van' } }),
  'PUT /api/vehicles/:id':           async () => ({ path: `/api/vehicles/${(await insertVehicle()).id}`, body: { name: 'Renamed' } }),
  'DELETE /api/vehicles/:id':        async () => ({ path: `/api/vehicles/${(await insertVehicle()).id}` }),
  'POST /api/vehicles/:id/status':   async () => ({ path: `/api/vehicles/${(await insertVehicle()).id}/status`, body: { status: 'Retired' } }),
  'POST /api/vehicles/:id/restore':  async () => {
    const v = await insertVehicle(); await archive('vehicles', v.id);
    return { path: `/api/vehicles/${v.id}/restore` };
  },

  'GET /api/drivers':                async () => ({ path: '/api/drivers' }),
  'GET /api/drivers/:id':            async () => ({ path: `/api/drivers/${(await insertDriver()).id}` }),
  'POST /api/drivers':               async () => ({ path: '/api/drivers', body: { name: 'New driver', license_number: 'KA0120260000001', license_category: 'LMV', license_expiry: '2030-01-01' } }),
  'PUT /api/drivers/:id':            async () => ({ path: `/api/drivers/${(await insertDriver()).id}`, body: { contact_number: '9000000000' } }),
  'DELETE /api/drivers/:id':         async () => ({ path: `/api/drivers/${(await insertDriver()).id}` }),
  'POST /api/drivers/:id/status':    async () => ({ path: `/api/drivers/${(await insertDriver()).id}/status`, body: { status: 'Off Duty' } }),
  'POST /api/drivers/:id/restore':   async () => {
    const d = await insertDriver(); await archive('drivers', d.id);
    return { path: `/api/drivers/${d.id}/restore` };
  },

  'GET /api/trips':                  async () => ({ path: '/api/trips' }),
  'GET /api/trips/:id':              async () => ({ path: `/api/trips/${(await insertTrip()).id}` }),
  'POST /api/trips':                 async () => {
    const vehicle = await insertVehicle(); const driver = await insertDriver();
    return { path: '/api/trips', body: { source: 'Pune', destination: 'Mumbai', vehicle_id: vehicle.id, driver_id: driver.id, cargo_weight: 100 } };
  },
  'PUT /api/trips/:id':              async () => ({ path: `/api/trips/${(await insertTrip()).id}`, body: { revenue: 15000 } }),
  'DELETE /api/trips/:id':           async () => ({ path: `/api/trips/${(await insertTrip()).id}` }),
  'POST /api/trips/:id/dispatch':    async () => ({ path: `/api/trips/${(await insertTrip({ status: 'Draft' })).id}/dispatch` }),
  'POST /api/trips/:id/complete':    async () => ({ path: `/api/trips/${(await insertTrip({ status: 'Dispatched' })).id}/complete`, body: { final_odometer: 5200, fuel_consumed: 15 } }),
  'POST /api/trips/:id/cancel':      async () => ({ path: `/api/trips/${(await insertTrip({ status: 'Dispatched' })).id}/cancel` }),

  'GET /api/maintenance':            async () => ({ path: '/api/maintenance' }),
  'POST /api/maintenance':           async () => ({ path: '/api/maintenance', body: { vehicle_id: (await insertVehicle()).id, description: 'Tyre change' } }),
  'POST /api/maintenance/:id/close': async () => ({ path: `/api/maintenance/${(await insertMaintenance()).id}/close` }),

  'GET /api/fuel-logs':              async () => ({ path: '/api/fuel-logs' }),
  'POST /api/fuel-logs':             async () => ({ path: '/api/fuel-logs', body: { vehicle_id: (await insertVehicle()).id, liters: 30, cost: 3000, log_date: '2026-11-20' } }),
  'DELETE /api/fuel-logs/:id':       async () => ({ path: `/api/fuel-logs/${(await insertFuelLog()).id}` }),

  'GET /api/expenses':               async () => ({ path: '/api/expenses' }),
  'POST /api/expenses':              async () => ({ path: '/api/expenses', body: { vehicle_id: (await insertVehicle()).id, type: 'Toll', amount: 300, expense_date: '2026-11-20' } }),
  'DELETE /api/expenses/:id':        async () => ({ path: `/api/expenses/${(await insertExpense()).id}` }),

  'GET /api/reports/dashboard':      async () => ({ path: '/api/reports/dashboard' }),
  'GET /api/reports/summary':        async () => ({ path: '/api/reports/summary' }),
  'GET /api/reports/csv':            async () => ({ path: '/api/reports/csv' }),
  'GET /api/reports/trips':          async () => ({ path: '/api/reports/trips' }),

  // Stage 4.1
  'GET /api/users':                  async () => ({ path: '/api/users' }),
  'PUT /api/users/:id':              async () => ({ path: `/api/users/${(await otherUser()).id}`, body: { role: 'SafetyOfficer' } }),
  'POST /api/users/:id/deactivate':  async () => ({ path: `/api/users/${(await otherUser()).id}/deactivate` }),
  'POST /api/users/:id/activate':    async () => ({ path: `/api/users/${(await otherUser({ active: false })).id}/activate` }),
  'GET /api/invites':                async () => ({ path: '/api/invites' }),
  'POST /api/invites':               async () => ({ path: '/api/invites', body: { name: 'New Person', email: `new${++n}@test.local`, role: 'Driver' } }),
  'POST /api/invites/:id/revoke':    async () => ({ path: `/api/invites/${(await insertInvite({ by: await otherUser({ role: 'FleetManager' }) })).id}/revoke` }),

  // Stage 4.2
  'GET /api/audit':                  async () => ({ path: '/api/audit' }),

  // Stage 4.3: a Driver asks to cancel a trip, a Safety Officer to archive a driver.
  'GET /api/requests':               async () => ({ path: '/api/requests' }),
  'POST /api/requests':              async role => (role === 'Driver'
    ? { path: '/api/requests', body: { type: 'cancel_trip', target_id: (await insertTrip()).id, reason: 'Load postponed' } }
    : { path: '/api/requests', body: { type: 'archive_driver', target_id: (await insertDriver()).id, reason: 'Left the company' } }),
  'POST /api/requests/:id/approve':  async () => ({ path: `/api/requests/${(await insertRequest()).id}/approve`, body: { note: 'OK' } }),
  'POST /api/requests/:id/reject':   async () => ({ path: `/api/requests/${(await insertRequest()).id}/reject`, body: {} }),
};

module.exports = CASES;
