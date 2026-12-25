const jwt = require('jsonwebtoken');

/**
 * Signs the login token. Demo sessions carry demo: true so the app can show the demo
 * banner; they are shorter because the demo data is reloaded every night anyway.
 * Returns the body both login routes send: { token, user }.
 */
function signIn({ id, name, email, role }, { demo = false } = {}) {
  const user  = demo ? { id, name, email, role, demo: true } : { id, name, email, role };
  const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: demo ? '12h' : '24h' });
  return { token, user };
}

module.exports = { signIn };
