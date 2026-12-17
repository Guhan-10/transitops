/**
 * Stage 2.2: the report API and the CSV must match the hand-worked totals for the
 * reference dataset exactly (seeds/reference-expected.js — literal numbers, not code).
 */
const request  = require('supertest');
const app      = require('../app');
const data     = require('../seeds/reference');
const expected = require('../seeds/reference-expected');
const { loadReference } = require('../scripts/seed-reference');
const { csvField, summaryCsv, tripCsv } = require('../services/reports');
const { findProblems } = require('../scripts/check-status');
const { pool, resetDb, createUser, insertVehicle } = require('./helpers');

const KEY_BY_REG = Object.fromEntries(data.vehicles.map(v => [v.registration_number, v.key]));

// Minimal RFC 4180 parser (quoted fields, doubled quotes, CRLF).
function parseCsv(text) {
  const rows = []; let row = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r') continue;
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

let auth;
async function login() {
  const { token } = await createUser({ role: 'FinancialAnalyst' });
  auth = { Authorization: `Bearer ${token}` };
}
afterAll(() => pool.end());

describe('reference dataset (Stage 2.1)', () => {
  beforeAll(async () => { await resetDb(); await loadReference(pool, { hashRounds: 4 }); });

  test('has the planned size: 5 vehicles, 3 drivers, 20 trips', async () => {
    const count = async t => (await pool.query(`SELECT COUNT(*) AS n FROM ${t}`))[0][0].n;
    expect(await count('vehicles')).toBe(5);
    expect(await count('drivers')).toBe(3);
    expect(await count('trips')).toBe(20);
    expect(await count('users')).toBe(4);
  });

  test('includes the tricky cases: twin fuel fills, a vehicle with no trips, cancelled trips', async () => {
    const [[twins]] = await pool.query(`
      SELECT COUNT(*) AS n FROM (
        SELECT vehicle_id, liters, cost, log_date FROM fuel_logs
        GROUP BY vehicle_id, liters, cost, log_date HAVING COUNT(*) > 1) x`);
    expect(twins.n).toBeGreaterThanOrEqual(1);

    const [[idle]] = await pool.query(
      'SELECT COUNT(*) AS n FROM vehicles v WHERE NOT EXISTS (SELECT 1 FROM trips t WHERE t.vehicle_id = v.id)');
    expect(idle.n).toBeGreaterThanOrEqual(1);

    const [[cancelled]] = await pool.query("SELECT COUNT(*) AS n FROM trips WHERE status = 'Cancelled'");
    expect(cancelled.n).toBeGreaterThanOrEqual(1);
  });

  test('odometers chain: each trip starts where the previous one ended, vehicles show the last reading', async () => {
    for (const v of data.vehicles) {
      let last = null;
      for (const t of data.trips.filter(x => x.vehicle === v.key && x.start != null)) {
        if (last != null) expect([t.key, t.start]).toEqual([t.key, last]);
        if (t.final != null) { expect(t.final).toBeGreaterThanOrEqual(t.start); last = t.final; }
      }
      const finals = data.trips.filter(x => x.vehicle === v.key && x.final != null).map(x => x.final);
      if (finals.length) expect([v.key, v.odometer]).toEqual([v.key, Math.max(...finals)]);
    }
  });

  test('statuses are consistent: only the vehicle and driver of the Dispatched trip are On Trip', async () => {
    const onTrip = data.trips.filter(t => t.status === 'Dispatched');
    expect(data.vehicles.filter(v => v.status === 'On Trip').map(v => v.key)).toEqual(onTrip.map(t => t.vehicle));
    expect(data.drivers.filter(d => d.status === 'On Trip').map(d => d.key)).toEqual(onTrip.map(t => t.driver));
  });
});

describe('GET /api/reports/summary matches the hand-worked totals (Stage 2.2)', () => {
  let body;
  beforeAll(async () => {
    await resetDb(); await loadReference(pool, { hashRounds: 4 }); await login();
    const res = await request(app).get('/api/reports/summary').set(auth);
    expect(res.status).toBe(200);
    body = res.body;
  });

  test.each(Object.keys(expected.vehicles))('vehicle %s', key => {
    const row = body.vehicles.find(v => KEY_BY_REG[v.registration_number] === key);
    const want = expected.vehicles[key];
    const got  = Object.fromEntries(Object.keys(want).map(k => [k, row[k]]));
    expect(got).toEqual(want);
  });

  test('fleet totals', () => {
    expect(body.totals).toEqual(expected.totals);
  });

  test('totals equal the sum of the vehicle rows', () => {
    for (const k of ['revenue', 'fuel_cost', 'maintenance_cost', 'other_expenses', 'total_cost', 'profit']) {
      const paise = body.vehicles.reduce((s, v) => s + Math.round(v[k] * 100), 0);
      expect([k, paise / 100]).toEqual([k, body.totals[k]]);
    }
  });

  test('v1 query gets this dataset wrong (the dataset really catches the old bugs)', async () => {
    const [rows] = await pool.query(`
      SELECT v.registration_number,
        COALESCE(SUM(DISTINCT fl.cost), 0) AS fuel, COALESCE(SUM(t.revenue), 0) AS revenue
      FROM vehicles v
      LEFT JOIN fuel_logs fl ON fl.vehicle_id = v.id
      LEFT JOIN maintenance_logs ml ON ml.vehicle_id = v.id
      LEFT JOIN expenses ex ON ex.vehicle_id = v.id
      LEFT JOIN trips t ON t.vehicle_id = v.id AND t.status = 'Completed'
      GROUP BY v.id`);
    const v1 = rows.find(r => KEY_BY_REG[r.registration_number] === 'V1');
    expect(Number(v1.fuel)).not.toBe(expected.vehicles.V1.fuel_cost);
    expect(Number(v1.revenue)).not.toBe(expected.vehicles.V1.revenue);
  });
});

describe('GET /api/reports/csv shows the same numbers as the screen', () => {
  let rows, summary, raw;
  beforeAll(async () => {
    await resetDb(); await loadReference(pool, { hashRounds: 4 }); await login();
    const res = await request(app).get('/api/reports/csv').set(auth);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    raw = res.text;
    rows = parseCsv(raw.replace(/^﻿/, ''));
    summary = (await request(app).get('/api/reports/summary').set(auth)).body;
  });

  test('starts with a BOM and a header row, one row per vehicle, then a fleet total', () => {
    expect(raw.startsWith('﻿')).toBe(true);
    expect(rows[0][0]).toBe('Vehicle ID');
    expect(rows).toHaveLength(1 + 5 + 1);
    expect(rows[6][1]).toBe('Fleet total');
  });

  test.each(Object.keys(expected.vehicles))('vehicle %s matches the hand totals', key => {
    const h   = rows[0];
    const row = rows.find(r => KEY_BY_REG[r[h.indexOf('Registration')]] === key);
    const col = name => row[h.indexOf(name)];
    const w   = expected.vehicles[key];
    expect({
      revenue: col('Revenue (₹)'), fuel: col('Fuel Cost (₹)'), maint: col('Maintenance Cost (₹)'),
      other: col('Other Expenses (₹)'), total: col('Total Cost (₹)'), profit: col('Profit (₹)'),
      roi: col('ROI (%)'), km: col('Distance Driven (km)'), kmpl: col('Fuel Efficiency (km/L)'),
      trips: col('Completed Trips'), noDist: col('Trips Without Actual Distance'),
    }).toEqual({
      revenue: w.revenue.toFixed(2), fuel: w.fuel_cost.toFixed(2), maint: w.maintenance_cost.toFixed(2),
      other: w.other_expenses.toFixed(2), total: w.total_cost.toFixed(2), profit: w.profit.toFixed(2),
      roi: w.roi_pct == null ? '' : w.roi_pct.toFixed(2), km: String(w.distance_driven),
      kmpl: w.fuel_efficiency == null ? '' : w.fuel_efficiency.toFixed(2),
      trips: String(w.completed_trips), noDist: String(w.trips_without_distance),
    });
  });

  test('fleet total row matches the hand totals', () => {
    const h = rows[0]; const row = rows[6]; const col = name => row[h.indexOf(name)];
    const t = expected.totals;
    expect([col('Revenue (₹)'), col('Total Cost (₹)'), col('Profit (₹)'), col('Fuel Efficiency (km/L)')])
      .toEqual([t.revenue.toFixed(2), t.total_cost.toFixed(2), t.profit.toFixed(2), t.fuel_efficiency.toFixed(2)]);
    expect(col('ROI (%)')).toBe('');
  });

  test('every CSV number equals the API number for the same vehicle', () => {
    const h = rows[0];
    const pairs = [['Revenue (₹)', 'revenue'], ['Fuel Cost (₹)', 'fuel_cost'], ['Maintenance Cost (₹)', 'maintenance_cost'],
      ['Other Expenses (₹)', 'other_expenses'], ['Total Cost (₹)', 'total_cost'], ['Profit (₹)', 'profit'],
      ['ROI (%)', 'roi_pct'], ['Distance Driven (km)', 'distance_driven'], ['Fuel Efficiency (km/L)', 'fuel_efficiency']];
    for (const v of summary.vehicles) {
      const row = rows.find(r => r[0] === String(v.id));
      for (const [csvName, apiName] of pairs) {
        const cell = row[h.indexOf(csvName)];
        expect([v.id, apiName, cell === '' ? null : Number(cell)]).toEqual([v.id, apiName, v[apiName]]);
      }
    }
  });
});

describe('GET /api/reports/trips matches the hand-worked trip profits (Stage 2.7)', () => {
  let body, keyById;
  beforeAll(async () => {
    await resetDb();
    const ids = await loadReference(pool, { hashRounds: 4 });
    keyById = Object.fromEntries(Object.entries(ids.trips).map(([key, id]) => [id, key]));
    await login();
    const res = await request(app).get('/api/reports/trips').set(auth);
    expect(res.status).toBe(200);
    body = res.body;
  });

  test('lists exactly the completed trips (no cancelled trip ran up costs)', () => {
    expect(body.trips.map(t => keyById[t.id])).toEqual(Object.keys(expected.trips));
  });

  test.each(Object.keys(expected.trips))('trip %s', key => {
    const row  = body.trips.find(t => keyById[t.id] === key);
    const want = expected.trips[key];
    const got  = Object.fromEntries(Object.keys(want).map(k => [k, row[k]]));
    expect(got).toEqual(want);
  });

  test('totals and the cost by category', () => {
    expect(body.totals).toEqual(expected.tripTotals);
  });

  test('trip fuel + trip expenses + vehicle-level costs add up to the fleet total cost', () => {
    const vehicleLevel = 2500 + 18000;                 // V2 permit, V4 insurance
    const fuelOutsideTrips = 2850 * 2 + 3800 + 2375;   // V1 twin fills, V2, V4
    const t = expected.tripTotals;
    expect(t.fuel_cost + fuelOutsideTrips).toBe(expected.totals.fuel_cost);
    expect(t.trip_expenses + vehicleLevel).toBe(expected.totals.other_expenses);
  });

  test('the trips CSV has the same profits and a total row', async () => {
    const res = await request(app).get('/api/reports/csv?view=trips').set(auth);
    expect(res.headers['content-disposition']).toContain('transitops_trips.csv');
    const rows = parseCsv(res.text.replace(/^\uFEFF/, ''));
    const col = name => rows[0].indexOf(name);
    expect(rows).toHaveLength(1 + 15 + 1);
    for (const r of rows.slice(1, -1)) {
      expect(Number(r[col('Profit (₹)')])).toBe(expected.trips[keyById[r[0]]].profit);
    }
    expect(rows.at(-1)[col('From')]).toBe('All trips');
    expect(Number(rows.at(-1)[col('Profit (₹)')])).toBe(expected.tripTotals.profit);
  });

  test('the reference dataset has no impossible statuses', async () => {
    expect(await findProblems(pool)).toEqual([]);
  });
});

describe('report edge cases', () => {
  beforeEach(async () => { await resetDb(); await login(); });

  test('an empty fleet gives zero totals and no fuel efficiency', async () => {
    const res = await request(app).get('/api/reports/summary').set(auth);
    expect(res.body.vehicles).toEqual([]);
    expect(res.body.totals).toMatchObject({ vehicles: 0, revenue: 0, total_cost: 0, profit: 0, fuel_efficiency: null });
  });

  test('CSV escapes commas, quotes and formula-like text', async () => {
    await insertVehicle({ name: 'Ace, "Gold" =1+1', type: '=HYPERLINK("x")' });
    const res = await request(app).get('/api/reports/csv').set(auth);
    const rows = parseCsv(res.text.replace(/^﻿/, ''));
    expect(rows[1][1]).toBe('Ace, "Gold" =1+1');
    expect(rows[1][3]).toBe('\'=HYPERLINK("x")');
    expect(rows[1]).toHaveLength(rows[0].length);
  });

  test('csvField leaves numbers alone and quotes only when needed', () => {
    expect(csvField(-29075)).toBe('-29075');
    expect(csvField('-29075.00', { text: false })).toBe('-29075.00');
    expect(csvField('-5 km')).toBe("'-5 km");
    expect(csvField('Tata 407')).toBe('Tata 407');
    expect(csvField('a\nb')).toBe('"a\nb"');
    expect(csvField(null)).toBe('');
  });

  test('tripCsv has the same number of cells in every row', () => {
    const csv = tripCsv({ trips: [], totals: { trips: 0, revenue: 0, fuel_cost: 0, trip_expenses: 0, total_cost: 0, profit: 0, expenses_by_category: {} } });
    const rows = parseCsv(csv);
    expect(rows[1]).toHaveLength(rows[0].length);
  });

  test('summaryCsv has the same number of cells in every row', () => {
    const csv = summaryCsv({ vehicles: [], totals: { vehicles: 0, completed_trips: 0, revenue: 0, fuel_cost: 0,
      maintenance_cost: 0, other_expenses: 0, total_cost: 0, profit: 0, fuel_liters: 0, distance_driven: 0,
      fuel_efficiency: null, trips_without_distance: 0 } });
    const rows = parseCsv(csv);
    expect(rows[1]).toHaveLength(rows[0].length);
  });
});
