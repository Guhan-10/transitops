const router   = require('express').Router();
const bcrypt   = require('bcryptjs');
const pool     = require('../db');
const schemas  = require('../schemas');
const { validateBody } = require('../middleware/validate');
const { signIn } = require('../tokens');
const { writeEntry } = require('../audit');
const { findInviteByToken, GONE, INVALID, ROLE_LABELS } = require('../services/invites');

// POST /api/auth/signup — closed (Stage 1.3). Accounts are created by the fleet:
// the first admin with `npm run create-user`, everyone else by invite (Stage 4.1).
router.post('/signup', (req, res) => {
  res.status(403).json({
    error: 'Public sign-up is closed. Ask your fleet manager to invite you.',
  });
});

// POST /api/auth/login
router.post('/login', validateBody(schemas.login), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const [[user]] = await pool.execute(
      'SELECT id, name, email, password_hash, role, active FROM users WHERE email = ?',
      [email]
    );
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    // Checked after the password, so the message doesn't reveal which emails have accounts.
    if (!user.active) {
      return res.status(403).json({ error: 'This account has been deactivated. Ask your fleet manager if you need access again.' });
    }
    res.json(signIn(user));
  } catch (err) {
    next(err);
  }
});

// Stage 4.1: the invite page shows who invited you and as what before you set a password.
router.post('/invite-info', validateBody(schemas.inviteToken), async (req, res, next) => {
  try {
    const invite = await findInviteByToken(pool, req.body.token);
    if (!invite) return res.status(404).json({ error: INVALID });
    if (invite.status !== 'Pending') return res.status(410).json({ error: GONE[invite.status], status: invite.status });
    const { email, name, role, invited_by_name, expires_at } = invite;
    res.json({ email, name, role, invited_by_name, expires_at });
  } catch (err) {
    next(err);
  }
});

// Accepting creates the account with the invited role; the link then never works again.
router.post('/accept-invite', validateBody(schemas.acceptInvite), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const invite = await findInviteByToken(conn, req.body.token, { forUpdate: true });
    if (!invite) { await conn.rollback(); return res.status(404).json({ error: INVALID }); }
    if (invite.status !== 'Pending') {
      await conn.rollback();
      return res.status(410).json({ error: GONE[invite.status], status: invite.status });
    }
    const [[taken]] = await conn.execute('SELECT id FROM users WHERE email = ?', [invite.email]);
    if (taken) {
      await conn.rollback();
      return res.status(409).json({ error: `An account for ${invite.email} already exists. Sign in instead.` });
    }

    const hash = await bcrypt.hash(req.body.password, 10);
    const [result] = await conn.execute(
      'INSERT INTO users (name, email, password_hash, role, invited_by) VALUES (?, ?, ?, ?, ?)',
      [req.body.name, invite.email, hash, invite.role, invite.invited_by]);
    const user = { id: result.insertId, name: req.body.name, email: invite.email, role: invite.role };
    await conn.execute('UPDATE invites SET accepted_at = NOW(), accepted_user_id = ? WHERE id = ?', [user.id, invite.id]);
    await writeEntry(conn, user, {
      action: 'user.join', entity: 'user', entityId: user.id,
      summary: `${user.name} accepted ${invite.invited_by_name}'s invite and joined as ${ROLE_LABELS[user.role]}`,
      newValue: { name: user.name, email: user.email, role: user.role, invite_id: invite.id },
    });
    await conn.commit();
    res.status(201).json(signIn(user));
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
