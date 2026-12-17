// Stage 2.5 — draft trips: edit, cancel, delete, double-booking warnings, dispatch re-checks.
const request = require('supertest');
const app     = require('../app');
const { pool, resetDb, createUser, insertVehicle, insertDriver, insertTrip, getRow } = require('./helpers');

let fm;
beforeEach(async () => {
  await resetDb();
  fm = { Authorization: `Bearer ${(await createUser()).token}` };
});
afterAll(() => pool.end());

const send = (method, path, body) => request(app)[method](path).set(fm).send(body);
const setStatus = (table, id, status) => pool.execute(`UPDATE ${table} SET status = ? WHERE id = ?`, [status, id]);

describe('edit a draft', () => {
  test('changes the route, cargo and revenue', async () => {
    const trip = await insertTrip();
    const res = await send('put', `/api/trips/${trip.id}`, { destination: 'Hassan', cargo_weight: 800, revenue: 15000 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ source: 'Bengaluru', destination: 'Hassan', status: 'Draft' });
    expect(Number(res.body.revenue)).toBe(15000);
  });

  test('only drafts can be edited', async () => {
    const trip = await insertTrip({ status: 'Dispatched' });
    const res = await send('put', `/api/trips/${trip.id}`, { revenue: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Only draft trips can be edited; this one is Dispatched.');
  });

  test('a newly chosen vehicle must be Available', async () => {
    const trip = await insertTrip();
    const busy = await insertVehicle({ status: 'In Shop', name: 'Eicher' });
    const res = await send('put', `/api/trips/${trip.id}`, { vehicle_id: busy.id });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(`Eicher (${busy.registration_number}) is In Shop, so it can't be put on a trip. Close its open maintenance first.`);
  });

  test('keeping the same vehicle is fine even if it is busy now (dispatch checks again)', async () => {
    const trip = await insertTrip();
    await setStatus('vehicles', trip.vehicle.id, 'In Shop');
    const res = await send('put', `/api/trips/${trip.id}`, { revenue: 13000 });
    expect(res.status).toBe(200);
    expect(res.body.warnings).toEqual([
      `Tata Ace (${trip.vehicle.registration_number}) is In Shop right now; it can't be dispatched until it is Available.`,
    ]);
  });

  test('cargo is checked against the vehicle again', async () => {
    const trip = await insertTrip();
    const res = await send('put', `/api/trips/${trip.id}`, { cargo_weight: 1500 });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(`Cargo Weight: 1,500 kg is more than Tata Ace (${trip.vehicle.registration_number}) can carry (1,000 kg).`);
  });

  test('a newly chosen driver must be Available', async () => {
    const trip = await insertTrip();
    const off = await insertDriver({ name: 'Meena', status: 'Off Duty' });
    const res = await send('put', `/api/trips/${trip.id}`, { driver_id: off.id });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("Meena is Off Duty, so they can't be put on a trip. Mark them Available first.");
  });
});

describe('cancel and delete', () => {
  test('a draft can be cancelled; the vehicle and driver are untouched', async () => {
    const trip = await insertTrip();
    const res = await send('post', `/api/trips/${trip.id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Cancelled');
    expect((await getRow('vehicles', trip.vehicle.id)).status).toBe('Available');
    expect((await getRow('drivers', trip.driver.id)).status).toBe('Available');
  });

  test('a draft can be deleted', async () => {
    const trip = await insertTrip();
    const res = await send('delete', `/api/trips/${trip.id}`);
    expect(res.status).toBe(200);
    expect(res.body.message).toBe(`Draft trip #${trip.id} deleted.`);
    expect(await getRow('trips', trip.id)).toBeUndefined();
  });

  test.each([
    ['Dispatched', 'Only draft trips can be deleted; this one is Dispatched. Cancel it instead.'],
    ['Completed',  'Only draft trips can be deleted; this one is Completed. It is kept for reports.'],
    ['Cancelled',  'Only draft trips can be deleted; this one is Cancelled. It is kept for reports.'],
  ])('a %s trip cannot be deleted', async (status, message) => {
    const trip = await insertTrip({ status });
    const res = await send('delete', `/api/trips/${trip.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(message);
  });
});

describe('double-booking warnings', () => {
  test('two drafts on the same vehicle and driver warn on both, but are allowed', async () => {
    const first = await insertTrip();
    const res = await send('post', '/api/trips', {
      source: 'Pune', destination: 'Nashik', vehicle_id: first.vehicle.id, driver_id: first.driver.id, cargo_weight: 100,
    });
    expect(res.status).toBe(201);
    const reg = first.vehicle.registration_number;
    expect(res.body.warnings).toEqual([
      `Tata Ace (${reg}) is also on draft trip #${first.id}.`,
      `Ravi Kumar is also on draft trip #${first.id}.`,
    ]);
    const list = await send('get', '/api/trips');
    const other = list.body.find(t => t.id === first.id);
    expect(other.warnings).toEqual([
      `Tata Ace (${reg}) is also on draft trip #${res.body.id}.`,
      `Ravi Kumar is also on draft trip #${res.body.id}.`,
    ]);
  });

  test('once one is dispatched, the other draft warns that the vehicle is busy', async () => {
    const first = await insertTrip();
    const second = await insertTrip({ vehicle: first.vehicle, driver: await insertDriver() });
    await send('post', `/api/trips/${first.id}/dispatch`);
    const res = await send('get', `/api/trips/${second.id}`);
    expect(res.body.warnings).toEqual([
      `Tata Ace (${first.vehicle.registration_number}) is On Trip right now; it can't be dispatched until it is Available.`,
    ]);
    const dispatch = await send('post', `/api/trips/${second.id}/dispatch`);
    expect(dispatch.status).toBe(409);
    expect(dispatch.body.error).toBe("This vehicle is On Trip, so it can't be dispatched on a trip. Complete or cancel its trip first.");
  });

  test('trips that are not drafts carry no warnings', async () => {
    const trip = await insertTrip({ status: 'Completed' });
    const res = await send('get', `/api/trips/${trip.id}`);
    expect(res.body.warnings).toEqual([]);
  });
});

describe('dispatch re-checks what changed since the draft', () => {
  test('a driver suspended after the draft was made', async () => {
    const trip = await insertTrip();
    await setStatus('drivers', trip.driver.id, 'Suspended');
    const res = await send('post', `/api/trips/${trip.id}/dispatch`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("This driver is Suspended, so they can't be dispatched on a trip. Reinstate them first.");
    expect((await getRow('vehicles', trip.vehicle.id)).status).toBe('Available'); // nothing half-done
  });

  test("a driver's licence that expired after the draft was made", async () => {
    const trip = await insertTrip();
    await pool.execute("UPDATE drivers SET license_expiry = '2020-01-01' WHERE id = ?", [trip.driver.id]);
    const res = await send('post', `/api/trips/${trip.id}/dispatch`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("Ravi Kumar's licence has expired. Update the licence expiry or pick another driver.");
  });

  test("a vehicle's capacity lowered below the cargo after the draft was made", async () => {
    const trip = await insertTrip();
    await pool.execute('UPDATE vehicles SET max_load_capacity = 300 WHERE id = ?', [trip.vehicle.id]);
    const res = await send('post', `/api/trips/${trip.id}/dispatch`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(`Cargo Weight: 500 kg is more than Tata Ace (${trip.vehicle.registration_number}) can carry (300 kg).`);
  });

  test('a vehicle retired after the draft was made', async () => {
    const trip = await insertTrip();
    await send('post', `/api/vehicles/${trip.vehicle.id}/status`, { status: 'Retired' });
    const res = await send('post', `/api/trips/${trip.id}/dispatch`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("This vehicle is Retired, so it can't be dispatched on a trip. Reinstate it first.");
  });
});
