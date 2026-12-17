const router = require('express').Router();
const pool   = require('../db');
const auth   = require('../middleware/auth');
const { permit } = require('../permissions');
const schemas  = require('../schemas');
const { validateBody, validateIdParam } = require('../middleware/validate');
const { nextStatus, StatusError, HINTS } = require('../status-rules');
const { findVehicle, findDriver, assertNotArchived, vehicleLabel } = require('../services/records');
const { today } = require('../dates');

router.use(auth);
router.param('id', validateIdParam);

const TRIP_SQL = `
  SELECT t.*, v.name AS vehicle_name, v.registration_number, v.status AS vehicle_status,
         v.archived_at IS NOT NULL AS vehicle_archived,
         d.name AS driver_name, d.status AS driver_status, d.archived_at IS NOT NULL AS driver_archived
  FROM trips t
  JOIN vehicles v ON v.id = t.vehicle_id
  JOIN drivers  d ON d.id = t.driver_id
`;

const km = n => Number(n).toLocaleString('en-IN');
// license_expiry is 'YYYY-MM-DD' (db.js); a licence is still valid on its expiry day.
const licenceExpired = expiry => expiry < today();

// Stage 2.5: drafts don't hold a vehicle or driver, so warn (not refuse) when they clash.
function addWarnings(rows) {
  const drafts = rows.filter(t => t.status === 'Draft');
  const others = (t, field) => drafts.filter(o => o.id !== t.id && o[field] === t[field]).map(o => `#${o.id}`);
  return rows.map(t => {
    const warnings = [];
    if (t.status === 'Draft') {
      const vehicle = `${t.vehicle_name} (${t.registration_number})`;
      const sameVehicle = others(t, 'vehicle_id');
      const sameDriver  = others(t, 'driver_id');
      if (sameVehicle.length) warnings.push(`${vehicle} is also on draft trip ${sameVehicle.join(', ')}.`);
      if (sameDriver.length)  warnings.push(`${t.driver_name} is also on draft trip ${sameDriver.join(', ')}.`);
      if (t.vehicle_archived) warnings.push(`${vehicle} is archived; choose another vehicle.`);
      else if (t.vehicle_status !== 'Available') warnings.push(`${vehicle} is ${t.vehicle_status} right now; it can't be dispatched until it is Available.`);
      if (t.driver_archived) warnings.push(`${t.driver_name} is archived; choose another driver.`);
      else if (t.driver_status !== 'Available') warnings.push(`${t.driver_name} is ${t.driver_status} right now; they can't be dispatched until they are Available.`);
    }
    return { ...t, vehicle_archived: Boolean(t.vehicle_archived), driver_archived: Boolean(t.driver_archived), warnings };
  });
}

async function tripWithWarnings(db, id) {
  const [rows] = await db.execute(`${TRIP_SQL} WHERE t.id = ? OR t.status = 'Draft'`, [id]);
  return addWarnings(rows).find(t => t.id === Number(id));
}

// A vehicle / driver that can go on a new or edited draft trip.
async function assignableVehicle(db, id) {
  const vehicle = await findVehicle(db, id);
  if (!vehicle) throw Object.assign(new StatusError('Vehicle: the selected record doesn\'t exist. Refresh the page and choose again.'), { status: 400 });
  assertNotArchived('vehicle', vehicle);
  if (vehicle.status !== 'Available') {
    const hint = HINTS.vehicle[vehicle.status];
    throw new StatusError(`${vehicleLabel(vehicle)} is ${vehicle.status}, so it can't be put on a trip.${hint ? ' ' + hint : ''}`);
  }
  return vehicle;
}

async function assignableDriver(db, id) {
  const driver = await findDriver(db, id);
  if (!driver) throw Object.assign(new StatusError('Driver: the selected record doesn\'t exist. Refresh the page and choose again.'), { status: 400 });
  assertNotArchived('driver', driver);
  if (driver.status !== 'Available') {
    const hint = HINTS.driver[driver.status];
    throw new StatusError(`${driver.name} is ${driver.status}, so they can't be put on a trip.${hint ? ' ' + hint : ''}`);
  }
  if (licenceExpired(driver.license_expiry)) {
    throw new StatusError(`${driver.name}'s licence has expired. Update the licence expiry first.`);
  }
  return driver;
}

function assertCargoFits(cargo, vehicle) {
  if (Number(cargo) > Number(vehicle.max_load_capacity)) {
    throw new StatusError(`Cargo Weight: ${km(cargo)} kg is more than ${vehicleLabel(vehicle)} can carry (${km(vehicle.max_load_capacity)} kg).`);
  }
}

