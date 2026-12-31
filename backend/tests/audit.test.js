/**
 * Stage 4.2: the audit log. Gate: an audit entry for every write, checked by test.
 * Every protected write route (and the CSV export) is run once through the same cases as the
 * permission matrix, and must leave an entry naming who did it.
 */
const request = require('supertest');
const app     = require('../app');
const { PERMISSIONS } = require('../permissions');
const { ACTIONS } = require('../audit');
const CASES   = require('./cases');
const { pool, resetDb, createUser, insertVehicle, insertDriver, insertTrip, routesInCode } = require('./helpers');

beforeEach(resetDb);
afterAll(() => pool.end());

const entries = async () => (await pool.query('SELECT * FROM audit_log ORDER BY id'))[0];
const WRITES = Object.keys(PERMISSIONS).filter(k => !PERMISSIONS[k].public && /^(POST|PUT|DELETE) /.test(k));

describe('every write is logged (Stage 4 gate)', () => {
  test('every protected write route is in audit.js, and so is the CSV export', () => {
    expect(Object.keys(ACTIONS).sort()).toEqual([...WRITES, 'GET /api/reports/csv'].sort());
  });

  test('every audited route really runs the audit middleware for its own key', () => {
    for (const { key, handlers } of routesInCode()) {
      if (!(key in ACTIONS)) continue;
      expect({ key, audit: handlers.filter(h => h.auditKey).map(h => h.auditKey) }).toEqual({ key, audit: [key] });
    }
  });

  test.each([...WRITES, 'GET /api/reports/csv'])('%s leaves an entry naming who did it', async key => {
    const role = PERMISSIONS[key].roles[0];
    const { user, token } = await createUser({ role, email: `actor-${role}@test.local` });
    const { path, body } = await CASES[key](role);
    const before = (await entries()).length;

    const res = await request(app)[key.split(' ')[0].toLowerCase()](path).set('Authorization', `Bearer ${token}`).send(body);
    expect([200, 201]).toContain(res.status);

    const added = (await entries()).slice(before);
    expect(added.length).toBeGreaterThanOrEqual(1);
    const mine = added.filter(e => e.user_id === user.id);
    expect(mine.length).toBe(added.length);
    for (const e of mine) {
      expect(e).toMatchObject({ user_name: user.name, user_role: role });
      expect(e.summary.startsWith(user.name)).toBe(true);
      expect(e.action).toMatch(/^[a-z_]+\.[a-z_]+$/);
    }
  });
});

