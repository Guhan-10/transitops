/**
 * Stage 1.1 + 1.2: the permission matrix matches the code, and every
 * endpoint × role cell returns 200/201 (allowed) or 403 (forbidden).
 */
const request = require('supertest');
const app     = require('../app');
const { ROLES, PERMISSIONS } = require('../permissions');
const { currentDoc, withMatrix, renderJson, currentJson } = require('../scripts/permissions-doc');
const {
  pool, resetDb, createUser, insertVehicle, insertDriver,
  insertTrip, insertFuelLog, insertExpense, insertMaintenance, routesInCode, archive } = require('./helpers');

afterAll(() => pool.end());

const PROTECTED = Object.keys(PERMISSIONS).filter(k => !PERMISSIONS[k].public);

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
};

describe('matrix matches the code (1.1 verification)', () => {
  test('every endpoint in the code appears in the matrix, and nothing extra', () => {
    const inCode = routesInCode().map(r => r.key).sort();
    expect(inCode).toEqual(Object.keys(PERMISSIONS).sort());
  });

  test('every protected route is guarded by permit() with its own matrix entry', () => {
    for (const { key, handlers } of routesInCode()) {
      const guards = handlers.filter(h => h.permissionKey).map(h => h.permissionKey);
      expect({ key, guards }).toEqual({ key, guards: PERMISSIONS[key].public ? [] : [key] });
    }
  });

  test('every protected endpoint has a test case', () => {
    expect(Object.keys(CASES).sort()).toEqual([...PROTECTED].sort());
  });

  test('docs/PERMISSIONS.md is up to date (npm run permissions:doc)', () => {
    const doc = currentDoc();
    expect(doc).toBe(withMatrix(doc));
  });

  test('frontend/src/generated/permissions.json is up to date (npm run permissions:doc)', () => {
    expect(currentJson()).toBe(renderJson());
  });
});

describe('every endpoint × role (1.2 verification)', () => {
  beforeEach(resetDb);

  const cells = PROTECTED.flatMap(key => ROLES.map(role => [key, role, PERMISSIONS[key].roles.includes(role)]));

  test.each(cells)('%s as %s → allowed: %s', async (key, role, allowed) => {
    const { token } = await createUser({ role });
    const { path, body } = await CASES[key]();
    const method = key.split(' ')[0].toLowerCase();

    const res = await request(app)[method](path).set('Authorization', `Bearer ${token}`).send(body);

    if (allowed) {
      if (![200, 201].includes(res.status)) {
        throw new Error(`expected 200 or 201, got ${res.status}: ${JSON.stringify(res.body)}`);
      }
    } else {
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/can't .+\. Only .+ can\./);
    }
  });

  test('the 403 message names the role and the action', async () => {
    const { token } = await createUser({ role: 'Driver' });
    const res = await request(app).post('/api/vehicles').set('Authorization', `Bearer ${token}`)
      .send({ registration_number: 'X', name: 'X', type: 'X' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("A Driver can't add vehicles. Only Fleet Manager can.");
  });

  test('a forbidden request changes nothing', async () => {
    const { token } = await createUser({ role: 'FinancialAnalyst' });
    const v = await insertVehicle();
    await request(app).delete(`/api/vehicles/${v.id}`).set('Authorization', `Bearer ${token}`);
    const [[row]] = await pool.execute('SELECT id FROM vehicles WHERE id = ?', [v.id]);
    expect(row).toBeDefined();
  });
});
