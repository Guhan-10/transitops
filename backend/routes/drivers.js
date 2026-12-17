const router = require('express').Router();
const pool   = require('../db');
const auth   = require('../middleware/auth');
const { permit } = require('../permissions');
const schemas  = require('../schemas');
const { validateBody, validateIdParam } = require('../middleware/validate');
const { manualChange, StatusError, assertStatusUnchanged } = require('../status-rules');
const { findDriver, assertNotArchived, driverHistory, draftTripsUsing, tripList } = require('../services/records');

router.use(auth);
router.param('id', validateIdParam);

function archivedFilter(value) {
  if (value === 'include') return '';
  if (value === 'only') return ' AND archived_at IS NOT NULL';
  return ' AND archived_at IS NULL';
}

// GET /api/drivers — ?status=, ?archived=include|only (archived drivers hidden by default)
router.get('/', permit('GET /api/drivers'), async (req, res, next) => {
  try {
    const { status, archived } = req.query;
    let sql = 'SELECT * FROM drivers WHERE 1=1' + archivedFilter(archived);
    const params = [];
    if (status) { sql += ' AND status = ?'; params.push(status); }
    sql += ' ORDER BY id DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/:id', permit('GET /api/drivers/:id'), async (req, res, next) => {
  try {
    const row = await findDriver(pool, req.params.id);
    if (!row) return res.status(404).json({ error: 'Driver not found' });
    res.json(row);
  } catch (err) { next(err); }
});

async function duplicateMessage(licence) {
  const [[other]] = await pool.execute('SELECT archived_at FROM drivers WHERE license_number = ?', [licence]);
  return other && other.archived_at
    ? `License number ${licence} belongs to an archived driver. Restore them instead of adding them again.`
    : 'License number already exists';
}

// New drivers always start Available.
router.post('/', permit('POST /api/drivers'), validateBody(schemas.driver), async (req, res, next) => {
  try {
    if (req.body.status !== 'Available') assertStatusUnchanged('driver', undefined, req.body.status);
    const { name, license_number, license_category, license_expiry, contact_number, safety_score } = req.body;
    const [result] = await pool.execute(
      `INSERT INTO drivers (name, license_number, license_category, license_expiry, contact_number, safety_score, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Available')`,
      [name, license_number, license_category, license_expiry, contact_number || null, safety_score ?? 100]
    );
    res.status(201).json(await findDriver(pool, result.insertId));
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: await duplicateMessage(req.body.license_number) });
    next(err);
  }
});

router.put('/:id', permit('PUT /api/drivers/:id'), validateBody(schemas.driver, { partial: true }), async (req, res, next) => {
  try {
    const { name, license_number, license_category, license_expiry, contact_number, safety_score } = req.body;
    const existing = await findDriver(pool, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Driver not found' });
    assertNotArchived('driver', existing);
    assertStatusUnchanged('driver', existing.status, req.body.status);

    await pool.execute(
      `UPDATE drivers SET name=?, license_number=?, license_category=?, license_expiry=?,
       contact_number=?, safety_score=? WHERE id=?`,
      [
        name             ?? existing.name,
        license_number   ?? existing.license_number,
        license_category ?? existing.license_category,
        license_expiry   ?? existing.license_expiry,
        contact_number   !== undefined ? contact_number : existing.contact_number,
        safety_score     ?? existing.safety_score,
        req.params.id,
      ]
    );
    res.json(await findDriver(pool, req.params.id));
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: await duplicateMessage(req.body.license_number) });
    next(err);
  }
});

// Mark Off Duty / Mark Available / Suspend / Reinstate (Stage 2.4). Body: { status }.
router.post('/:id/status', permit('POST /api/drivers/:id/status'), validateBody(schemas.driverStatus), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const driver = await findDriver(conn, req.params.id, { forUpdate: true });
    if (!driver) { await conn.rollback(); return res.status(404).json({ error: 'Driver not found' }); }
    assertNotArchived('driver', driver);

    const { to } = manualChange('driver', driver.status, req.body.status);
    await conn.execute('UPDATE drivers SET status = ? WHERE id = ?', [to, driver.id]);
    await conn.commit();
    res.json(await findDriver(pool, driver.id));
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// Stage 2.6: a driver with trips is archived (old trips keep their name); one with none is deleted.
router.delete('/:id', permit('DELETE /api/drivers/:id'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const driver = await findDriver(conn, req.params.id, { forUpdate: true });
    if (!driver) { await conn.rollback(); return res.status(404).json({ error: 'Driver not found' }); }
    if (driver.archived_at) throw new StatusError(`${driver.name} is already archived.`);
    if (driver.status === 'On Trip') throw new StatusError('This driver is On Trip. Complete or cancel their trip first.');
    const drafts = await draftTripsUsing(conn, 'driver_id', driver.id);
    if (drafts.length) throw new StatusError(`This driver is on draft trip ${tripList(drafts)}. Edit or delete the draft first.`);

    if (await driverHistory(conn, driver.id)) {
      await conn.execute('UPDATE drivers SET archived_at = NOW() WHERE id = ?', [driver.id]);
      await conn.commit();
      return res.json({
        archived: true,
        message: `${driver.name} was archived, not deleted: their past trips still show their name.`,
      });
    }
    await conn.execute('DELETE FROM drivers WHERE id = ?', [driver.id]);
    await conn.commit();
    res.json({ archived: false, message: `${driver.name} was deleted.` });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

router.post('/:id/restore', permit('POST /api/drivers/:id/restore'), async (req, res, next) => {
  try {
    const driver = await findDriver(pool, req.params.id);
    if (!driver) return res.status(404).json({ error: 'Driver not found' });
    if (!driver.archived_at) throw new StatusError(`${driver.name} is not archived.`);
    await pool.execute('UPDATE drivers SET archived_at = NULL WHERE id = ?', [driver.id]);
    res.json(await findDriver(pool, driver.id));
  } catch (err) { next(err); }
});

module.exports = router;
