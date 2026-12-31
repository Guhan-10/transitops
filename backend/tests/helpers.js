/**
 * Shared test helpers: wipe tables, create users with tokens, insert fixtures.
 */
const bcrypt = require('bcryptjs');
const jwt    = require('jsonwebtoken');
const pool   = require('../db');

let seq = 0; // unique registration/licence numbers per test run

const { TABLES } = require('../scripts/seed-reference');

async function resetDb() {
  const conn = await pool.getConnection();
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of TABLES) await conn.query(`DELETE FROM ${t}`); // faster than TRUNCATE on tiny tables
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    conn.release();
  }
}

// Inserts the user directly (not via /signup, which Stage 1 locks down) and returns a valid token.
async function createUser({ role = 'FleetManager', email, password = 'password123' } = {}) {
  const name  = `${role} User`;
  email       = email || `${role.toLowerCase()}@test.local`;
  const hash  = await bcrypt.hash(password, 4);
  const [res] = await pool.execute(
    'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
    [name, email, hash, role]
  );
  const user  = { id: res.insertId, name, email, role };
  const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '1h' });
  return { user, token, password };
}

async function insertVehicle(overrides = {}) {
  const v = {
    registration_number: `KA01AB${String(++seq).padStart(4, '0')}`,
    name: 'Tata Ace', type: 'Truck', region: 'South',
    max_load_capacity: 1000, odometer: 5000, acquisition_cost: 500000, status: 'Available',
    ...overrides,
  };
  const [res] = await pool.execute(
    `INSERT INTO vehicles (registration_number, name, type, region, max_load_capacity, odometer, acquisition_cost, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [v.registration_number, v.name, v.type, v.region, v.max_load_capacity, v.odometer, v.acquisition_cost, v.status]
  );
  return { id: res.insertId, ...v };
}

async function insertDriver(overrides = {}) {
  const d = {
    name: 'Ravi Kumar', license_number: `DL${String(++seq).padStart(6, '0')}`,
    license_category: 'HMV', license_expiry: '2099-12-31', contact_number: '9876543210',
    status: 'Available',
    ...overrides,
  };
  const [res] = await pool.execute(
    `INSERT INTO drivers (name, license_number, license_category, license_expiry, contact_number, status)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [d.name, d.license_number, d.license_category, d.license_expiry, d.contact_number, d.status]
  );
  return { id: res.insertId, ...d };
}

// A trip in the given status; for Dispatched, the vehicle and driver are set On Trip to match.
// Pass an existing vehicle / driver ({ id }) to put several trips on the same one.
async function insertTrip({ status = 'Draft', vehicle, driver } = {}) {
  const onTrip  = status === 'Dispatched';
  vehicle = vehicle || await insertVehicle({ status: onTrip ? 'On Trip' : 'Available' });
  driver  = driver  || await insertDriver({ status: onTrip ? 'On Trip' : 'Available' });
  const [res] = await pool.execute(
    `INSERT INTO trips (source, destination, vehicle_id, driver_id, cargo_weight, planned_distance, revenue, status)
     VALUES ('Bengaluru', 'Mysuru', ?, ?, 500, 150, 12000, ?)`,
    [vehicle.id, driver.id, status]
  );
  return { id: res.insertId, vehicle, driver, status };
}

async function insertFuelLog() {
  const vehicle = await insertVehicle();
  const [res] = await pool.execute(
    "INSERT INTO fuel_logs (vehicle_id, liters, cost, log_date) VALUES (?, 20, 2000, '2026-11-01')",
    [vehicle.id]
  );
  return { id: res.insertId, vehicle };
}

async function insertExpense({ vehicle, tripId = null, type = 'Toll', amount = 450 } = {}) {
  vehicle = vehicle || await insertVehicle();
  const [res] = await pool.execute(
    "INSERT INTO expenses (vehicle_id, trip_id, type, amount, expense_date) VALUES (?, ?, ?, ?, '2026-11-01')",
    [vehicle.id, tripId, type, amount]
  );
  return { id: res.insertId, vehicle };
}

async function insertMaintenance({ vehicle } = {}) {
  vehicle = vehicle || await insertVehicle({ status: 'In Shop' });
  const [res] = await pool.execute(
    "INSERT INTO maintenance_logs (vehicle_id, description, cost, status) VALUES (?, 'Oil change', 1500, 'Open')",
    [vehicle.id]
  );
  return { id: res.insertId, vehicle };
}

// Every route defined in the code: { key: 'METHOD /api/path', handlers: [...] }
function routesInCode() {
  const app     = require('../app');
  const routers = require('../routes');
  const found = [];
  const collect = (prefix, stack) => {
    for (const layer of stack) {
      if (!layer.route) continue;
      const path = prefix + (layer.route.path === '/' ? '' : layer.route.path);
      for (const method of Object.keys(layer.route.methods)) {
        found.push({ key: `${method.toUpperCase()} ${path}`, handlers: layer.route.stack.map(l => l.handle) });
      }
    }
  };
  collect('', app._router.stack);              // routes defined directly on the app (health)
  for (const [prefix, router] of routers) collect(prefix, router.stack);
  return found;
}

async function archive(table, id) {
  await pool.execute(`UPDATE ${table} SET archived_at = NOW() WHERE id = ?`, [id]);
}

async function getRow(table, id) {
  const [[row]] = await pool.execute(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  return row;
}

// Stage 4.1: an invite made by `by` (a user row; default: a new Fleet Manager). Returns { id, token, email }.
// state: 'Pending' | 'Expired' | 'Revoked' | 'Accepted'
async function insertInvite({ by, email, role = 'Driver', state = 'Pending' } = {}) {
  const { newToken, hashToken } = require('../services/invites');
  by = by || (await createUser({ role: 'FleetManager', email: `inviter${++seq}@test.local` })).user;
  email = email || `invitee${++seq}@test.local`;
  const token = newToken();
  const expires = state === 'Expired' ? 'NOW() - INTERVAL 1 MINUTE' : 'NOW() + INTERVAL 7 DAY';
  const [res] = await pool.execute(
    `INSERT INTO invites (email, name, role, token_hash, invited_by, expires_at, revoked_at, accepted_at)
     VALUES (?, 'Invited Person', ?, ?, ?, ${expires}, ?, ?)`,
    [email, role, hashToken(token), by.id, state === 'Revoked' ? new Date() : null, state === 'Accepted' ? new Date() : null]);
  return { id: res.insertId, token, email, role };
}

// Stage 4.3: a Pending request. Default: a Driver asking to cancel a new draft trip.
async function insertRequest({ type = 'cancel_trip', targetId, by } = {}) {
  if (targetId == null) targetId = type === 'cancel_trip' ? (await insertTrip()).id : (await insertDriver()).id;
  by = by || (await createUser({ role: type === 'cancel_trip' ? 'Driver' : 'SafetyOfficer', email: `asker${++seq}@test.local` })).user;
  const [res] = await pool.execute(
    "INSERT INTO requests (type, target_id, reason, requested_by) VALUES (?, ?, 'Test reason', ?)", [type, targetId, by.id]);
  return { id: res.insertId, type, targetId, by };
}

module.exports = {
  pool, resetDb, createUser, insertVehicle, insertDriver,
  insertTrip, insertFuelLog, insertExpense, insertMaintenance, getRow, archive, routesInCode,
  insertInvite, insertRequest,
};
