/**
 * Audit log (Stage 4.2): who did what, when, with the old and new values.
 *
 * permit() in permissions.js adds auditFor(key) to every protected route listed in
 * ACTIONS below, and refuses to start if a protected write route is missing from it,
 * so a new write route can't skip the log. The middleware reads the record before the
 * route runs, and after a successful change (status < 400) reads it again and writes
 * one entry before the response goes out. Extra entries for side effects (the driver
 * an approved request archives) are written by the route with writeEntry().
 *
 * Entries are append-only: the API has GET /api/audit and nothing that edits or
 * deletes an entry. Only the demo reset wipes the log, with every other table.
 */
const pool = require('./db');

// How each API path prefix maps to a table, and how to name one of its rows in a sentence.
const ENTITIES = {
  vehicles:    { entity: 'vehicle',     table: 'vehicles',         name: r => `${r.name} (${r.registration_number})` },
  drivers:     { entity: 'driver',      table: 'drivers',          name: r => r.name },
  trips:       { entity: 'trip',        table: 'trips',            name: r => `trip #${r.id} (${r.source} → ${r.destination})` },
  maintenance: { entity: 'maintenance', table: 'maintenance_logs', name: r => `maintenance job #${r.id} (${r.description})` },
  'fuel-logs': { entity: 'fuel_log',    table: 'fuel_logs',        name: r => `fuel log #${r.id} (${Number(r.liters)} L, ₹${r.cost})` },
  expenses:    { entity: 'expense',     table: 'expenses',         name: r => `expense #${r.id} (${r.type}, ₹${r.amount})` },
  users:       { entity: 'user',        table: 'users',            name: r => `${r.name} (${r.email})` },
  invites:     { entity: 'invite',      table: 'invites',          name: r => `${r.email} as ${r.role}` },
  requests:    { entity: 'request',     table: 'requests',         name: r => `request #${r.id} (${REQUEST_LABELS[r.type]} #${r.target_id})` },
  reports:     { entity: 'report' },
};

const REQUEST_LABELS = { archive_driver: 'archive driver', cancel_trip: 'cancel trip' };

// Every audited endpoint and the verb for its summary. null: DELETE routes say "deleted" or
// "archived" from the result. GET /api/reports/csv is the one read that is logged (4.2: exports).
const ACTIONS = {
  'POST /api/vehicles':               'added',
  'PUT /api/vehicles/:id':            'edited',
  'DELETE /api/vehicles/:id':         null,
  'POST /api/vehicles/:id/status':    'changed the status of',
  'POST /api/vehicles/:id/restore':   'restored',

  'POST /api/drivers':                'added',
  'PUT /api/drivers/:id':             'edited',
  'DELETE /api/drivers/:id':          null,
  'POST /api/drivers/:id/status':     'changed the status of',
  'POST /api/drivers/:id/restore':    'restored',

  'POST /api/trips':                  'created',
  'PUT /api/trips/:id':               'edited',
  'DELETE /api/trips/:id':            null,
  'POST /api/trips/:id/dispatch':     'dispatched',
  'POST /api/trips/:id/complete':     'completed',
  'POST /api/trips/:id/cancel':       'cancelled',

  'POST /api/maintenance':            'opened',
  'POST /api/maintenance/:id/close':  'closed',

  'POST /api/fuel-logs':              'added',
  'DELETE /api/fuel-logs/:id':        null,
  'POST /api/expenses':               'added',
  'DELETE /api/expenses/:id':         null,

  'POST /api/invites':                'invited',
  'POST /api/invites/:id/revoke':     'revoked the invite for',
  'PUT /api/users/:id':               'changed the role of',
  'POST /api/users/:id/deactivate':   'deactivated',
  'POST /api/users/:id/activate':     'reactivated',

  'POST /api/requests':               'made',
  'POST /api/requests/:id/approve':   'approved',
  'POST /api/requests/:id/reject':    'rejected',

  'GET /api/reports/csv':             'exported',
};

// Never copied into the log.
const HIDDEN = new Set(['password_hash', 'token_hash']);

function clean(row) {
  if (!row) return null;
  return Object.fromEntries(Object.entries(row).filter(([k]) => !HIDDEN.has(k)));
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Only the fields that changed: { old: {status: 'Available'}, new: {status: 'Retired'} }. */
function diff(before, after) {
  const old = {};
  const now = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!same(before[k], after[k])) { old[k] = before[k] ?? null; now[k] = after[k] ?? null; }
  }
  return { old, now };
}

