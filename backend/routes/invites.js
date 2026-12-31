/**
 * Invites (Stage 4.1). A Fleet Manager invites someone by email with a role; the response
 * carries the invite token once, which the app turns into a link to send (email, WhatsApp).
 * The link works once, for INVITE_DAYS days (default 7), until it is used or revoked.
 * Accepting is public: POST /api/auth/invite-info and /api/auth/accept-invite.
 */
const router  = require('express').Router();
const pool    = require('../db');
const auth    = require('../middleware/auth');
const { permit } = require('../permissions');
const schemas = require('../schemas');
const { validateBody, validateIdParam } = require('../middleware/validate');
const { StatusError } = require('../status-rules');
const { INVITE_DAYS, INVITE_SQL, newToken, hashToken, findInvite } = require('../services/invites');

router.use(auth);
router.param('id', validateIdParam);

router.get('/', permit('GET /api/invites'), async (req, res, next) => {
  try {
    const [rows] = await pool.execute(`${INVITE_SQL} ORDER BY i.id DESC LIMIT 200`);
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', permit('POST /api/invites'), validateBody(schemas.invite), async (req, res, next) => {
  try {
    const { name, email, role } = req.body;
    const [[user]] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (user) throw new StatusError(`${email} already has an account. Change their role on the Team page instead.`);
    const [[pending]] = await pool.execute(
      `SELECT i.id FROM invites i WHERE i.email = ? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > NOW()`,
      [email]);
    if (pending) throw new StatusError(`${email} already has a pending invite. Revoke it first to send a new link.`);

    const token = newToken();
    const [result] = await pool.execute(
      `INSERT INTO invites (email, name, role, token_hash, invited_by, expires_at)
       VALUES (?, ?, ?, ?, ?, NOW() + INTERVAL ? DAY)`,
      [email, name, role, hashToken(token), req.user.id, INVITE_DAYS]);
    // The token is in this response only; it can't be looked up again.
    res.status(201).json({ ...(await findInvite(pool, result.insertId)), token });
  } catch (err) { next(err); }
});

router.post('/:id/revoke', permit('POST /api/invites/:id/revoke'), async (req, res, next) => {
  try {
    const invite = await findInvite(pool, req.params.id);
    if (!invite) return res.status(404).json({ error: 'Invite not found' });
    if (invite.status !== 'Pending') throw new StatusError(`This invite is ${invite.status.toLowerCase()}, so it can't be revoked.`);
    await pool.execute('UPDATE invites SET revoked_at = NOW() WHERE id = ?', [invite.id]);
    res.json(await findInvite(pool, invite.id));
  } catch (err) { next(err); }
});

module.exports = router;
