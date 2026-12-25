/**
 * Step 6.7 live demo: one-click login per role, and the nightly reset that reloads
 * the reference dataset. Both stay shut unless DEMO_MODE=true (and, for the reset,
 * a long enough DEMO_RESET_TOKEN), so a real fleet's server can never be wiped.
 */
const request  = require('supertest');
const jwt      = require('jsonwebtoken');
const app      = require('../app');
const data     = require('../seeds/reference');
const expected = require('../seeds/reference-expected');
const { loadReference } = require('../scripts/seed-reference');
const { setup } = require('../scripts/db-setup');
const { connect } = require('../scripts/migrate');
const { pool, resetDb, insertVehicle } = require('./helpers');

const TOKEN = 'x'.repeat(40);
const ROLES = ['FleetManager', 'Driver', 'SafetyOfficer', 'FinancialAnalyst'];

const demoLogin = role => request(app).post('/api/demo/login').send({ role });
const reset     = (header = `Bearer ${TOKEN}`) => {
  const req = request(app).post('/api/demo/reset');
  return header ? req.set('Authorization', header) : req;
};
const count = async table => (await pool.query(`SELECT COUNT(*) AS n FROM ${table}`))[0][0].n;

const saved = {};
beforeEach(async () => {
  await resetDb();
  for (const k of ['DEMO_MODE', 'DEMO_RESET_TOKEN']) saved[k] = process.env[k];
  delete process.env.DEMO_MODE;
  delete process.env.DEMO_RESET_TOKEN;
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
afterAll(() => pool.end());

describe('demo mode off (the default)', () => {
  test('GET /api/demo says the demo is off, and nothing else', async () => {
    const res = await request(app).get('/api/demo');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ enabled: false });
  });

  test('one-click login is refused even when the demo users exist', async () => {
    await loadReference(pool, { hashRounds: 4 });
    const res = await demoLogin('FleetManager');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/not available/);
  });

  test('reset is refused even with the right token, and changes nothing', async () => {
    process.env.DEMO_RESET_TOKEN = TOKEN;
    await insertVehicle();
    const res = await reset();
    expect(res.status).toBe(404);
    expect(await count('vehicles')).toBe(1);
  });
});

describe('one-click demo login (DEMO_MODE=true)', () => {
  beforeEach(() => { process.env.DEMO_MODE = 'true'; });

  test('GET /api/demo lists the four roles with a line on what each can do', async () => {
    await loadReference(pool, { hashRounds: 4 });
    const res = await request(app).get('/api/demo');
    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(true);
    expect(res.body.roles.map(r => r.role)).toEqual(ROLES);
    for (const r of res.body.roles) {
      expect(r.label).toEqual(expect.any(String));
      expect(r.summary.length).toBeGreaterThan(20);
    }
    expect(Date.now() - new Date(res.body.loadedAt).getTime()).toBeLessThan(60_000);
  });

  test('before any demo data is loaded, loadedAt is null and login asks to wait', async () => {
    expect((await request(app).get('/api/demo')).body.loadedAt).toBeNull();
    const res = await demoLogin('Driver');
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/Try again/);
  });

  test.each(ROLES)('%s: one click signs in as that role, marked as a demo session', async role => {
    await loadReference(pool, { hashRounds: 4 });
    const res = await demoLogin(role);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role, email: data.users.find(u => u.role === role).email, demo: true });

    const claims = jwt.verify(res.body.token, process.env.JWT_SECRET);
    expect(claims).toMatchObject({ role, demo: true });
    expect(claims.exp - claims.iat).toBe(12 * 3600);

    const dash = await request(app).get('/api/reports/dashboard').set('Authorization', `Bearer ${res.body.token}`);
    expect(dash.status).toBe(200);
  });

  test('a demo session has its role\'s permissions, no more', async () => {
    await loadReference(pool, { hashRounds: 4 });
    const driver = (await demoLogin('Driver')).body.token;
    const add = await request(app).post('/api/vehicles').set('Authorization', `Bearer ${driver}`)
      .send({ registration_number: 'KA01ZZ0001', name: 'X', type: 'Van' });
    expect(add.status).toBe(403);

    const manager = (await demoLogin('FleetManager')).body.token;
    const list = await request(app).get('/api/vehicles').set('Authorization', `Bearer ${manager}`);
    expect(list.body).toHaveLength(data.vehicles.length);
  });

  test('an unknown role is a 400 naming the field', async () => {
    const res = await demoLogin('Admin');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^Role: must be one of/);
  });

  test('a normal password login is not marked as demo', async () => {
    await loadReference(pool, { hashRounds: 4 });
    const res = await request(app).post('/api/auth/login').send({ email: 'manager@reference.test', password: data.DEFAULT_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user.demo).toBeUndefined();
    expect(jwt.decode(res.body.token).demo).toBeUndefined();
  });
});

