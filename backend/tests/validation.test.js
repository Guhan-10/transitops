/**
 * Stage 1.4: every write route rejects invalid input with a 400 that names the field.
 */
const request = require('supertest');
const app     = require('../app');
const { PERMISSIONS } = require('../permissions');
const { isIndianRegistration, normalizePlate, isValidDate, normalizeMobile } = require('../middleware/validate');
const {
  pool, resetDb, createUser, insertVehicle, insertDriver, insertTrip, insertMaintenance, getRow, routesInCode,
} = require('./helpers');

let auth;
beforeEach(async () => {
  await resetDb();
  const { token } = await createUser({ role: 'FleetManager' });
  auth = { Authorization: `Bearer ${token}` };
});
afterAll(() => pool.end());

const send = (method, path, body) => request(app)[method](path).set(auth).send(body);

describe('format helpers', () => {
  test.each(['KA01AB1234', 'ka 01 ab 1234', 'MH-12-DE-1433', 'DL3CAF0001', 'TN09BX4567', 'GJ1A123', '22BH1234AA', 'up 32 at 0001'])(
    '%s is a valid Indian registration', plate => expect(isIndianRegistration(normalizePlate(plate))).toBe(true)
  );

  test.each(['KZ01AB1234', 'ABC123', 'KA01AB12345', '1234', 'KA', '22XY1234AA', 'KA01AB'])(
    '%s is not a valid Indian registration', plate => expect(isIndianRegistration(normalizePlate(plate))).toBe(false)
  );

  test.each([['2026-02-28', true], ['2028-02-29', true], ['2026-02-30', false], ['2026-13-01', false], ['01-12-2026', false], ['2026-1-5', false]])(
    'date %s valid: %s', (str, ok) => expect(isValidDate(str)).toBe(ok)
  );

  test.each([['9876543210', '9876543210'], ['+91 98765 43210', '9876543210'], ['098765-43210', '9876543210'], ['5876543210', null], ['98765', null]])(
    'mobile %s → %s', (raw, out) => expect(normalizeMobile(raw)).toBe(out)
  );
});

