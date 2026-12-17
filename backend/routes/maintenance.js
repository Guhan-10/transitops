const router = require('express').Router();
const pool   = require('../db');
const auth   = require('../middleware/auth');
const { permit } = require('../permissions');
const schemas  = require('../schemas');
const { validateBody, validateIdParam } = require('../middleware/validate');
const { nextStatus } = require('../status-rules');
const { findVehicle, assertNotArchived, openJobCount } = require('../services/records');

router.use(auth);
router.param('id', validateIdParam);

router.get('/', permit('GET /api/maintenance'), async (req, res, next) => {
  try {
    const { status, vehicle_id } = req.query;
    let sql = `
      SELECT m.*, v.name AS vehicle_name, v.registration_number
      FROM maintenance_logs m
      JOIN vehicles v ON v.id = m.vehicle_id
      WHERE 1=1
    `;
    const params = [];
    if (status)     { sql += ' AND m.status = ?';     params.push(status); }
    if (vehicle_id) { sql += ' AND m.vehicle_id = ?'; params.push(vehicle_id); }
    sql += ' ORDER BY m.id DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (err) { next(err); }
});

// Open a maintenance job — vehicle goes In Shop (Stage 2.4: not while On Trip or Retired).
router.post('/', permit('POST /api/maintenance'), validateBody(schemas.maintenance), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const { vehicle_id, description, cost } = req.body;
    const vehicle = await findVehicle(conn, vehicle_id, { forUpdate: true });
    if (!vehicle) { await conn.rollback(); return res.status(404).json({ error: 'Vehicle not found' }); }
    assertNotArchived('vehicle', vehicle);
    const to = nextStatus('vehicle', vehicle.status, 'maintenance_open');

    const [result] = await conn.execute(
      `INSERT INTO maintenance_logs (vehicle_id, description, cost, status) VALUES (?, ?, ?, 'Open')`,
      [vehicle_id, description, cost || 0]
    );
    await conn.execute('UPDATE vehicles SET status = ? WHERE id = ?', [to, vehicle_id]);

    await conn.commit();
    const [[record]] = await pool.execute(
      'SELECT m.*, v.name AS vehicle_name FROM maintenance_logs m JOIN vehicles v ON v.id = m.vehicle_id WHERE m.id = ?',
      [result.insertId]
    );
    res.status(201).json(record);
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// Close a job — the vehicle is Available again only when no other job is open (Stage 2.4).
router.post('/:id/close', permit('POST /api/maintenance/:id/close'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [[record]] = await conn.execute('SELECT * FROM maintenance_logs WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!record) { await conn.rollback(); return res.status(404).json({ error: 'Maintenance record not found' }); }
    if (record.status === 'Closed') {
      await conn.rollback();
      return res.status(409).json({ error: 'Maintenance record is already closed' });
    }

    const vehicle = await findVehicle(conn, record.vehicle_id, { forUpdate: true });
    const to = nextStatus('vehicle', vehicle.status, 'maintenance_close',
      { otherOpenJobs: await openJobCount(conn, vehicle.id, { except: record.id }) });

    await conn.execute(
      "UPDATE maintenance_logs SET status = 'Closed', closed_at = NOW() WHERE id = ?",
      [req.params.id]
    );
    await conn.execute('UPDATE vehicles SET status = ? WHERE id = ?', [to, vehicle.id]);

    await conn.commit();
    const [[updated]] = await pool.execute('SELECT * FROM maintenance_logs WHERE id = ?', [req.params.id]);
    res.json(updated);
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
