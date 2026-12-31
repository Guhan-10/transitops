/**
 * The audit log (Stage 4.2), read-only. Fleet Manager only.
 *
 *   GET /api/audit?entity=vehicle&entity_id=3   one record's history
 *   GET /api/audit?user_id=7                    everything one person did
 *   GET /api/audit?q=KA01AB1001                 search the summaries
 *   &limit=100 (max 500) &before=<id>           newest first; pass the last id for the next page
 *
 * There is deliberately no PUT or DELETE: entries can't be edited or removed from the app.
 */
const router = require('express').Router();
const pool   = require('../db');
const auth   = require('../middleware/auth');
const { permit } = require('../permissions');
const { ENTITIES } = require('../audit');

router.use(auth);

const ENTITY_NAMES = Object.values(ENTITIES).map(e => e.entity);
const whole = v => (/^[1-9]\d{0,17}$/.test(String(v ?? '')) ? String(v) : null);

router.get('/', permit('GET /api/audit'), async (req, res, next) => {
  try {
    const { entity, q } = req.query;
    const where = [];
    const params = [];
    if (entity) {
      if (!ENTITY_NAMES.includes(entity)) {
        return res.status(400).json({ error: `entity must be one of: ${ENTITY_NAMES.join(', ')}` });
      }
      where.push('entity = ?'); params.push(entity);
    }
    for (const [param, column] of [['entity_id', 'entity_id'], ['user_id', 'user_id'], ['before', 'id']]) {
      if (req.query[param] === undefined) continue;
      const value = whole(req.query[param]);
      if (!value) return res.status(400).json({ error: `${param} must be a positive whole number` });
      where.push(param === 'before' ? 'id < ?' : `${column} = ?`); params.push(value);
    }
    if (q) { where.push('summary LIKE ?'); params.push(`%${String(q).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`); }
    const limit = Math.min(Number(whole(req.query.limit)) || 100, 500);

    const [rows] = await pool.query(
      `SELECT id, created_at, user_id, user_name, user_role, action, entity, entity_id, summary, old_value, new_value
       FROM audit_log${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
       ORDER BY id DESC LIMIT ${limit}`, params);
    res.json(rows);
  } catch (err) { next(err); }
});

module.exports = router;
