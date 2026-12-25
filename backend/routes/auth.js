const router   = require('express').Router();
const bcrypt   = require('bcryptjs');
const pool     = require('../db');
const schemas  = require('../schemas');
const { validateBody } = require('../middleware/validate');
const { signIn } = require('../tokens');

// POST /api/auth/signup — closed (Stage 1.3). Accounts are created by the fleet:
// the first admin with `npm run create-user`, everyone else by invite (Stage 4).
router.post('/signup', (req, res) => {
  res.status(403).json({
    error: 'Public sign-up is closed. Ask your fleet manager to create an account for you.',
  });
});

// POST /api/auth/login
router.post('/login', validateBody(schemas.login), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const [[user]] = await pool.execute(
      'SELECT id, name, email, password_hash, role FROM users WHERE email = ?',
      [email]
    );
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    res.json(signIn(user));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
