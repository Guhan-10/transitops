/**
 * Stage 2.3: migrations run cleanly on a database shaped like v1 (schema.sql + v1 rows),
 * keep every row, and mark old trips as having no actual distance.
 * For the real check, run scripts/db/migrate-copy.sh on a copy of the v1 dump.
 */
const fs    = require('fs');
const path  = require('path');
const mysql = require('mysql2/promise');
const { migrate, migrationFiles } = require('../scripts/migrate');

const COPY_DB = `${process.env.DB_NAME.replace(/_test$/, '')}_v1copy_test`;
let conn;

const v1Schema = () => fs.readFileSync(path.join(__dirname, '..', '..', 'schema.sql'), 'utf8')
  .replace(/^\s*CREATE DATABASE[\s\S]*?;\s*$/m, '')
  .replace(/^\s*USE\s+\w+\s*;\s*$/m, '');

const count = async t => (await conn.query(`SELECT COUNT(*) AS n FROM ${t}`))[0][0].n;

beforeAll(async () => {
  conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, multipleStatements: true,
  });
  await conn.query(`DROP DATABASE IF EXISTS \`${COPY_DB}\``);
  await conn.query(`CREATE DATABASE \`${COPY_DB}\``);
  await conn.query(`USE \`${COPY_DB}\``);
  await conn.query(v1Schema());
  // Rows exactly as v1 writes them: no start reading, no timestamps beyond created_at.
  await conn.query(`
    INSERT INTO vehicles (id, registration_number, name, type, odometer, acquisition_cost, status) VALUES
      (1, 'KA01AB0001', 'Ace', 'Truck', 15150, 500000, 'Available'),
      (2, 'KA01AB0002', 'Dost', 'Pickup', 8000, 700000, 'On Trip');
    INSERT INTO drivers (id, name, license_number, license_category, license_expiry, status) VALUES
      (1, 'Ravi', 'KA0120180000001', 'HMV', '2030-01-01', 'Available'),
      (2, 'Anil', 'KA0120180000002', 'HMV', '2030-01-01', 'On Trip');
    INSERT INTO trips (id, source, destination, vehicle_id, driver_id, planned_distance, revenue, final_odometer, fuel_consumed, status) VALUES
      (1, 'A', 'B', 1, 1, 150, 9000, 15150, 15, 'Completed'),
      (2, 'B', 'C', 2, 2, 120, 7000, NULL, NULL, 'Dispatched'),
      (3, 'C', 'D', 1, 1,  80, 4000, NULL, NULL, 'Cancelled'),
      (4, 'D', 'E', 1, 1,  60, 3000, NULL, NULL, 'Draft');
    INSERT INTO fuel_logs (vehicle_id, trip_id, liters, cost, log_date) VALUES (1, 1, 15, 1425, '2026-10-01');
  `);
});

afterAll(async () => {
  await conn.query(`DROP DATABASE IF EXISTS \`${COPY_DB}\``);
  await conn.end();
});

test('applies every migration to v1 data without errors and keeps every row', async () => {
  const before = { trips: await count('trips'), vehicles: await count('vehicles'), fuel_logs: await count('fuel_logs') };
  expect(await migrate(conn)).toEqual(migrationFiles());
  expect({ trips: await count('trips'), vehicles: await count('vehicles'), fuel_logs: await count('fuel_logs') }).toEqual(before);
});

test('old completed trips are marked "no actual distance"', async () => {
  const [[t]] = await conn.query('SELECT start_odometer, actual_distance, final_odometer FROM trips WHERE id = 1');
  expect(t.start_odometer).toBeNull();
  expect(t.actual_distance).toBeNull();
  expect(Number(t.final_odometer)).toBe(15150);
});

test('a trip still on the road gets the vehicle odometer as its start reading', async () => {
  const [[t]] = await conn.query('SELECT start_odometer FROM trips WHERE id = 2');
  expect(Number(t.start_odometer)).toBe(8000);
  const [[d]] = await conn.query('SELECT start_odometer FROM trips WHERE id = 4');
  expect(d.start_odometer).toBeNull();
});

test('running it again changes nothing', async () => {
  expect(await migrate(conn)).toEqual([]);
});

test('after migrating, final odometer below start is refused by the database', async () => {
  await expect(conn.query('UPDATE trips SET final_odometer = 7999 WHERE id = 2'))
    .rejects.toThrow(/chk_trips_final_after_start/);
});