router.get('/', permit('GET /api/trips'), async (req, res, next) => {
  try {
    const { status } = req.query;
    let sql = `${TRIP_SQL} WHERE 1=1`;
    const params = [];
    if (status) { sql += ' AND t.status = ?'; params.push(status); }
    sql += ' ORDER BY t.id DESC';
    const [rows] = await pool.execute(sql, params);
    const [drafts] = status && status !== 'Draft' ? [[]] : await pool.execute(`${TRIP_SQL} WHERE t.status = 'Draft'`);
    const byId = new Map([...drafts, ...rows].map(t => [t.id, t]));
    const warned = new Map(addWarnings([...byId.values()]).map(t => [t.id, t]));
    res.json(rows.map(t => warned.get(t.id)));
  } catch (err) { next(err); }
});

router.get('/:id', permit('GET /api/trips/:id'), async (req, res, next) => {
  try {
    const trip = await tripWithWarnings(pool, req.params.id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    res.json(trip);
  } catch (err) { next(err); }
});

// Create a Draft. Response carries `warnings` (double bookings) as well as the trip.
router.post('/', permit('POST /api/trips'), validateBody(schemas.trip), async (req, res, next) => {
  try {
    const { source, destination, vehicle_id, driver_id, cargo_weight, planned_distance, revenue } = req.body;
    const vehicle = await assignableVehicle(pool, vehicle_id);
    await assignableDriver(pool, driver_id);
    assertCargoFits(cargo_weight || 0, vehicle);

    const [result] = await pool.execute(
      `INSERT INTO trips (source, destination, vehicle_id, driver_id, cargo_weight, planned_distance, revenue, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Draft')`,
      [source, destination, vehicle_id, driver_id, cargo_weight || 0, planned_distance || 0, revenue || 0]
    );
    res.status(201).json(await tripWithWarnings(pool, result.insertId));
  } catch (err) { next(err); }
});

// Edit a Draft (Stage 2.5). Only a changed vehicle or driver must be free right now.
router.put('/:id', permit('PUT /api/trips/:id'), validateBody(schemas.trip, { partial: true }), async (req, res, next) => {
  try {
    const [[trip]] = await pool.execute('SELECT * FROM trips WHERE id = ?', [req.params.id]);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (trip.status !== 'Draft') {
      throw new StatusError(`Only draft trips can be edited; this one is ${trip.status}.`);
    }
    const b = req.body;
    const vehicleId = b.vehicle_id ?? trip.vehicle_id;
    const driverId  = b.driver_id ?? trip.driver_id;
    const vehicle = vehicleId !== trip.vehicle_id ? await assignableVehicle(pool, vehicleId) : await findVehicle(pool, vehicleId);
    if (driverId !== trip.driver_id) await assignableDriver(pool, driverId);
    const cargo = b.cargo_weight ?? trip.cargo_weight;
    assertCargoFits(cargo, vehicle);

    await pool.execute(
      `UPDATE trips SET source = ?, destination = ?, vehicle_id = ?, driver_id = ?, cargo_weight = ?,
              planned_distance = ?, revenue = ? WHERE id = ?`,
      [b.source ?? trip.source, b.destination ?? trip.destination, vehicleId, driverId, cargo,
       b.planned_distance ?? trip.planned_distance, b.revenue ?? trip.revenue, trip.id]
    );
    res.json(await tripWithWarnings(pool, trip.id));
  } catch (err) { next(err); }
});

// Delete a Draft (Stage 2.5). Anything that left Draft is kept for the record.
router.delete('/:id', permit('DELETE /api/trips/:id'), async (req, res, next) => {
  try {
    const [[trip]] = await pool.execute('SELECT id, status FROM trips WHERE id = ?', [req.params.id]);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (trip.status !== 'Draft') {
      const how = trip.status === 'Dispatched' ? ' Cancel it instead.' : ' It is kept for reports.';
      throw new StatusError(`Only draft trips can be deleted; this one is ${trip.status}.${how}`);
    }
    await pool.execute('DELETE FROM trips WHERE id = ?', [trip.id]);
    res.json({ message: `Draft trip #${trip.id} deleted.` });
  } catch (err) { next(err); }
});

// Dispatch: Draft → Dispatched. Re-checks everything that may have changed since the
// draft was made (Stage 2.5): statuses, archive, licence, cargo vs capacity.
router.post('/:id/dispatch', permit('POST /api/trips/:id/dispatch'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [[trip]] = await conn.execute('SELECT * FROM trips WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!trip) { await conn.rollback(); return res.status(404).json({ error: 'Trip not found' }); }
    if (trip.status !== 'Draft') throw new StatusError(`Only draft trips can be dispatched; this one is ${trip.status}.`);

    const vehicle = await findVehicle(conn, trip.vehicle_id, { forUpdate: true });
    assertNotArchived('vehicle', vehicle);
    const vehicleTo = nextStatus('vehicle', vehicle.status, 'dispatch');

    const driver = await findDriver(conn, trip.driver_id, { forUpdate: true });
    assertNotArchived('driver', driver);
    const driverTo = nextStatus('driver', driver.status, 'dispatch');
    if (licenceExpired(driver.license_expiry)) {
      throw new StatusError(`${driver.name}'s licence has expired. Update the licence expiry or pick another driver.`);
    }
    assertCargoFits(trip.cargo_weight, vehicle);

    // The vehicle's odometer right now is where this trip starts.
    await conn.execute(
      "UPDATE trips SET status = 'Dispatched', start_odometer = ?, dispatched_at = NOW() WHERE id = ?",
      [vehicle.odometer, trip.id]
    );
    await conn.execute('UPDATE vehicles SET status = ? WHERE id = ?', [vehicleTo, vehicle.id]);
    await conn.execute('UPDATE drivers  SET status = ? WHERE id = ?', [driverTo, driver.id]);

    await conn.commit();
    res.json(await tripWithWarnings(pool, trip.id));
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// Frees the vehicle and driver at the end of a trip. A v1 row whose vehicle/driver was
// no longer On Trip is left as it is rather than blocking the trip from finishing.
const freed = (kind, status, event) => (status === 'On Trip' ? nextStatus(kind, status, event) : status);

// Complete: Dispatched → Completed — requires final_odometer (≥ start) + fuel_consumed,
// records actual distance, inserts fuel log (atomic)
router.post('/:id/complete', permit('POST /api/trips/:id/complete'), validateBody(schemas.tripComplete), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const { final_odometer, fuel_consumed } = req.body;
    const [[trip]] = await conn.execute('SELECT * FROM trips WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!trip) { await conn.rollback(); return res.status(404).json({ error: 'Trip not found' }); }
    if (trip.status !== 'Dispatched') throw new StatusError(`Cannot complete a trip with status: ${trip.status}`);

    // Trips dispatched before v2 have no start reading; they complete with no actual distance.
    const start = trip.start_odometer == null ? null : Number(trip.start_odometer);
    if (start != null && Number(final_odometer) < start) {
      await conn.rollback();
      return res.status(400).json({
        error: `Final Odometer Reading: must be at least the start reading of ${start.toLocaleString('en-IN')} km.`,
      });
    }

    const vehicle = await findVehicle(conn, trip.vehicle_id, { forUpdate: true });
    const driver  = await findDriver(conn, trip.driver_id, { forUpdate: true });
    const fuelCost = parseFloat(req.body.fuel_cost) || 0;

    await conn.execute(
      `UPDATE trips
          SET status = 'Completed', final_odometer = ?, fuel_consumed = ?,
              actual_distance = IF(start_odometer IS NULL, NULL, ? - start_odometer),
              completed_at = NOW()
        WHERE id = ?`,
      [final_odometer, fuel_consumed, final_odometer, trip.id]
    );
    await conn.execute('UPDATE vehicles SET status = ?, odometer = ? WHERE id = ?',
      [freed('vehicle', vehicle.status, 'complete'), final_odometer, vehicle.id]);
    await conn.execute('UPDATE drivers SET status = ? WHERE id = ?', [freed('driver', driver.status, 'complete'), driver.id]);
    await conn.execute(
      'INSERT INTO fuel_logs (vehicle_id, trip_id, liters, cost, log_date) VALUES (?, ?, ?, ?, ?)',
      [trip.vehicle_id, trip.id, fuel_consumed, fuelCost, today()]
    );

    await conn.commit();
    res.json(await tripWithWarnings(pool, trip.id));
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// Cancel: Draft → Cancelled (nothing else changes), or Dispatched → Cancelled
// (vehicle + driver back to Available), atomically.
router.post('/:id/cancel', permit('POST /api/trips/:id/cancel'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [[trip]] = await conn.execute('SELECT * FROM trips WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!trip) { await conn.rollback(); return res.status(404).json({ error: 'Trip not found' }); }
    if (!['Draft', 'Dispatched'].includes(trip.status)) {
      throw new StatusError(`Cannot cancel a trip with status: ${trip.status}`);
    }

    await conn.execute("UPDATE trips SET status = 'Cancelled' WHERE id = ?", [trip.id]);
    if (trip.status === 'Dispatched') {
      const vehicle = await findVehicle(conn, trip.vehicle_id, { forUpdate: true });
      const driver  = await findDriver(conn, trip.driver_id, { forUpdate: true });
      await conn.execute('UPDATE vehicles SET status = ? WHERE id = ?', [freed('vehicle', vehicle.status, 'cancel'), vehicle.id]);
      await conn.execute('UPDATE drivers  SET status = ? WHERE id = ?', [freed('driver', driver.status, 'cancel'), driver.id]);
    }

    await conn.commit();
    res.json(await tripWithWarnings(pool, trip.id));
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
