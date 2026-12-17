const router = require('express').Router();
const pool   = require('../db');
const auth   = require('../middleware/auth');
const { permit } = require('../permissions');
const schemas  = require('../schemas');
const { validateBody, validateIdParam } = require('../middleware/validate');
const { manualChange, StatusError, assertStatusUnchanged } = require('../status-rules');
const {
  findVehicle, assertNotArchived, openJobCount, vehicleHistory, draftTripsUsing, tripList, vehicleLabel,
} = require('../services/records');

router.use(auth);
router.param('id', validateIdParam);

// ?archived=include → all, ?archived=only → archived only; default hides archived vehicles.
function archivedFilter(value) {
  if (value === 'include') return '';
  if (value === 'only') return ' AND archived_at IS NOT NULL';
  return ' AND archived_at IS NULL';
}

router.get('/', permit('GET /api/vehicles'), async (req, res, next) => {
  try {
    const { status, type, region, archived } = req.query;
    let sql    = 'SELECT * FROM vehicles WHERE 1=1' + archivedFilter(archived);
    const params = [];
    if (status) { sql += ' AND status = ?';  params.push(status); }
    if (type)   { sql += ' AND type = ?';    params.push(type); }
    if (region) { sql += ' AND region = ?';  params.push(region); }
    sql += ' ORDER BY id DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/:id', permit('GET /api/vehicles/:id'), async (req, res, next) => {
  try {
    const row = await findVehicle(pool, req.params.id);
    if (!row) return res.status(404).json({ error: 'Vehicle not found' });
    res.json(row);
  } catch (err) { next(err); }
});

async function duplicateMessage(registration) {
  const [[other]] = await pool.execute('SELECT archived_at FROM vehicles WHERE registration_number = ?', [registration]);
  return other && other.archived_at
    ? `Registration number ${registration} belongs to an archived vehicle. Restore it instead of adding it again.`
    : 'Registration number already exists';
}

// New vehicles always start Available (status is set by trips, maintenance, Retire/Reinstate).
router.post('/', permit('POST /api/vehicles'), validateBody(schemas.vehicle), async (req, res, next) => {
  try {
    if (req.body.status !== 'Available') assertStatusUnchanged('vehicle', undefined, req.body.status);
    const { registration_number, name, type, region, max_load_capacity, odometer, acquisition_cost } = req.body;
    const [result] = await pool.execute(
      `INSERT INTO vehicles (registration_number, name, type, region, max_load_capacity, odometer, acquisition_cost, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Available')`,
      [registration_number, name, type, region || null, max_load_capacity || 0, odometer || 0, acquisition_cost || 0]
    );
    res.status(201).json(await findVehicle(pool, result.insertId));
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: await duplicateMessage(req.body.registration_number) });
    next(err);
  }
});

router.put('/:id', permit('PUT /api/vehicles/:id'), validateBody(schemas.vehicle, { partial: true }), async (req, res, next) => {
  try {
    const { registration_number, name, type, region, max_load_capacity, odometer, acquisition_cost } = req.body;
    const existing = await findVehicle(pool, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Vehicle not found' });
    assertNotArchived('vehicle', existing);
    assertStatusUnchanged('vehicle', existing.status, req.body.status);

    await pool.execute(
      `UPDATE vehicles SET registration_number=?, name=?, type=?, region=?,
       max_load_capacity=?, odometer=?, acquisition_cost=? WHERE id=?`,
      [
        registration_number  ?? existing.registration_number,
        name                 ?? existing.name,
        type                 ?? existing.type,
        region               !== undefined ? region : existing.region,
        max_load_capacity    ?? existing.max_load_capacity,
        odometer             ?? existing.odometer,
        acquisition_cost     ?? existing.acquisition_cost,
        req.params.id,
      ]
    );
    res.json(await findVehicle(pool, req.params.id));
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: await duplicateMessage(req.body.registration_number) });
    next(err);
  }
});

// Retire / Reinstate (Stage 2.4). Body: { status: 'Retired' | 'Available' }.
router.post('/:id/status', permit('POST /api/vehicles/:id/status'), validateBody(schemas.vehicleStatus), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const vehicle = await findVehicle(conn, req.params.id, { forUpdate: true });
    if (!vehicle) { await conn.rollback(); return res.status(404).json({ error: 'Vehicle not found' }); }
    assertNotArchived('vehicle', vehicle);

    const { to } = manualChange('vehicle', vehicle.status, req.body.status,
      { openJobs: await openJobCount(conn, vehicle.id) });
    await conn.execute('UPDATE vehicles SET status = ? WHERE id = ?', [to, vehicle.id]);
    await conn.commit();
    res.json(await findVehicle(pool, vehicle.id));
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// Stage 2.6: a vehicle with any history is archived (kept for reports and old trips);
// one with none is deleted outright.
router.delete('/:id', permit('DELETE /api/vehicles/:id'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const vehicle = await findVehicle(conn, req.params.id, { forUpdate: true });
    if (!vehicle) { await conn.rollback(); return res.status(404).json({ error: 'Vehicle not found' }); }
    if (vehicle.archived_at) throw new StatusError(`${vehicleLabel(vehicle)} is already archived.`);
    if (vehicle.status === 'On Trip') throw new StatusError('This vehicle is On Trip. Complete or cancel its trip first.');
    if (await openJobCount(conn, vehicle.id)) throw new StatusError('This vehicle has open maintenance. Close it first.');
    const drafts = await draftTripsUsing(conn, 'vehicle_id', vehicle.id);
    if (drafts.length) throw new StatusError(`This vehicle is on draft trip ${tripList(drafts)}. Edit or delete the draft first.`);

    if (await vehicleHistory(conn, vehicle.id)) {
      await conn.execute('UPDATE vehicles SET archived_at = NOW() WHERE id = ?', [vehicle.id]);
      await conn.commit();
      return res.json({
        archived: true,
        message: `${vehicleLabel(vehicle)} was archived, not deleted: it has trip, fuel, maintenance or expense history that reports still use.`,
      });
    }
    await conn.execute('DELETE FROM vehicles WHERE id = ?', [vehicle.id]);
    await conn.commit();
    res.json({ archived: false, message: `${vehicleLabel(vehicle)} was deleted.` });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

router.post('/:id/restore', permit('POST /api/vehicles/:id/restore'), async (req, res, next) => {
  try {
    const vehicle = await findVehicle(pool, req.params.id);
    if (!vehicle) return res.status(404).json({ error: 'Vehicle not found' });
    if (!vehicle.archived_at) throw new StatusError(`${vehicleLabel(vehicle)} is not archived.`);
    await pool.execute('UPDATE vehicles SET archived_at = NULL WHERE id = ?', [vehicle.id]);
    res.json(await findVehicle(pool, vehicle.id));
  } catch (err) { next(err); }
});

module.exports = router;
