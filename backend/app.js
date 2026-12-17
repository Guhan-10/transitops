const { StatusError } = require('./status-rules');
const express = require('express');
const cors = require('cors');
const pool = require('./db');

const app = express();

// CORS_ORIGIN is a comma-separated allow-list (e.g. https://you.github.io).
// Unset means allow all, which is fine for local dev only.
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : {}));
app.use(express.json());

// ── Health check (used by the host and by CI smoke tests) ───────────────────
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'up' });
  } catch {
    res.status(503).json({ status: 'error', db: 'down' });
  }
});

// ── Routes ──────────────────────────────────────────────────────────────────
for (const [path, router] of require('./routes')) {
  app.use(path, router);
}

// ── Global error handler ─────────────────────────────────────────────────────
// A well-formed id that points at nothing (e.g. vehicle_id 9999) fails the
// foreign key in MySQL; answer 400 naming the field instead of a 500.
const FOREIGN_KEYS = {
  fk_trips_vehicle:   'Vehicle',
  fk_trips_driver:    'Driver',
  fk_maint_vehicle:   'Vehicle',
  fk_fuel_vehicle:    'Vehicle',
  fk_fuel_trip:       'Trip',
  fk_expense_vehicle: 'Vehicle',
  fk_expense_trip:    'Trip',
};

app.use((err, req, res, next) => {
  if (err.code !== 'ER_NO_REFERENCED_ROW_2') return next(err);
  const constraint = Object.keys(FOREIGN_KEYS).find(name => err.message.includes(`\`${name}\``));
  const label = FOREIGN_KEYS[constraint] || 'A selected record';
  res.status(400).json({ error: `${label}: the selected record doesn't exist. Refresh the page and choose again.` });
});

// Stage 2.4: a blocked status change or other business-rule refusal → its own message.
app.use((err, req, res, next) => {
  if (!(err instanceof StatusError)) return next(err);
  res.status(err.status).json({ error: err.message });
});

app.use((err, req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

module.exports = app;
