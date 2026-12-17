// Stage 2.4 — every status × event, allowed and blocked, plus the endpoints that use them.
const request = require('supertest');
const app     = require('../app');
const rules   = require('../status-rules');
const { renderDoc, renderJson, currentDoc, currentJson } = require('../scripts/rules-doc');
const { findProblems } = require('../scripts/check-status');
const {
  pool, resetDb, createUser, insertVehicle, insertDriver, insertTrip, insertMaintenance, getRow,
} = require('./helpers');

// The expected answer for every (status, event), written out by hand — not derived from
// status-rules.js — so a change to the rules has to be made in both places on purpose.
// '✗' = blocked; an object = depends on the context given.
const VEHICLE_EXPECTED = {
  'Available': { dispatch: 'On Trip', complete: '✗', cancel: '✗', maintenance_open: 'In Shop', maintenance_close: 'Available', retire: 'Retired', reinstate: '✗' },
  'On Trip':   { dispatch: '✗', complete: 'Available', cancel: 'Available', maintenance_open: '✗', maintenance_close: 'On Trip', retire: '✗', reinstate: '✗' },
  'In Shop':   { dispatch: '✗', complete: '✗', cancel: '✗', maintenance_open: 'In Shop', maintenance_close: { 0: 'Available', 1: 'In Shop' }, retire: 'Retired', reinstate: '✗' },
  'Retired':   { dispatch: '✗', complete: '✗', cancel: '✗', maintenance_open: '✗', maintenance_close: 'Retired', retire: '✗', reinstate: { 0: 'Available', 1: 'In Shop' } },
};
const DRIVER_EXPECTED = {
  'Available': { dispatch: 'On Trip', complete: '✗', cancel: '✗', off_duty: 'Off Duty', on_duty: '✗', suspend: 'Suspended', reinstate: '✗' },
  'On Trip':   { dispatch: '✗', complete: 'Available', cancel: 'Available', off_duty: '✗', on_duty: '✗', suspend: '✗', reinstate: '✗' },
  'Off Duty':  { dispatch: '✗', complete: '✗', cancel: '✗', off_duty: '✗', on_duty: 'Available', suspend: 'Suspended', reinstate: '✗' },
  'Suspended': { dispatch: '✗', complete: '✗', cancel: '✗', off_duty: '✗', on_duty: '✗', suspend: '✗', reinstate: 'Available' },
};

afterAll(() => pool.end());

function cases(kind, expected) {
  const out = [];
  for (const [from, events] of Object.entries(expected)) {
    for (const [event, to] of Object.entries(events)) {
      if (typeof to === 'object') {
        for (const [n, result] of Object.entries(to)) {
          out.push([kind, from, event, Number(n), result]);
        }
      } else out.push([kind, from, event, 0, to]);
    }
  }
  return out;
}

describe('status rules table (2.4)', () => {
  test('the hand-written table covers every status and every event', () => {
    for (const [machine, expected] of [[rules.VEHICLE, VEHICLE_EXPECTED], [rules.DRIVER, DRIVER_EXPECTED]]) {
      expect(Object.keys(expected).sort()).toEqual([...machine.statuses].sort());
      const events = [...new Set(machine.rows.map(r => r.on))].sort();
      for (const st of machine.statuses) expect(Object.keys(expected[st]).sort()).toEqual(events);
    }
  });

  test.each([...cases('vehicle', VEHICLE_EXPECTED), ...cases('driver', DRIVER_EXPECTED)])(
    '%s %s + %s (jobs: %i) → %s', (kind, from, event, jobs, expected) => {
      const ctx = { otherOpenJobs: jobs, openJobs: jobs };
      if (expected === '✗') {
        expect(() => rules.nextStatus(kind, from, event, ctx)).toThrow(rules.StatusError);
      } else {
        expect(rules.nextStatus(kind, from, event, ctx)).toBe(expected);
      }
    });

  test('a blocked change says what is wrong and what to do first', () => {
    expect(() => rules.nextStatus('vehicle', 'On Trip', 'maintenance_open'))
      .toThrow("This vehicle is On Trip, so it can't be sent for maintenance. Complete or cancel its trip first.");
    expect(() => rules.nextStatus('driver', 'Suspended', 'dispatch'))
      .toThrow("This driver is Suspended, so they can't be dispatched on a trip. Reinstate them first.");
  });

  test('statuses only the system sets cannot be chosen by hand', () => {
    expect(() => rules.manualChange('vehicle', 'Available', 'In Shop')).toThrow('it is set by opening a maintenance job');
    expect(() => rules.manualChange('driver', 'Available', 'On Trip')).toThrow('it is set by dispatching a trip');
  });

  test('docs/STATUS-RULES.md and frontend rules.json are up to date (npm run rules:doc)', () => {
    expect(currentDoc()).toBe(renderDoc());
    expect(currentJson()).toBe(renderJson());
  });
});