describe('what an entry records', () => {
  let fm;
  beforeEach(async () => { fm = await createUser({ role: 'FleetManager' }); });
  const send = (method, path, body) => request(app)[method](path).set('Authorization', `Bearer ${fm.token}`).send(body);

  test('a status change keeps only the changed field, old and new', async () => {
    const v = await insertVehicle({ registration_number: 'KA01AB7777', name: 'Ace' });
    await send('post', `/api/vehicles/${v.id}/status`, { status: 'Retired' });
    const [e] = await entries();
    expect(e).toMatchObject({
      action: 'vehicle.status', entity: 'vehicle', entity_id: v.id,
      summary: 'FleetManager User changed the status of Ace (KA01AB7777) (Available → Retired)',
      old_value: { status: 'Available' }, new_value: { status: 'Retired' },
    });
  });

  test('a create keeps the new record; a delete keeps the old one', async () => {
    const created = await send('post', '/api/vehicles', { registration_number: 'KA01AB8888', name: 'Van', type: 'Van' });
    await send('delete', `/api/vehicles/${created.body.id}`);
    const [add, del] = await entries();
    expect(add).toMatchObject({ action: 'vehicle.create', old_value: null });
    expect(add.new_value).toMatchObject({ registration_number: 'KA01AB8888', name: 'Van' });
    expect(del).toMatchObject({ action: 'vehicle.delete', new_value: null, summary: 'FleetManager User deleted Van (KA01AB8888)' });
    expect(del.old_value).toMatchObject({ registration_number: 'KA01AB8888' });
  });

  test('archiving says "archived" and records archived_at', async () => {
    const d = await insertDriver({ name: 'Old Hand' });
    await insertTrip({ status: 'Cancelled', driver: d });
    await send('delete', `/api/drivers/${d.id}`);
    const [e] = await entries();
    expect(e.action).toBe('driver.archive');
    expect(e.summary).toBe('FleetManager User archived Old Hand');
    expect(e.old_value).toEqual({ archived_at: null });
    expect(e.new_value.archived_at).toEqual(expect.any(String));
  });

  test('a role change is logged, and no password hash or invite token ever is', async () => {
    const { user } = await createUser({ role: 'Driver' });
    await send('put', `/api/users/${user.id}`, { role: 'SafetyOfficer' });
    const inv = await send('post', '/api/invites', { name: 'N', email: 'n@test.local', role: 'Driver' });
    const all = await entries();
    expect(all[0]).toMatchObject({ action: 'user.update', old_value: { role: 'Driver' }, new_value: { role: 'SafetyOfficer' } });
    expect(all[0].summary).toContain('(Driver → SafetyOfficer)');
    const text = JSON.stringify(all);
    expect(text).not.toMatch(/password_hash|token_hash/);
    expect(text).not.toContain(inv.body.token);
  });

  test('a refused change leaves no entry', async () => {
    const v = await insertVehicle({ status: 'On Trip' });
    const res = await send('post', `/api/vehicles/${v.id}/status`, { status: 'Retired' });
    expect(res.status).toBe(409);
    const bad = await send('post', '/api/vehicles', { registration_number: 'nope' });
    expect(bad.status).toBe(400);
    expect(await entries()).toHaveLength(0);
  });

  test('the CSV export is logged with its view', async () => {
    await send('get', '/api/reports/csv?view=trips');
    const [e] = await entries();
    expect(e).toMatchObject({ action: 'report.export', entity: 'report', summary: 'FleetManager User exported the trip profit report (CSV)' });
  });
});

describe('reading the log (GET /api/audit)', () => {
  let fm;
  beforeEach(async () => { fm = await createUser({ role: 'FleetManager' }); });
  const get = path => request(app).get(path).set('Authorization', `Bearer ${fm.token}`);
  const send = (method, path, body) => request(app)[method](path).set('Authorization', `Bearer ${fm.token}`).send(body);

  test("answers \"who changed this vehicle, and when?\" newest first", async () => {
    const a = await insertVehicle({ name: 'Alpha' });
    const b = await insertVehicle({ name: 'Bravo' });
    await send('put', `/api/vehicles/${a.id}`, { name: 'Alpha 2' });
    await send('post', `/api/vehicles/${b.id}/status`, { status: 'Retired' });
    await send('post', `/api/vehicles/${a.id}/status`, { status: 'Retired' });

    const res = await get(`/api/audit?entity=vehicle&entity_id=${a.id}`);
    expect(res.status).toBe(200);
    expect(res.body.map(e => e.action)).toEqual(['vehicle.status', 'vehicle.update']);
    expect(res.body[0]).toMatchObject({ user_name: 'FleetManager User', created_at: expect.any(String) });
  });

  test('search, limit and paging', async () => {
    for (const name of ['One', 'Two', 'Three']) await send('post', '/api/vehicles', { registration_number: `KA01AB${name.length}${name.charCodeAt(1)}`, name, type: 'Van' });
    expect((await get('/api/audit?q=Two')).body).toHaveLength(1);
    const page1 = (await get('/api/audit?limit=2')).body;
    expect(page1).toHaveLength(2);
    const page2 = (await get(`/api/audit?limit=2&before=${page1[1].id}`)).body;
    expect(page2).toHaveLength(1);
    expect(page2[0].id).toBeLessThan(page1[1].id);
  });

  test('bad filters are a 400', async () => {
    expect((await get('/api/audit?entity=spaceship')).status).toBe(400);
    expect((await get('/api/audit?entity_id=abc')).status).toBe(400);
  });

  test("entries can't be edited or deleted from the app: the API has no such route", () => {
    const auditRoutes = routesInCode().map(r => r.key).filter(k => k.includes('/api/audit'));
    expect(auditRoutes).toEqual(['GET /api/audit']);
    expect(Object.keys(PERMISSIONS).filter(k => k.includes('/api/audit'))).toEqual(['GET /api/audit']);
  });
});