async function loadRow(db, table, id) {
  const [[row]] = await db.query(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  return clean(row || null);
}

/**
 * Writes one entry. `db` is the pool or a connection inside the caller's transaction.
 * user: { id, name, role } of whoever acted; null for the system (the demo reset).
 */
async function writeEntry(db, user, { action, entity, entityId = null, summary, oldValue = null, newValue = null }) {
  await db.execute(
    `INSERT INTO audit_log (user_id, user_name, user_role, action, entity, entity_id, summary, old_value, new_value)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [user?.id ?? null, user?.name ?? 'System', user?.role ?? null, action, entity, entityId, summary.slice(0, 500),
     oldValue == null ? null : JSON.stringify(oldValue), newValue == null ? null : JSON.stringify(newValue)]);
}

// 'POST /api/vehicles' → 'create', 'PUT …/:id' → 'update', 'POST …/:id/status' → 'status'
function actionName(method, path, deletedOutright) {
  const last = path.split('/').pop();
  if (method === 'DELETE') return deletedOutright ? 'delete' : 'archive';
  if (method === 'PUT') return 'update';
  if (method === 'GET') return 'export';
  return last.startsWith(':') || !path.includes('/:id/') ? 'create' : last;
}

// "Available → Retired" style notes for the fields people ask about most.
function changeNote(before, after) {
  if (!before || !after) return '';
  const notes = ['status', 'role', 'active']
    .filter(k => k in before && !same(before[k], after[k]))
    .map(k => (k === 'active' ? '' : `${before[k]} → ${after[k]}`))
    .filter(Boolean);
  return notes.length ? ` (${notes.join(', ')})` : '';
}

async function record(req, key, body) {
  const [method, path] = key.split(' ');
  const spec = ENTITIES[path.split('/')[2]];
  const name = req.user.name;

  if (method === 'GET') { // the CSV export
    const view = req.query.view === 'trips' ? 'trip profit' : 'cost';
    return writeEntry(pool, req.user, {
      action: 'report.export', entity: 'report', summary: `${name} exported the ${view} report (CSV)`,
      newValue: Object.keys(req.query).length ? { query: req.query } : null,
    });
  }

  const id = req.params.id ?? body?.id;
  const before = req.auditBefore;
  const after = id != null ? await loadRow(pool, spec.table, id) : null;
  const row = after || before;
  const deletedOutright = method === 'DELETE' && !after;

  let verb = ACTIONS[key];
  if (verb === null) verb = deletedOutright ? 'deleted' : 'archived';

  let oldValue = null;
  let newValue = null;
  if (before && after) ({ old: oldValue, now: newValue } = diff(before, after));
  else if (after) newValue = after;
  else if (before) oldValue = before;

  await writeEntry(pool, req.user, {
    action: `${spec.entity}.${actionName(method, path, deletedOutright)}`,
    entity: spec.entity,
    entityId: id != null ? Number(id) : null,
    summary: `${name} ${verb} ${row ? spec.name(row) : `${spec.entity} #${id}`}${changeNote(before, after)}`,
    oldValue, newValue,
  });
}

/** Route middleware for an audited endpoint (added by permit()). */
function auditFor(key) {
  if (!(key in ACTIONS)) throw new Error(`audit.js has no entry for "${key}"`);
  const [, path] = key.split(' ');
  const spec = ENTITIES[path.split('/')[2]];

  const middleware = async (req, res, next) => {
    try {
      req.auditBefore = req.params.id && spec.table ? await loadRow(pool, spec.table, req.params.id) : null;
    } catch (err) {
      return next(err);
    }
    // res.json() ends in res.send(); log just before the body goes out, once, on success only.
    const send = res.send.bind(res);
    let logged = false;
    res.send = body => {
      if (logged || res.statusCode >= 400) return send(body);
      logged = true;
      let parsed = null;
      try { parsed = typeof body === 'string' ? JSON.parse(body) : body; } catch { /* CSV */ }
      record(req, key, parsed)
        .catch(err => console.error(`Audit entry for ${key} failed:`, err))
        .finally(() => send(body));
      return res;
    };
    next();
  };
  middleware.auditKey = key; // lets the tests check every write route is audited
  return middleware;
}

module.exports = { ACTIONS, ENTITIES, REQUEST_LABELS, auditFor, writeEntry, loadRow, clean, diff };