describe('status endpoints (2.4)', () => {
  let fm, so;
  beforeEach(async () => {
    await resetDb();
    fm = { Authorization: `Bearer ${(await createUser({ role: 'FleetManager' })).token}` };
    so = { Authorization: `Bearer ${(await createUser({ role: 'SafetyOfficer' })).token}` };
  });

  const post = (auth, path, body) => request(app).post(path).set(auth).send(body);

  test('retire an Available vehicle, then reinstate it', async () => {
    const v = await insertVehicle();
    let res = await post(fm, `/api/vehicles/${v.id}/status`, { status: 'Retired' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Retired');
    res = await post(fm, `/api/vehicles/${v.id}/status`, { status: 'Available' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Available');
  });

  test('a vehicle On Trip cannot be retired', async () => {
    const trip = await insertTrip({ status: 'Dispatched' });
    const res = await post(fm, `/api/vehicles/${trip.vehicle.id}/status`, { status: 'Retired' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("This vehicle is On Trip, so it can't be set to Retired. Complete or cancel its trip first.");
  });

  test('reinstating a retired vehicle with an open job puts it back In Shop', async () => {
    const v = await insertVehicle({ status: 'Retired' });
    await insertMaintenance({ vehicle: v });
    const res = await post(fm, `/api/vehicles/${v.id}/status`, { status: 'Available' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('In Shop');
  });

  test('a plain edit cannot change status, but may send the current one back', async () => {
    const v = await insertVehicle();
    let res = await request(app).put(`/api/vehicles/${v.id}`).set(fm).send({ status: 'Retired' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/^Status can't be changed by editing\. Use Retire or Reinstate/);
    res = await request(app).put(`/api/vehicles/${v.id}`).set(fm).send({ status: 'Available', name: 'Renamed' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Renamed');
  });

  test('a new vehicle or driver always starts Available', async () => {
    let res = await post(fm, '/api/vehicles', { registration_number: 'KA05MN0001', name: 'V', type: 'Van', status: 'Retired' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Status: a new vehicle always starts Available.');
    res = await post(fm, '/api/drivers', { name: 'D', license_number: 'KA0120200001111', license_category: 'LMV', license_expiry: '2030-01-01', status: 'Suspended' });
    expect(res.status).toBe(400);
  });

  test('a Safety Officer can suspend and reinstate a driver', async () => {
    const d = await insertDriver();
    let res = await post(so, `/api/drivers/${d.id}/status`, { status: 'Suspended' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Suspended');
    res = await post(so, `/api/drivers/${d.id}/status`, { status: 'Off Duty' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("This driver is Suspended, so they can't be set to Off Duty. Reinstate them first.");
    res = await post(so, `/api/drivers/${d.id}/status`, { status: 'Available' });
    expect(res.body.status).toBe('Available');
  });

  test('a driver On Trip cannot be suspended or marked Off Duty', async () => {
    const trip = await insertTrip({ status: 'Dispatched' });
    for (const status of ['Suspended', 'Off Duty']) {
      const res = await post(so, `/api/drivers/${trip.driver.id}/status`, { status });
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/Complete or cancel their trip first\.$/);
    }
  });

  test('setting the status it already has is refused', async () => {
    const d = await insertDriver();
    const res = await post(fm, `/api/drivers/${d.id}/status`, { status: 'Available' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('This driver is already Available.');
  });
});

describe('maintenance and status (2.4)', () => {
  let fm;
  beforeEach(async () => {
    await resetDb();
    fm = { Authorization: `Bearer ${(await createUser()).token}` };
  });

  test('maintenance cannot be opened on a vehicle that is On Trip', async () => {
    const trip = await insertTrip({ status: 'Dispatched' });
    const res = await request(app).post('/api/maintenance').set(fm).send({ vehicle_id: trip.vehicle.id, description: 'Brakes' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("This vehicle is On Trip, so it can't be sent for maintenance. Complete or cancel its trip first.");
    expect((await getRow('vehicles', trip.vehicle.id)).status).toBe('On Trip');
  });

  test('a second job can be opened while In Shop; the vehicle is Available only after both close', async () => {
    const v = await insertVehicle();
    const first  = await request(app).post('/api/maintenance').set(fm).send({ vehicle_id: v.id, description: 'Oil' });
    const second = await request(app).post('/api/maintenance').set(fm).send({ vehicle_id: v.id, description: 'Tyres' });
    expect(second.status).toBe(201);

    await request(app).post(`/api/maintenance/${first.body.id}/close`).set(fm);
    expect((await getRow('vehicles', v.id)).status).toBe('In Shop');
    await request(app).post(`/api/maintenance/${second.body.id}/close`).set(fm);
    expect((await getRow('vehicles', v.id)).status).toBe('Available');
  });

  test('closing a job on a retired vehicle leaves it Retired', async () => {
    const v = await insertVehicle({ status: 'Retired' });
    const job = await insertMaintenance({ vehicle: v });
    await request(app).post(`/api/maintenance/${job.id}/close`).set(fm);
    expect((await getRow('vehicles', v.id)).status).toBe('Retired');
  });
});

describe('impossible states (npm run check:status)', () => {
  beforeEach(resetDb);

  test('data made through the API has none', async () => {
    const { token } = await createUser();
    const auth = { Authorization: `Bearer ${token}` };
    const trip = await insertTrip();
    await request(app).post(`/api/trips/${trip.id}/dispatch`).set(auth);
    const v = await insertVehicle();
    await request(app).post('/api/maintenance').set(auth).send({ vehicle_id: v.id, description: 'Oil' });
    expect(await findProblems(pool)).toEqual([]);
  });

  test('finds each kind of contradiction v1 data could hold', async () => {
    await insertVehicle({ name: 'Ghost trip', status: 'On Trip' });
    await insertVehicle({ name: 'Empty shop', status: 'In Shop' });
    await insertDriver({ name: 'Lost driver', status: 'On Trip' });
    const problems = (await findProblems(pool)).map(p => `${p.problem}: ${p.label}`);
    expect(problems).toEqual([
      'Vehicle On Trip with no dispatched trip: Ghost trip',
      'Vehicle In Shop with no open maintenance: Empty shop',
      'Driver On Trip with no dispatched trip: Lost driver',
    ]);
  });
});
