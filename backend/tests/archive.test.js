// Stage 2.6 — archive instead of delete.
const request = require('supertest');
const app     = require('../app');
const {
  pool, resetDb, createUser, insertVehicle, insertDriver, insertTrip, insertFuelLog, insertMaintenance, getRow, archive,
} = require('./helpers');

let fm;
beforeEach(async () => {
  await resetDb();
  fm = { Authorization: `Bearer ${(await createUser()).token}` };
});
afterAll(() => pool.end());

const send = (method, path, body) => request(app)[method](path).set(fm).send(body);

describe('delete or archive', () => {
  test('a vehicle with no history is deleted outright', async () => {
    const v = await insertVehicle({ name: 'Unused' });
    const res = await send('delete', `/api/vehicles/${v.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ archived: false, message: `Unused (${v.registration_number}) was deleted.` });
    expect(await getRow('vehicles', v.id)).toBeUndefined();
  });

  test('a vehicle with trips is archived, and its trips keep its name', async () => {
    const trip = await insertTrip({ status: 'Completed' });
    const res = await send('delete', `/api/vehicles/${trip.vehicle.id}`);
    expect(res.status).toBe(200);
    expect(res.body.archived).toBe(true);
    expect(res.body.message).toMatch(/was archived, not deleted/);
    expect((await getRow('vehicles', trip.vehicle.id)).archived_at).not.toBeNull();

    const t = await send('get', `/api/trips/${trip.id}`);
    expect(t.body).toMatchObject({ vehicle_name: 'Tata Ace', vehicle_archived: true });
  });

  test('fuel history alone is enough to archive rather than delete', async () => {
    const log = await insertFuelLog();
    const res = await send('delete', `/api/vehicles/${log.vehicle.id}`);
    expect(res.body.archived).toBe(true);
  });

  test('a driver with trips is archived; one without is deleted', async () => {
    const trip = await insertTrip({ status: 'Completed' });
    const fresh = await insertDriver({ name: 'New Hire' });
    expect((await send('delete', `/api/drivers/${trip.driver.id}`)).body.archived).toBe(true);
    expect((await send('delete', `/api/drivers/${fresh.id}`)).body).toEqual({ archived: false, message: 'New Hire was deleted.' });
  });

  test.each([
    ['On Trip',          async () => (await insertTrip({ status: 'Dispatched' })).vehicle, 'This vehicle is On Trip. Complete or cancel its trip first.'],
    ['open maintenance', async () => (await insertMaintenance()).vehicle,                  'This vehicle has open maintenance. Close it first.'],
  ])('a vehicle %s cannot be archived', async (_, make, message) => {
    const v = await make();
    const res = await send('delete', `/api/vehicles/${v.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(message);
  });

  test('a vehicle or driver on a draft trip cannot be archived', async () => {
    const trip = await insertTrip();
    let res = await send('delete', `/api/vehicles/${trip.vehicle.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(`This vehicle is on draft trip #${trip.id}. Edit or delete the draft first.`);
    res = await send('delete', `/api/drivers/${trip.driver.id}`);
    expect(res.body.error).toBe(`This driver is on draft trip #${trip.id}. Edit or delete the draft first.`);
  });

  test('a driver On Trip cannot be archived', async () => {
    const trip = await insertTrip({ status: 'Dispatched' });
    const res = await send('delete', `/api/drivers/${trip.driver.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('This driver is On Trip. Complete or cancel their trip first.');
  });
});

describe('archived records are hidden, read-only and restorable', () => {
  test('lists hide archived records unless asked', async () => {
    const kept = await insertVehicle({ name: 'Kept' });
    const gone = await insertVehicle({ name: 'Gone' });
    await archive('vehicles', gone.id);

    const names = async q => (await send('get', `/api/vehicles${q}`)).body.map(v => v.name).sort();
    expect(await names('')).toEqual(['Kept']);
    expect(await names('?archived=include')).toEqual(['Gone', 'Kept']);
    expect(await names('?archived=only')).toEqual(['Gone']);
    expect(kept.id).toBeTruthy();

    const d = await insertDriver();
    await archive('drivers', d.id);
    expect((await send('get', '/api/drivers')).body).toEqual([]);
    expect((await send('get', '/api/drivers?archived=include')).body).toHaveLength(1);
  });

  test('an archived vehicle or driver cannot be put on a new trip', async () => {
    const v = await insertVehicle({ name: 'Old' });
    const d = await insertDriver({ name: 'Former' });
    await archive('vehicles', v.id);
    let res = await send('post', '/api/trips', { source: 'A', destination: 'B', vehicle_id: v.id, driver_id: d.id });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(`Old (${v.registration_number}) is archived. Restore it on the Vehicles page first.`);

    const v2 = await insertVehicle();
    await archive('drivers', d.id);
    res = await send('post', '/api/trips', { source: 'A', destination: 'B', vehicle_id: v2.id, driver_id: d.id });
    expect(res.body.error).toBe('Former is archived. Restore them on the Drivers page first.');
  });

  test('an archived vehicle cannot be edited, retired or sent for maintenance', async () => {
    const v = await insertVehicle();
    await archive('vehicles', v.id);
    for (const [method, path, body] of [
      ['put',  `/api/vehicles/${v.id}`, { name: 'X' }],
      ['post', `/api/vehicles/${v.id}/status`, { status: 'Retired' }],
      ['post', '/api/maintenance', { vehicle_id: v.id, description: 'Oil' }],
    ]) {
      const res = await send(method, path, body);
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/is archived\. Restore it on the Vehicles page first\.$/);
    }
  });

  test('restore brings a vehicle back into lists', async () => {
    const trip = await insertTrip({ status: 'Completed' });
    await send('delete', `/api/vehicles/${trip.vehicle.id}`);
    const res = await send('post', `/api/vehicles/${trip.vehicle.id}/restore`);
    expect(res.status).toBe(200);
    expect(res.body.archived_at).toBeNull();
    expect((await send('get', '/api/vehicles')).body).toHaveLength(1);

    const again = await send('post', `/api/vehicles/${trip.vehicle.id}/restore`);
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/is not archived\.$/);
  });

  test('restore brings a driver back', async () => {
    const d = await insertDriver({ name: 'Back Again' });
    await archive('drivers', d.id);
    const res = await send('post', `/api/drivers/${d.id}/restore`);
    expect(res.status).toBe(200);
    expect(res.body.archived_at).toBeNull();
  });

  test('re-adding an archived registration points to the archived vehicle', async () => {
    const v = await insertVehicle({ registration_number: 'KA09XY4321' });
    await archive('vehicles', v.id);
    const res = await send('post', '/api/vehicles', { registration_number: 'KA09XY4321', name: 'Again', type: 'Van' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Registration number KA09XY4321 belongs to an archived vehicle. Restore it instead of adding it again.');
  });

  test('re-adding an archived licence points to the archived driver', async () => {
    const d = await insertDriver({ license_number: 'KA0120150007777' });
    await archive('drivers', d.id);
    const res = await send('post', '/api/drivers', { name: 'Again', license_number: 'KA0120150007777', license_category: 'LMV', license_expiry: '2030-01-01' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('License number KA0120150007777 belongs to an archived driver. Restore them instead of adding them again.');
  });
});

describe('reports and archived vehicles', () => {
  test('the dashboard counts only active vehicles; the summary keeps archived ones, flagged', async () => {
    await insertVehicle();
    const trip = await insertTrip({ status: 'Completed' });
    await send('delete', `/api/vehicles/${trip.vehicle.id}`);

    const dash = await send('get', '/api/reports/dashboard');
    expect(dash.body.total_vehicles).toBe(1);

    const summary = await send('get', '/api/reports/summary');
    expect(summary.body.vehicles).toHaveLength(2);
    expect(summary.body.vehicles.find(v => v.id === trip.vehicle.id).archived).toBe(true);

    const csv = await send('get', '/api/reports/csv');
    expect(csv.text).toContain('Available (archived)');
  });
});
