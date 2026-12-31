/**
 * Loads the Stage 2.1 reference dataset (seeds/reference.js) in one command:
 *
 *   npm run seed:reference              into an EMPTY database (refuses if any data exists)
 *   npm run seed:reference -- --reset   wipe every TransitOps table first, then load
 *
 * Uses DB_* from backend/.env. Run `npm run migrate` first.
 * Login for all four reference users: SEED_PASSWORD, or "reference-demo" if unset.
 */
const path   = require('path');
const bcrypt = require('bcryptjs');
const data   = require('../seeds/reference');

const TABLES = ['audit_log', 'requests', 'invites', 'fuel_logs', 'expenses', 'maintenance_logs', 'trips', 'drivers', 'vehicles', 'users'];

async function wipe(conn) {
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of TABLES) await conn.query(`DELETE FROM ${t}`);
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');
}

async function rowCount(conn) {
  let n = 0;
  for (const t of TABLES) { const [[r]] = await conn.query(`SELECT COUNT(*) AS n FROM ${t}`); n += r.n; }
  return n;
}

// Inserts the whole dataset in one transaction. Returns { vehicles: {V1: id…}, drivers, trips, users }.
// reset: true wipes every table inside the same transaction, so readers see the old data until the
// new data is in (the live demo's nightly reset), and a failed load leaves the old data in place.
async function loadReference(pool, { password = data.DEFAULT_PASSWORD, hashRounds = 10, reset = false } = {}) {
  const conn = await pool.getConnection();
  const ids  = { vehicles: {}, drivers: {}, trips: {}, users: {} };
  try {
    await conn.beginTransaction();
    if (reset) await wipe(conn);

    for (const v of data.vehicles) {
      const [r] = await conn.execute(
        `INSERT INTO vehicles (registration_number, name, type, region, max_load_capacity, odometer, acquisition_cost, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [v.registration_number, v.name, v.type, v.region, v.max_load_capacity, v.odometer, v.acquisition_cost, v.status]);
      ids.vehicles[v.key] = r.insertId;
    }

    for (const d of data.drivers) {
      const [r] = await conn.execute(
        `INSERT INTO drivers (name, license_number, license_category, license_expiry, contact_number, safety_score, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [d.name, d.license_number, d.license_category, d.license_expiry, d.contact_number, d.safety_score, d.status]);
      ids.drivers[d.key] = r.insertId;
    }

    for (const t of data.trips) {
      const vehicleId  = ids.vehicles[t.vehicle];
      const created    = `${t.date} 08:00:00`;
      const dispatched = t.status !== 'Draft' && !t.v1 ? `${t.date} 09:00:00` : null;
      const completed  = t.status === 'Completed' && !t.v1 ? `${t.completed || t.date} 18:00:00` : null;
      const start      = t.start ?? null;
      const actual     = t.status === 'Completed' && start != null ? t.final - start : null;
      const [r] = await conn.execute(
        `INSERT INTO trips (source, destination, vehicle_id, driver_id, cargo_weight, planned_distance, revenue,
                            start_odometer, final_odometer, actual_distance, fuel_consumed, status,
                            created_at, dispatched_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [t.source, t.destination, vehicleId, ids.drivers[t.driver], t.cargo, t.planned, t.revenue,
         start, t.final ?? null, actual, t.fuel ?? null, t.status, created, dispatched, completed]);
      ids.trips[t.key] = r.insertId;

      if (t.status === 'Completed') {
        await conn.execute(
          'INSERT INTO fuel_logs (vehicle_id, trip_id, liters, cost, log_date) VALUES (?, ?, ?, ?, ?)',
          [vehicleId, r.insertId, t.fuel, t.fuel_cost, t.completed || t.date]);
      }
    }

    for (const f of data.fuelLogs) {
      await conn.execute('INSERT INTO fuel_logs (vehicle_id, liters, cost, log_date) VALUES (?, ?, ?, ?)',
        [ids.vehicles[f.vehicle], f.liters, f.cost, f.log_date]);
    }

    for (const m of data.maintenance) {
      await conn.execute(
        'INSERT INTO maintenance_logs (vehicle_id, description, cost, status, created_at, closed_at) VALUES (?, ?, ?, ?, ?, ?)',
        [ids.vehicles[m.vehicle], m.description, m.cost, m.status, `${m.date} 10:00:00`,
         m.status === 'Closed' ? `${m.date} 17:00:00` : null]);
    }

    for (const e of data.expenses) {
      await conn.execute('INSERT INTO expenses (vehicle_id, trip_id, type, amount, expense_date) VALUES (?, ?, ?, ?, ?)',
        [ids.vehicles[e.vehicle], e.trip ? ids.trips[e.trip] : null, e.type, e.amount, e.expense_date]);
    }

    const hash = await bcrypt.hash(password, hashRounds);
    for (const u of data.users) {
      const [r] = await conn.execute('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [u.name, u.email, hash, u.role]);
      ids.users[u.role] = r.insertId;
    }

    for (const q of data.requests) {
      const target = q.type === 'cancel_trip' ? ids.trips[q.target] : ids.drivers[q.target];
      await conn.execute('INSERT INTO requests (type, target_id, reason, requested_by) VALUES (?, ?, ?, ?)',
        [q.type, target, q.reason, ids.users[q.by]]);
    }

    await conn.commit();
    return ids;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  const pool = require('../db');
  (async () => {
    const db    = process.env.DB_NAME || 'transitops';
    const reset = process.argv.includes('--reset');
    const conn  = await pool.getConnection();
    try {
      const [[col]] = await conn.query(
        "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'trips' AND column_name = 'actual_distance'");
      if (!col.n) throw new Error(`${db} is missing the v2 trip columns. Run "npm run migrate" first.`);

      const existing = await rowCount(conn);
      if (existing && !reset) {
        throw new Error(`${db} already holds ${existing} rows. Re-run with --reset to wipe them and load the reference dataset.`);
      }
    } finally {
      conn.release();
    }

    await loadReference(pool, { password: process.env.SEED_PASSWORD || data.DEFAULT_PASSWORD, reset });
    if (reset) console.log(`Wiped every TransitOps table in ${db}.`);
    console.log(`Loaded the reference dataset into ${db}: ${data.vehicles.length} vehicles, ` +
      `${data.drivers.length} drivers, ${data.trips.length} trips, ${data.users.length} users.`);
    console.log(`Log in as ${data.users.map(u => u.email).join(', ')} — password ` +
      (process.env.SEED_PASSWORD ? 'from SEED_PASSWORD.' : `"${data.DEFAULT_PASSWORD}".`));
    console.log('Expected report totals: docs/reference-dataset/README.md');
  })()
    .catch(err => { console.error(err.message); process.exitCode = 1; })
    .finally(() => pool.end());
}

module.exports = { loadReference, wipe, TABLES };
