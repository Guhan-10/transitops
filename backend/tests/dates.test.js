// DATE columns (licence expiry, fuel and expense dates) must come back exactly as saved.
// The suite runs in India time (tests/env.js sets TZ) because in UTC the old bug can't show:
// mysql2 turned '2026-11-26' into local midnight, which JSON then wrote as 2026-11-25T18:30Z.
const request = require('supertest');
const app     = require('../app');
const { pool, resetDb, createUser, insertVehicle, insertDriver, insertTrip } = require('./helpers');
const { today } = require('../dates');

let fm;
beforeEach(async () => {
  await resetDb();
  fm = { Authorization: `Bearer ${(await createUser()).token}` };
});
afterAll(() => pool.end());

const send = (method, path, body) => request(app)[method](path).set(fm).send(body);

test('the suite really runs in India time', () => {
  expect(new Date('2026-01-01T00:00:00Z').getTimezoneOffset()).toBe(-330);
});

test('an expense date comes back as the same day', async () => {
  const v = await insertVehicle();
  const res = await send('post', '/api/expenses', { vehicle_id: v.id, type: 'Toll', amount: 275, expense_date: '2026-11-26' });
  expect(res.body.expense_date).toBe('2026-11-26');
  expect((await send('get', '/api/expenses')).body[0].expense_date).toBe('2026-11-26');
});

test('a fuel log date comes back as the same day', async () => {
  const v = await insertVehicle();
  await send('post', '/api/fuel-logs', { vehicle_id: v.id, liters: 10, cost: 950, log_date: '2026-11-26' });
  expect((await send('get', '/api/fuel-logs')).body[0].log_date).toBe('2026-11-26');
});

test('editing a driver keeps the licence expiry (it used to move back a day per edit)', async () => {
  const d = await insertDriver({ license_expiry: '2029-03-31' });
  const before = (await send('get', `/api/drivers/${d.id}`)).body;
  expect(before.license_expiry).toBe('2029-03-31');
  // What the edit form sends back: the expiry as shown, plus a changed field.
  await send('put', `/api/drivers/${d.id}`, { license_expiry: before.license_expiry.slice(0, 10), contact_number: '9000000001' });
  expect((await send('get', `/api/drivers/${d.id}`)).body.license_expiry).toBe('2029-03-31');
});

test('a licence that expires today still allows a trip today', async () => {
  const trip = await insertTrip();
  await pool.execute('UPDATE drivers SET license_expiry = ? WHERE id = ?', [today(), trip.driver.id]);
  const res = await send('post', `/api/trips/${trip.id}/dispatch`);
  expect(res.status).toBe(200);
});

test("completing a trip logs fuel on today's date in India", async () => {
  const trip = await insertTrip({ status: 'Dispatched' });
  await send('post', `/api/trips/${trip.id}/complete`, { final_odometer: 5100, fuel_consumed: 9 });
  const [[log]] = await pool.query('SELECT log_date FROM fuel_logs WHERE trip_id = ?', [trip.id]);
  expect(log.log_date).toBe(today());
});

describe('today()', () => {
  test.each([
    ['2026-12-17T18:29:00Z', '2026-12-17'],  // 23:59 in India
    ['2026-12-17T18:30:00Z', '2026-12-18'],  // midnight in India, still the 17th in UTC
    ['2026-12-17T00:00:00Z', '2026-12-17'],  // 05:30 in India
  ])('at %s it is %s in India', (instant, day) => {
    expect(today(new Date(instant))).toBe(day);
  });
});

describe('timestamps (created_at, closed_at, completed_at …) are the real moment', () => {
  const closeToNow = iso => Math.abs(new Date(iso).getTime() - Date.now()) < 60_000;

  test('opening and closing a maintenance job', async () => {
    const v = await insertVehicle();
    const opened = await send('post', '/api/maintenance', { vehicle_id: v.id, description: 'Oil' });
    expect(closeToNow(opened.body.created_at)).toBe(true);
    await send('post', `/api/maintenance/${opened.body.id}/close`);
    const [job] = (await send('get', '/api/maintenance')).body;
    expect(closeToNow(job.closed_at)).toBe(true);
  });

  test('dispatching and completing a trip', async () => {
    const trip = await insertTrip();
    await send('post', `/api/trips/${trip.id}/dispatch`);
    const done = await send('post', `/api/trips/${trip.id}/complete`, { final_odometer: 5100, fuel_consumed: 9 });
    expect(closeToNow(done.body.dispatched_at)).toBe(true);
    expect(closeToNow(done.body.completed_at)).toBe(true);
  });
});