// [description, method, path (or async builder), body, field, problem the message must contain]
const RULES = [
  ['vehicle registration format',   'post', '/api/vehicles', { registration_number: 'KZ99', name: 'V', type: 'Van' }, 'registration_number', 'Registration Number: use the Indian format'],
  ['vehicle name required',         'post', '/api/vehicles', { registration_number: 'KA01AB1234', type: 'Van' }, 'name', 'Vehicle Name: is required'],
  ['vehicle name length',           'post', '/api/vehicles', { registration_number: 'KA01AB1234', name: 'x'.repeat(121), type: 'Van' }, 'name', 'Vehicle Name: must be 120 characters or fewer'],
  ['negative load capacity',        'post', '/api/vehicles', { registration_number: 'KA01AB1234', name: 'V', type: 'Van', max_load_capacity: -5 }, 'max_load_capacity', "Max Load Capacity (kg): can't be negative"],
  ['negative odometer',             'post', '/api/vehicles', { registration_number: 'KA01AB1234', name: 'V', type: 'Van', odometer: '-1' }, 'odometer', "Current Odometer: can't be negative"],
  ['negative acquisition cost',     'post', '/api/vehicles', { registration_number: 'KA01AB1234', name: 'V', type: 'Van', acquisition_cost: -100 }, 'acquisition_cost', "Acquisition Cost (₹): can't be negative"],
  ['non-numeric odometer',          'post', '/api/vehicles', { registration_number: 'KA01AB1234', name: 'V', type: 'Van', odometer: '12km' }, 'odometer', 'Current Odometer: must be a number'],
  ['implausibly large capacity',    'post', '/api/vehicles', { registration_number: 'KA01AB1234', name: 'V', type: 'Van', max_load_capacity: 1000000 }, 'max_load_capacity', 'must be 1,00,000 or less'],
  ['unknown vehicle status',        'post', '/api/vehicles', { registration_number: 'KA01AB1234', name: 'V', type: 'Van', status: 'Parked' }, 'status', 'Status: must be one of'],

  ['driver licence shape',          'post', '/api/drivers', { name: 'D', license_number: '12', license_category: 'LMV', license_expiry: '2030-01-01' }, 'license_number', 'License Number: enter the licence number as printed'],
  ['driver licence expiry is real', 'post', '/api/drivers', { name: 'D', license_number: 'KA0120190001234', license_category: 'LMV', license_expiry: '2030-02-30' }, 'license_expiry', 'License Expiry: enter a real date'],
  ['driver mobile format',          'post', '/api/drivers', { name: 'D', license_number: 'KA0120190001234', license_category: 'LMV', license_expiry: '2030-01-01', contact_number: '12345' }, 'contact_number', 'Contact Number: enter a 10-digit Indian mobile number'],
  ['safety score above 100',        'post', '/api/drivers', { name: 'D', license_number: 'KA0120190001234', license_category: 'LMV', license_expiry: '2030-01-01', safety_score: 101 }, 'safety_score', 'Safety Score: must be 100 or less'],

  ['trip vehicle must be chosen',   'post', '/api/trips', { source: 'A', destination: 'B', vehicle_id: '', driver_id: 1 }, 'vehicle_id', 'Vehicle: is required'],
  ['trip vehicle id is a number',   'post', '/api/trips', { source: 'A', destination: 'B', vehicle_id: 'abc', driver_id: 1 }, 'vehicle_id', 'Vehicle: choose one from the list'],
  ['negative cargo',                'post', '/api/trips', { source: 'A', destination: 'B', vehicle_id: 1, driver_id: 1, cargo_weight: -10 }, 'cargo_weight', "Cargo Weight (kg): can't be negative"],
  ['negative revenue',              'post', '/api/trips', { source: 'A', destination: 'B', vehicle_id: 1, driver_id: 1, revenue: -1 }, 'revenue', "Expected Revenue (₹): can't be negative"],
  ['negative final odometer',       'post', async () => `/api/trips/${(await insertTrip({ status: 'Dispatched' })).id}/complete`, { final_odometer: -1, fuel_consumed: 10 }, 'final_odometer', "Final Odometer Reading: can't be negative"],
  ['fuel consumed required',        'post', async () => `/api/trips/${(await insertTrip({ status: 'Dispatched' })).id}/complete`, { final_odometer: 6000 }, 'fuel_consumed', 'Fuel Consumed (liters): is required'],

  ['maintenance description',       'post', '/api/maintenance', { vehicle_id: 1, description: '   ' }, 'description', 'Description: is required'],
  ['negative maintenance cost',     'post', '/api/maintenance', { vehicle_id: 1, description: 'Oil', cost: -50 }, 'cost', "Estimated Cost (₹): can't be negative"],

  ['zero litres',                   'post', '/api/fuel-logs', { vehicle_id: 1, liters: 0, cost: 100, log_date: '2026-11-01' }, 'liters', 'Liters: must be more than 0'],
  ['negative fuel cost',            'post', '/api/fuel-logs', { vehicle_id: 1, liters: 10, cost: -100, log_date: '2026-11-01' }, 'cost', "Cost (₹): can't be negative"],
  ['fuel date is real',             'post', '/api/fuel-logs', { vehicle_id: 1, liters: 10, cost: 100, log_date: '31/11/2026' }, 'log_date', 'Date: enter a real date as YYYY-MM-DD'],
  ['fuel date in range',            'post', '/api/fuel-logs', { vehicle_id: 1, liters: 10, cost: 100, log_date: '1999-12-31' }, 'log_date', 'Date: enter a date between 2000 and 2100'],

  ['negative expense',              'post', '/api/expenses', { vehicle_id: 1, type: 'Toll', amount: -1, expense_date: '2026-11-01' }, 'amount', "Amount (₹): can't be negative"],
  ['expense type required',         'post', '/api/expenses', { vehicle_id: 1, amount: 10, expense_date: '2026-11-01' }, 'type', 'Expense Type: is required'],

  ['login email format',            'post', '/api/auth/login', { email: 'not-an-email', password: 'x' }, 'email', 'Email: enter a valid email address'],
];

