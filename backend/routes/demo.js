/**
 * Live demo routes (step 6.7). All public in the permission matrix; see demo.js.
 *
 *   GET  /api/demo         is the demo on? which roles can a visitor try? when was the data loaded?
 *   POST /api/demo/login   { role } → a token for that role's reference user (DEMO_MODE only)
 *   POST /api/demo/reset   reload the reference dataset (DEMO_MODE + Bearer DEMO_RESET_TOKEN)
 */
const router  = require('express').Router();
const pool    = require('../db');
const schemas = require('../schemas');
const { validateBody } = require('../middleware/validate');
const { signIn } = require('../tokens');
const demo = require('../demo');

const NOT_AVAILABLE = { error: 'The demo is not available on this server.' };

router.get('/', async (req, res, next) => {
  try {
    if (!demo.demoEnabled()) return res.json({ enabled: false });
    const [[row]] = await pool.query('SELECT MIN(created_at) AS loaded_at FROM users WHERE email IN (?)', [demo.demoEmails()]);
    res.json({ enabled: true, loadedAt: row.loaded_at, roles: demo.ROLES });
  } catch (err) {
    next(err);
  }
});

// The body is checked first, so a bad role is a 400 whether or not the demo is on.
router.post('/login', validateBody(schemas.demoLogin), async (req, res, next) => {
  try {
    if (!demo.demoEnabled()) return res.status(404).json(NOT_AVAILABLE);
    const [[user]] = await pool.execute(
      'SELECT id, name, email, role FROM users WHERE email = ? AND role = ?',
      [demo.demoEmail(req.body.role), req.body.role]);
    if (!user) {
      return res.status(503).json({ error: 'The demo data is being reloaded. Try again in a minute.' });
    }
    res.json(signIn(user, { demo: true }));
  } catch (err) {
    next(err);
  }
});

let resetRunning = false;

router.post('/reset', async (req, res, next) => {
  if (!demo.demoEnabled() || !demo.resetToken()) return res.status(404).json(NOT_AVAILABLE);
  if (!demo.resetAuthorized(req.headers.authorization)) {
    return res.status(401).json({ error: 'A valid reset token is required.' });
  }
  if (resetRunning) return res.status(409).json({ error: 'A reset is already running.' });

  resetRunning = true;
  try {
    const loaded = await demo.resetDemoData(pool);
    console.log(`Demo data reset: ${JSON.stringify(loaded)}`);
    res.json({ status: 'ok', loaded });
  } catch (err) {
    next(err);
  } finally {
    resetRunning = false;
  }
});

module.exports = router;
