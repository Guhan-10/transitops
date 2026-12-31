/**
 * Requests and approvals (Stage 4.3). A Safety Officer asks to archive a driver; a Driver
 * asks to cancel a trip. Only a Fleet Manager approves or rejects. Approving does the action
 * with the same rules as the Fleet Manager's own button (services/actions.js), in the same
 * transaction, and writes an audit entry for it as well as for the decision.
 */
const router  = require('express').Router();
const pool    = require('../db');
const auth    = require('../middleware/auth');
const { permit } = require('../permissions');
const schemas = require('../schemas');
const { validateBody, validateIdParam } = require('../middleware/validate');
const { StatusError } = require('../status-rules');
const { archiveDriver, cancelTrip } = require('../services/actions');
const { findDriver } = require('../services/records');
const { writeEntry, loadRow, diff } = require('../audit');
const { ROLE_LABELS } = require('../services/invites');

router.use(auth);
router.param('id', validateIdParam);

// Who may ask for what, and what approving does.
const TYPES = {
  archive_driver: {
    roles: ['SafetyOfficer'],
    label: 'archive a driver',
    async check(db, id) {
      const driver = await findDriver(db, id);
      if (!driver) throw badRequest("Record: the selected driver doesn't exist. Refresh the page and choose again.");
      if (driver.archived_at) throw new StatusError(`${driver.name} is already archived.`);
    },
    async approve(conn, id) {
      const { driver, archived, message } = await archiveDriver(conn, id);
      const after = archived ? await loadRow(conn, 'drivers', driver.id) : null;
      return {
        message,
        entry: {
          action: archived ? 'driver.archive' : 'driver.delete', entity: 'driver', entityId: driver.id,
          verb: archived ? 'archived' : 'deleted', name: driver.name,
          oldValue: archived ? { archived_at: null } : driver,
          newValue: archived ? { archived_at: after.archived_at } : null,
        },
      };
    },
  },
  cancel_trip: {
    roles: ['Driver'],
    label: 'cancel a trip',
    async check(db, id) {
      const [[trip]] = await db.execute('SELECT id, status FROM trips WHERE id = ?', [id]);
      if (!trip) throw badRequest("Record: the selected trip doesn't exist. Refresh the page and choose again.");
      if (!['Draft', 'Dispatched'].includes(trip.status)) {
        throw new StatusError(`Trip #${trip.id} is ${trip.status}; only draft or dispatched trips can be cancelled.`);
      }
    },
    async approve(conn, id) {
      const { trip } = await cancelTrip(conn, id);
      const after = await loadRow(conn, 'trips', id);
      const { old, now } = diff(trip, after);
      return {
        message: `Trip #${trip.id} was cancelled.`,
        entry: {
          action: 'trip.cancel', entity: 'trip', entityId: trip.id, verb: 'cancelled',
          name: `trip #${trip.id} (${trip.source} → ${trip.destination})`, oldValue: old, newValue: now,
        },
      };
    },
  },
};

const badRequest = message => Object.assign(new StatusError(message), { status: 400 });

const REQUEST_SQL = `
  SELECT r.*, requester.name AS requested_by_name, requester.role AS requested_by_role, decider.name AS decided_by_name,
         CASE r.type
           WHEN 'archive_driver' THEN d.name
           WHEN 'cancel_trip'    THEN CONCAT('Trip #', t.id, ': ', t.source, ' → ', t.destination)
         END AS target_label,
         CASE r.type WHEN 'archive_driver' THEN IF(d.archived_at IS NULL, 'Active', 'Archived') ELSE t.status END AS target_status
  FROM requests r
  JOIN users requester    ON requester.id = r.requested_by
  LEFT JOIN users decider ON decider.id = r.decided_by
  LEFT JOIN drivers d ON r.type = 'archive_driver' AND d.id = r.target_id
  LEFT JOIN trips t   ON r.type = 'cancel_trip'    AND t.id = r.target_id`;

async function findRequest(db, id) {
  const [[row]] = await db.execute(`${REQUEST_SQL} WHERE r.id = ?`, [id]);
  return row || null;
}

// Fleet Manager: every request (?status=Pending to filter). Others: only their own.
router.get('/', permit('GET /api/requests'), async (req, res, next) => {
  try {
    const where = [];
    const params = [];
    if (req.user.role !== 'FleetManager') { where.push('r.requested_by = ?'); params.push(req.user.id); }
    if (['Pending', 'Approved', 'Rejected'].includes(req.query.status)) { where.push('r.status = ?'); params.push(req.query.status); }
    const [rows] = await pool.execute(
      `${REQUEST_SQL}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
       ORDER BY r.status = 'Pending' DESC, r.id DESC LIMIT 200`, params);
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', permit('POST /api/requests'), validateBody(schemas.request), async (req, res, next) => {
  try {
    const { type, target_id, reason } = req.body;
    const spec = TYPES[type];
    if (!spec.roles.includes(req.user.role)) {
      return res.status(403).json({
        error: `A ${ROLE_LABELS[req.user.role]} can't ask to ${spec.label}. Only ${spec.roles.map(r => ROLE_LABELS[r]).join(' or ')} can.`,
      });
    }
    await spec.check(pool, target_id);
    const [[open]] = await pool.execute(
      "SELECT id FROM requests WHERE type = ? AND target_id = ? AND status = 'Pending'", [type, target_id]);
    if (open) throw new StatusError(`Request #${open.id} to ${spec.label} for this record is already waiting for the Fleet Manager.`);

    const [result] = await pool.execute(
      'INSERT INTO requests (type, target_id, reason, requested_by) VALUES (?, ?, ?, ?)',
      [type, target_id, reason, req.user.id]);
    res.status(201).json(await findRequest(pool, result.insertId));
  } catch (err) { next(err); }
});

// Locks the request; it must still be Pending (nobody decides twice).
async function lockPending(conn, id) {
  const [[row]] = await conn.execute('SELECT * FROM requests WHERE id = ? FOR UPDATE', [id]);
  if (!row) throw Object.assign(new StatusError('Request not found'), { status: 404 });
  if (row.status !== 'Pending') throw new StatusError(`Request #${row.id} was already ${row.status.toLowerCase()}.`);
  return row;
}

router.post('/:id/approve', permit('POST /api/requests/:id/approve'), validateBody(schemas.decision), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const request = await lockPending(conn, req.params.id);
    let outcome;
    try {
      outcome = await TYPES[request.type].approve(conn, request.target_id);
    } catch (err) {
      if (err instanceof StatusError && err.status === 409) err.message = `Can't approve yet: ${err.message}`;
      throw err;
    }
    await conn.execute(
      "UPDATE requests SET status = 'Approved', decided_by = ?, decided_at = NOW(), decision_note = ? WHERE id = ?",
      [req.user.id, req.body.note ?? null, request.id]);
    const { verb, name, ...entry } = outcome.entry;
    await writeEntry(conn, req.user, { ...entry, summary: `${req.user.name} ${verb} ${name} (approving request #${request.id})` });
    await conn.commit();
    res.json({ ...(await findRequest(pool, request.id)), message: outcome.message });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

router.post('/:id/reject', permit('POST /api/requests/:id/reject'), validateBody(schemas.decision), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const request = await lockPending(conn, req.params.id);
    await conn.execute(
      "UPDATE requests SET status = 'Rejected', decided_by = ?, decided_at = NOW(), decision_note = ? WHERE id = ?",
      [req.user.id, req.body.note ?? null, request.id]);
    await conn.commit();
    res.json(await findRequest(pool, request.id));
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
