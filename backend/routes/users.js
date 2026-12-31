/**
 * The team (Stage 4.1): list users, change a role, deactivate or reactivate.
 * Fleet Manager only. Invites are in routes/invites.js.
 *
 * The fleet can never lock itself out: you can't change your own role or deactivate
 * yourself, and only an active Fleet Manager can make changes, so one always remains.
 */
const router  = require('express').Router();
const pool    = require('../db');
const auth    = require('../middleware/auth');
const { permit } = require('../permissions');
const schemas = require('../schemas');
const { validateBody, validateIdParam } = require('../middleware/validate');
const { StatusError } = require('../status-rules');
const { isDemoAccount } = require('../demo');
const { ROLE_LABELS } = require('../services/invites');

router.use(auth);
router.param('id', validateIdParam);

const USER_SQL = `
  SELECT u.id, u.name, u.email, u.role, u.active = 1 AS active, u.created_at, u.deactivated_at,
         u.invited_by, inviter.name AS invited_by_name
  FROM users u LEFT JOIN users inviter ON inviter.id = u.invited_by`;

const shape = row => row && { ...row, active: Boolean(row.active) };

async function findUser(db, id, { forUpdate = false } = {}) {
  const [[row]] = await db.execute(`${USER_SQL} WHERE u.id = ?${forUpdate ? ' FOR UPDATE' : ''}`, [id]);
  return shape(row || null);
}

const refuse = (status, message) => Object.assign(new StatusError(message), { status });

// Shared checks before changing someone else's account.
function assertCanChange(req, target) {
  if (!target) throw refuse(404, 'User not found');
  if (target.id === req.user.id) {
    throw refuse(409, "You can't change your own account here. Ask another Fleet Manager.");
  }
  if (isDemoAccount(target.email)) {
    throw refuse(403, "The demo accounts can't be changed in the live demo. Invite a new user to try this.");
  }
}

// Runs `change(conn, target)` in a transaction after the checks; answers with the updated user.
function changeUser(change) {
  return async (req, res, next) => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const target = await findUser(conn, req.params.id, { forUpdate: true });
      assertCanChange(req, target);
      await change(conn, target, req);
      await conn.commit();
      res.json(await findUser(pool, target.id));
    } catch (err) {
      await conn.rollback();
      next(err);
    } finally {
      conn.release();
    }
  };
}

router.get('/', permit('GET /api/users'), async (req, res, next) => {
  try {
    const [rows] = await pool.execute(`${USER_SQL} ORDER BY u.active DESC, u.name`);
    res.json(rows.map(shape));
  } catch (err) { next(err); }
});

// Body: { role }. Takes effect on the user's next request (auth reads the role from the database).
router.put('/:id', permit('PUT /api/users/:id'), validateBody(schemas.userRole),
  changeUser(
    async (conn, target, req) => {
      if (target.role === req.body.role) throw refuse(409, `${target.name} is already a ${ROLE_LABELS[req.body.role]}.`);
      await conn.execute('UPDATE users SET role = ? WHERE id = ?', [req.body.role, target.id]);
    }));

// Their existing token stops working at once: auth checks `active` on every request.
router.post('/:id/deactivate', permit('POST /api/users/:id/deactivate'),
  changeUser(
    async (conn, target) => {
      if (!target.active) throw refuse(409, `${target.name} is already deactivated.`);
      await conn.execute('UPDATE users SET active = 0, deactivated_at = NOW() WHERE id = ?', [target.id]);
    }));

router.post('/:id/activate', permit('POST /api/users/:id/activate'),
  changeUser(
    async (conn, target) => {
      if (target.active) throw refuse(409, `${target.name} is already active.`);
      await conn.execute('UPDATE users SET active = 1, deactivated_at = NULL WHERE id = ?', [target.id]);
    }));

module.exports = router;
