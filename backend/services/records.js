/**
 * Shared look-ups for the status (2.4), draft (2.5) and archive (2.6) rules.
 * `db` is the pool or a connection inside a transaction.
 */
const { StatusError } = require('../status-rules');

const vehicleLabel = v => `${v.name} (${v.registration_number})`;
const lock = forUpdate => (forUpdate ? ' FOR UPDATE' : '');

async function findVehicle(db, id, { forUpdate = false } = {}) {
  const [[row]] = await db.execute(`SELECT * FROM vehicles WHERE id = ?${lock(forUpdate)}`, [id]);
  return row || null;
}

async function findDriver(db, id, { forUpdate = false } = {}) {
  const [[row]] = await db.execute(`SELECT * FROM drivers WHERE id = ?${lock(forUpdate)}`, [id]);
  return row || null;
}

// An archived record can be read, never used for new work.
function assertNotArchived(kind, row) {
  if (!row || !row.archived_at) return;
  const name = kind === 'vehicle' ? vehicleLabel(row) : row.name;
  const page = kind === 'vehicle' ? 'Vehicles' : 'Drivers';
  const pronoun = kind === 'vehicle' ? 'it' : 'them';
  throw new StatusError(`${name} is archived. Restore ${pronoun} on the ${page} page first.`);
}

async function openJobCount(db, vehicleId, { except = null } = {}) {
  const [[r]] = await db.execute(
    "SELECT COUNT(*) AS n FROM maintenance_logs WHERE vehicle_id = ? AND status = 'Open' AND id <> ?",
    [vehicleId, except ?? 0]);
  return Number(r.n);
}

// Rows anywhere that point at this vehicle / driver. Any history → archive, not delete.
async function vehicleHistory(db, id) {
  const [[r]] = await db.execute(`
    SELECT (SELECT COUNT(*) FROM trips            WHERE vehicle_id = ?)
         + (SELECT COUNT(*) FROM maintenance_logs WHERE vehicle_id = ?)
         + (SELECT COUNT(*) FROM fuel_logs        WHERE vehicle_id = ?)
         + (SELECT COUNT(*) FROM expenses         WHERE vehicle_id = ?) AS n`, [id, id, id, id]);
  return Number(r.n);
}

async function driverHistory(db, id) {
  const [[r]] = await db.execute('SELECT COUNT(*) AS n FROM trips WHERE driver_id = ?', [id]);
  return Number(r.n);
}

async function draftTripsUsing(db, column, id) {
  const [rows] = await db.execute(`SELECT id FROM trips WHERE ${column} = ? AND status = 'Draft' ORDER BY id`, [id]);
  return rows.map(r => r.id);
}

const tripList = ids => ids.map(id => `#${id}`).join(', ');

const badRequest = message => Object.assign(new StatusError(message), { status: 400 });

// A new fuel log or expense: the vehicle must exist and be in use; a linked trip must be
// for that vehicle and have left Draft (costs belong to a trip that actually ran).
async function assertCostTarget(db, vehicleId, tripId) {
  const vehicle = await findVehicle(db, vehicleId);
  if (!vehicle) throw badRequest("Vehicle: the selected record doesn't exist. Refresh the page and choose again.");
  assertNotArchived('vehicle', vehicle);
  if (tripId == null) return;
  const [[trip]] = await db.execute('SELECT id, vehicle_id, status FROM trips WHERE id = ?', [tripId]);
  if (!trip) throw badRequest("Trip: the selected record doesn't exist. Refresh the page and choose again.");
  if (trip.vehicle_id !== Number(vehicleId)) {
    throw badRequest(`Trip: trip #${trip.id} used a different vehicle. Choose that vehicle, or another trip.`);
  }
  if (trip.status === 'Draft') {
    throw badRequest(`Trip: trip #${trip.id} is still a draft. Costs can be added once it is dispatched.`);
  }
}

module.exports = {
  vehicleLabel, findVehicle, findDriver, assertNotArchived, openJobCount,
  vehicleHistory, driverHistory, draftTripsUsing, tripList, assertCostTarget,
};