describe('each rule returns 400 naming the field (1.4)', () => {
  test.each(RULES)('%s', async (_name, method, path, body, field, message) => {
    const url = typeof path === 'function' ? await path() : path;
    const res = await send(method, url, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(message);
    expect(Object.keys(res.body.fields)).toEqual([field]);
  });
});

// One input that must be refused, for every write route in the permission matrix.
const INVALID = {
  'POST /api/auth/login':            async () => ['/api/auth/login', {}],
  'POST /api/demo/login':            async () => ['/api/demo/login', { role: 'Admin' }],
  'POST /api/auth/invite-info':      async () => ['/api/auth/invite-info', {}],
  'POST /api/auth/accept-invite':    async () => ['/api/auth/accept-invite', { token: 'x', name: 'A', password: 'short' }],
  'PUT /api/users/:id':              async () => ['/api/users/1', { role: 'Boss' }],
  'POST /api/users/:id/deactivate':  async () => ['/api/users/abc/deactivate'],
  'POST /api/users/:id/activate':    async () => ['/api/users/0/activate'],
  'POST /api/invites':               async () => ['/api/invites', { name: 'X', email: 'not-an-email', role: 'Driver' }],
  'POST /api/invites/:id/revoke':    async () => ['/api/invites/x/revoke'],
  // Only a Driver or Safety Officer may ask, so this one is sent as a Driver.
  'POST /api/requests':              async () => ['/api/requests', { type: 'fire_everyone', target_id: 1, reason: 'x' },
    (await createUser({ role: 'Driver', email: 'asker@test.local' })).token],
  'POST /api/requests/:id/approve':  async () => ['/api/requests/1/approve', { note: 'x'.repeat(501) }],
  'POST /api/requests/:id/reject':   async () => ['/api/requests/-3/reject', {}],
  'POST /api/vehicles':              async () => ['/api/vehicles', {}],
  'PUT /api/vehicles/:id':           async () => [`/api/vehicles/${(await insertVehicle()).id}`, { odometer: -1 }],
  'DELETE /api/vehicles/:id':        async () => ['/api/vehicles/abc'],
  'POST /api/vehicles/:id/status':   async () => [`/api/vehicles/${(await insertVehicle()).id}/status`, { status: 'Parked' }],
  'POST /api/vehicles/:id/restore':  async () => ['/api/vehicles/abc/restore'],
  'POST /api/drivers':               async () => ['/api/drivers', {}],
  'PUT /api/drivers/:id':            async () => [`/api/drivers/${(await insertDriver()).id}`, { license_expiry: 'soon' }],
  'DELETE /api/drivers/:id':         async () => ['/api/drivers/0'],
  'POST /api/drivers/:id/status':    async () => [`/api/drivers/${(await insertDriver()).id}/status`, {}],
  'POST /api/drivers/:id/restore':   async () => ['/api/drivers/0/restore'],
  'POST /api/trips':                 async () => ['/api/trips', {}],
  'PUT /api/trips/:id':              async () => [`/api/trips/${(await insertTrip()).id}`, { cargo_weight: -5 }],
  'DELETE /api/trips/:id':           async () => ['/api/trips/x'],
  'POST /api/trips/:id/dispatch':    async () => ['/api/trips/-1/dispatch'],
  'POST /api/trips/:id/complete':    async () => [`/api/trips/${(await insertTrip({ status: 'Dispatched' })).id}/complete`, {}],
  'POST /api/trips/:id/cancel':      async () => ['/api/trips/1.5/cancel'],
  'POST /api/maintenance':           async () => ['/api/maintenance', {}],
  'POST /api/maintenance/:id/close': async () => ['/api/maintenance/x/close'],
  'POST /api/fuel-logs':             async () => ['/api/fuel-logs', {}],
  'DELETE /api/fuel-logs/:id':       async () => ['/api/fuel-logs/abc'],
  'POST /api/expenses':              async () => ['/api/expenses', {}],
  'DELETE /api/expenses/:id':        async () => ['/api/expenses/abc'],
};

describe('every write route rejects invalid input (Stage 1 gate)', () => {
  // Signup is always refused; the demo reset takes no input but its token (tests/demo.test.js).
  const NO_INPUT  = ['POST /api/auth/signup', 'POST /api/demo/reset'];
  const writeKeys = Object.keys(PERMISSIONS).filter(k => /^(POST|PUT|DELETE) /.test(k) && !NO_INPUT.includes(k));

  // Routes that take no body: their only input is the :id, checked by router.param
  const NO_BODY = [
    'POST /api/auth/signup', 'POST /api/demo/reset', 'POST /api/trips/:id/dispatch', 'POST /api/trips/:id/cancel', 'POST /api/maintenance/:id/close',
    'POST /api/vehicles/:id/restore', 'POST /api/drivers/:id/restore',
    'POST /api/users/:id/deactivate', 'POST /api/users/:id/activate', 'POST /api/invites/:id/revoke',
  ];

  test('every POST/PUT route that takes a body runs validateBody', () => {
    for (const { key, handlers } of routesInCode()) {
      if (!/^(POST|PUT) /.test(key) || NO_BODY.includes(key)) continue;
      expect({ key, validated: handlers.some(h => h.validatesBody) }).toEqual({ key, validated: true });
    }
  });

  test('every write route has an invalid-input case', () => {
    expect(Object.keys(INVALID).sort()).toEqual(writeKeys.sort());
  });

  test.each(writeKeys)('%s → 400 with a message', async key => {
    const [path, body, token] = await INVALID[key]();
    const method = key.split(' ')[0].toLowerCase();
    const res = token
      ? await request(app)[method](path).set('Authorization', `Bearer ${token}`).send(body)
      : await send(method, path, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
    expect(res.body.error.length).toBeGreaterThan(10);
  });
});

describe('cleaning and edge cases', () => {
  test('several bad fields are all named in one message', async () => {
    const res = await send('post', '/api/vehicles', { registration_number: 'bad', name: '', type: 'Van', odometer: -1 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^Please fix 3 fields\./);
    expect(Object.keys(res.body.fields).sort()).toEqual(['name', 'odometer', 'registration_number']);
  });

  test('registration numbers are stored in one format, so duplicates are caught', async () => {
    const res = await send('post', '/api/vehicles', { registration_number: 'ka-01 ab 1234', name: 'V', type: 'Van' });
    expect(res.status).toBe(201);
    expect(res.body.registration_number).toBe('KA01AB1234');

    const dup = await send('post', '/api/vehicles', { registration_number: 'KA 01 AB 1234', name: 'V2', type: 'Van' });
    expect(dup.status).toBe(409);
  });

  test('mobile numbers are stored as 10 digits', async () => {
    const res = await send('post', '/api/drivers', {
      name: 'D', license_number: 'ka-01 2019 0001234', license_category: 'LMV', license_expiry: '2030-01-01', contact_number: '+91 98765 43210',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ contact_number: '9876543210', license_number: 'KA0120190001234' });
  });

  test('blank optional numbers from a form are accepted (as the UI sends them)', async () => {
    const res = await send('post', '/api/vehicles', {
      registration_number: 'KA01AB1234', name: 'V', type: 'Van', region: '', max_load_capacity: '', odometer: '', acquisition_cost: '',
    });
    expect(res.status).toBe(201);
    expect(Number(res.body.odometer)).toBe(0);
    expect(res.body.region).toBeNull();
  });

  test('on edit, a blank optional number keeps its value and a blank required field is refused', async () => {
    const v = await insertVehicle({ odometer: 4321 });
    const ok = await send('put', `/api/vehicles/${v.id}`, { odometer: '', name: 'Renamed' });
    expect(ok.status).toBe(200);
    expect(Number((await getRow('vehicles', v.id)).odometer)).toBe(4321);

    const bad = await send('put', `/api/vehicles/${v.id}`, { name: '' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe("Vehicle Name: can't be empty.");
  });

  test('the whole vehicle object the edit form sends back is accepted', async () => {
    const v = await insertVehicle();
    const row = await getRow('vehicles', v.id); // DECIMALs come back as strings, e.g. "1000.00"
    const res = await send('put', `/api/vehicles/${v.id}`, { ...row, name: 'From edit form' });
    expect(res.status).toBe(200);
  });

  test('a vehicle id that does not exist is a 400, not a 500', async () => {
    const res = await send('post', '/api/fuel-logs', { vehicle_id: 9999, liters: 10, cost: 100, log_date: '2026-11-01' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^Vehicle: the selected record doesn't exist/);
  });

  test('an invalid record id is refused before anything is touched', async () => {
    const res = await send('delete', '/api/vehicles/1;DROP');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('"1;DROP" is not a valid record id.');
  });

  test('a maintenance record still closes when the id is valid', async () => {
    const m = await insertMaintenance();
    const res = await send('post', `/api/maintenance/${m.id}/close`);
    expect(res.status).toBe(200);
  });
});
