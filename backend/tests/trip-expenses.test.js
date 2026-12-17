// Stage 2.7 — expenses and fuel logged against a trip.
const request = require('supertest');
const app     = require('../app');
const { pool, resetDb, createUser, insertVehicle, insertTrip, insertExpense } = require('./helpers');

let fm;
beforeEach(async () => {
  await resetDb();
  fm = { Authorization: `Bearer ${(await createUser()).token}` };
});
afterAll(() => pool.end());

const send = (method, path, body) => request(app)[method](path).set(fm).send(body);
const expense = (over = {}) => ({ type: 'Toll', amount: 350, expense_date: '2026-12-01', ...over });

describe('POST /api/expenses with a trip', () => {
  test('a toll on a completed trip is linked to it', async () => {
    const trip = await insertTrip({ status: 'Completed' });
    const res = await send('post', '/api/expenses', expense({ vehicle_id: trip.vehicle.id, trip_id: trip.id }));
    expect(res.status).toBe(201);
    expect(res.body.trip_id).toBe(trip.id);
    const list = await send('get', `/api/expenses?trip_id=${trip.id}`);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ trip_source: 'Bengaluru', trip_destination: 'Mysuru' });
  });

  test('a cost on a trip still on the road is allowed', async () => {
    const trip = await insertTrip({ status: 'Dispatched' });
    const res = await send('post', '/api/expenses', expense({ type: 'Driver food', vehicle_id: trip.vehicle.id, trip_id: trip.id }));
    expect(res.status).toBe(201);
  });

  test('the trip must be for the same vehicle', async () => {
    const trip  = await insertTrip({ status: 'Completed' });
    const other = await insertVehicle();
    const res = await send('post', '/api/expenses', expense({ vehicle_id: other.id, trip_id: trip.id }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(`Trip: trip #${trip.id} used a different vehicle. Choose that vehicle, or another trip.`);
  });

  test('a draft trip cannot have costs yet', async () => {
    const trip = await insertTrip();
    const res = await send('post', '/api/expenses', expense({ vehicle_id: trip.vehicle.id, trip_id: trip.id }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(`Trip: trip #${trip.id} is still a draft. Costs can be added once it is dispatched.`);
  });

  test('a trip that does not exist', async () => {
    const v = await insertVehicle();
    const res = await send('post', '/api/expenses', expense({ vehicle_id: v.id, trip_id: 9999 }));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^Trip: the selected record doesn't exist/);
  });

  test('the category must be from the list', async () => {
    const v = await insertVehicle();
    const res = await send('post', '/api/expenses', expense({ vehicle_id: v.id, type: 'Snacks' }));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^Expense Type: must be one of: Toll, Driver food, Lodging \/ freshen-up/);
  });

  test('a vehicle-level expense still needs no trip', async () => {
    const v = await insertVehicle();
    const res = await send('post', '/api/expenses', expense({ vehicle_id: v.id, type: 'Insurance', amount: 18000 }));
    expect(res.status).toBe(201);
    expect(res.body.trip_id).toBeNull();
  });
});

describe('POST /api/fuel-logs with a trip — same checks', () => {
  test('the trip must be for the same vehicle', async () => {
    const trip  = await insertTrip({ status: 'Completed' });
    const other = await insertVehicle();
    const res = await send('post', '/api/fuel-logs', { vehicle_id: other.id, trip_id: trip.id, liters: 10, cost: 950, log_date: '2026-12-01' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/used a different vehicle/);
  });

  test('a matching trip is fine', async () => {
    const trip = await insertTrip({ status: 'Dispatched' });
    const res = await send('post', '/api/fuel-logs', { vehicle_id: trip.vehicle.id, trip_id: trip.id, liters: 10, cost: 950, log_date: '2026-12-01' });
    expect(res.status).toBe(201);
  });
});

describe('GET /api/reports/trips', () => {
  test('a cancelled trip shows only when it ran up costs, and earns nothing', async () => {
    const quiet = await insertTrip({ status: 'Cancelled' });
    const costly = await insertTrip({ status: 'Cancelled' });
    await insertExpense({ vehicle: costly.vehicle, tripId: costly.id, type: 'Toll', amount: 300 });

    const res = await send('get', '/api/reports/trips');
    expect(res.body.trips.map(t => t.id)).toEqual([costly.id]);
    expect(res.body.trips[0]).toMatchObject({ status: 'Cancelled', revenue: 0, trip_expenses: 300, profit: -300 });
    expect(quiet.id).toBeTruthy();
  });

  test('totals by category add up only the trips listed', async () => {
    const done = await insertTrip({ status: 'Completed' });
    await insertExpense({ vehicle: done.vehicle, tripId: done.id, type: 'Toll', amount: 200.50 });
    await insertExpense({ vehicle: done.vehicle, tripId: done.id, type: 'Toll', amount: 99.50 });
    await insertExpense({ vehicle: done.vehicle, tripId: done.id, type: 'Driver food', amount: 250 });
    const draft = await insertTrip();
    await insertExpense({ vehicle: draft.vehicle, tripId: draft.id, type: 'Parking', amount: 60 }); // v1-style row

    const res = await send('get', '/api/reports/trips');
    expect(res.body.totals).toMatchObject({
      trips: 1, revenue: 12000, trip_expenses: 550, profit: 11450,
      expenses_by_category: { 'Driver food': 250, 'Toll': 300 },
    });
  });

  test('Safety Officers cannot see trip profit', async () => {
    const so = { Authorization: `Bearer ${(await createUser({ role: 'SafetyOfficer' })).token}` };
    const res = await request(app).get('/api/reports/trips').set(so);
    expect(res.status).toBe(403);
  });
});
