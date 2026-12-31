const jwt  = require('jsonwebtoken');
const pool = require('../db');

/**
 * Verifies the Bearer JWT and attaches req.user = { id, name, email, role, demo? }.
 *
 * Stage 4.1: the user is looked up on every request, so a deactivated user's token is
 * refused at once and a role change applies on their next click; the role in the token
 * is not trusted. A token for a user who no longer exists (e.g. after the demo reset) is refused too.
 */
async function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }
  let payload;
  try {
    payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Token invalid or expired' });
  }
  try {
    const [[user]] = await pool.execute('SELECT id, name, email, role, active FROM users WHERE id = ?', [payload.id]);
    if (!user) return res.status(401).json({ error: 'This account no longer exists. Please sign in again.' });
    if (!user.active) {
      return res.status(401).json({ error: 'This account has been deactivated. Ask your fleet manager if you need access again.' });
    }
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
    if (payload.demo) req.user.demo = true;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = authenticate;
