const router = require('express').Router();
const pool   = require('../db');
const auth   = require('../middleware/auth');
const { permit } = require('../permissions');
const schemas  = require('../schemas');
const { validateBody, validateIdParam } = require('../middleware/validate');
const { assertCostTarget } = require('../services/records');

router.use(auth);
router.param('id', validateIdParam);

// GET /api/expenses
router.get('/', permit('GET /api/expenses'), async (req, res, next) => {
  try {
    const { vehicle_id, trip_id } = req.query;
    let sql = `
      SELECT e.*, v.name AS vehicle_name, v.registration_number,
             t.source AS trip_source, t.destination AS trip_destination
      FROM expenses e
      JOIN vehicles v ON v.id = e.vehicle_id
      LEFT JOIN trips t ON t.id = e.trip_id
      WHERE 1=1
    `;
    const params = [];
    if (vehicle_id) { sql += ' AND e.vehicle_id = ?'; params.push(vehicle_id); }
    if (trip_id)    { sql += ' AND e.trip_id = ?';    params.push(trip_id); }
    sql += ' ORDER BY e.id DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (err) { next(err); }
});

// POST /api/expenses — optional trip_id (Stage 2.7): the trip must be for the same vehicle
router.post('/', permit('POST /api/expenses'), validateBody(schemas.expense), async (req, res, next) => {
  try {
    const { vehicle_id, trip_id, type, amount, expense_date } = req.body;
    await assertCostTarget(pool, vehicle_id, trip_id);
    const [result] = await pool.execute(
      'INSERT INTO expenses (vehicle_id, trip_id, type, amount, expense_date) VALUES (?, ?, ?, ?, ?)',
      [vehicle_id, trip_id || null, type, amount, expense_date]
    );
    const [[row]] = await pool.execute('SELECT * FROM expenses WHERE id = ?', [result.insertId]);
    res.status(201).json(row);
  } catch (err) { next(err); }
});

// DELETE /api/expenses/:id
router.delete('/:id', permit('DELETE /api/expenses/:id'), async (req, res, next) => {
  try {
    const [[row]] = await pool.execute('SELECT id FROM expenses WHERE id = ?', [req.params.id]);
    if (!row) return res.status(404).json({ error: 'Expense not found' });
    await pool.execute('DELETE FROM expenses WHERE id = ?', [req.params.id]);
    res.json({ message: 'Expense deleted' });
  } catch (err) { next(err); }
});

module.exports = router;