describe('nightly reset (POST /api/demo/reset)', () => {
  beforeEach(() => {
    process.env.DEMO_MODE = 'true';
    process.env.DEMO_RESET_TOKEN = TOKEN;
  });

  test('without DEMO_RESET_TOKEN, or with one shorter than 32 characters, the route is off', async () => {
    delete process.env.DEMO_RESET_TOKEN;
    expect((await reset()).status).toBe(404);
    process.env.DEMO_RESET_TOKEN = 'short-token';
    expect((await reset('Bearer short-token')).status).toBe(404);
  });

  test.each([
    ['no header', null],
    ['a wrong token', `Bearer ${'y'.repeat(40)}`],
    ['the token without "Bearer "', TOKEN],
    ['a prefix of the token', `Bearer ${TOKEN.slice(0, 39)}`],
  ])('%s → 401, data untouched', async (_label, header) => {
    await insertVehicle();
    const res = await reset(header);
    expect(res.status).toBe(401);
    expect(await count('vehicles')).toBe(1);
  });

  test('throws away what visitors changed and reloads the reference dataset exactly', async () => {
    await loadReference(pool, { hashRounds: 4 });
    await insertVehicle({ registration_number: 'KA01VS0001', name: 'Visitor van' });
    await pool.query("UPDATE vehicles SET status = 'Retired' WHERE registration_number = 'KA01AB1001'");

    const res = await reset();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', loaded: { vehicles: 5, drivers: 3, trips: 20, users: 4 } });

    expect(await count('vehicles')).toBe(5);
    expect(await count('trips')).toBe(20);
    expect(await count('users')).toBe(4);
    const [[visitor]] = await pool.query("SELECT COUNT(*) AS n FROM vehicles WHERE registration_number = 'KA01VS0001'");
    expect(visitor.n).toBe(0);

    // Every report number is back to the hand-worked totals.
    const { token } = (await demoLogin('FinancialAnalyst')).body;
    const summary = await request(app).get('/api/reports/summary').set('Authorization', `Bearer ${token}`);
    expect(summary.body.totals).toEqual(expected.totals);
  });

  test('works on an empty database too (the first run after setup)', async () => {
    const res = await reset();
    expect(res.status).toBe(200);
    expect((await demoLogin('SafetyOfficer')).status).toBe(200);
  });

  test('two resets at once: one runs, the other is told to wait', async () => {
    const statuses = (await Promise.all([reset(), reset()])).map(r => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(await count('vehicles')).toBe(5);
  });

  test('a reset that fails part-way keeps the old data (one transaction)', async () => {
    await insertVehicle({ registration_number: 'KA01VS0002' });
    await expect(loadReference(pool, { hashRounds: 4, reset: true, password: { not: 'a string' } })).rejects.toThrow();
    expect(await count('vehicles')).toBe(1);
  });
});

describe('npm run db:setup', () => {
  test('on an already set-up database it changes nothing (safe to run again)', async () => {
    const conn = await connect();
    try {
      expect(await setup(conn)).toEqual({ loadedBaseline: false, migrations: [] });
    } finally {
      await conn.end();
    }
  });
});
