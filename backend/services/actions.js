/**
 * Actions that can be done directly by a Fleet Manager or by approving a request (Stage 4.3).
 * Both paths call these, so an approved request follows exactly the same rules as the button.
 * `conn` is a connection inside a transaction; the caller commits or rolls back.
 * A business-rule refusal throws StatusError (409 with its message).
 */
const { nextStatus, StatusError } = require('../status-rules');
const { findVehicle, findDriver, driverHistory, draftTripsUsing, tripList } = require('./records');

const notFound = message => Object.assign(new StatusError(message), { status: 404 });

// Frees the vehicle and driver at the end of a trip. A v1 row whose vehicle/driver was
// no longer On Trip is left as it is rather than blocking the trip from finishing.
const freed = (kind, status, event) => (status === 'On Trip' ? nextStatus(kind, status, event) : status);

// Stage 2.6: a driver with trips is archived (old trips keep their name); one with none is deleted.
async function archiveDriver(conn, id) {
  const driver = await findDriver(conn, id, { forUpdate: true });
  if (!driver) throw notFound('Driver not found');
  if (driver.archived_at) throw new StatusError(`${driver.name} is already archived.`);
  if (driver.status === 'On Trip') throw new StatusError('This driver is On Trip. Complete or cancel their trip first.');
  const drafts = await draftTripsUsing(conn, 'driver_id', driver.id);
  if (drafts.length) throw new StatusError(`This driver is on draft trip ${tripList(drafts)}. Edit or delete the draft first.`);

  if (await driverHistory(conn, driver.id)) {
    await conn.execute('UPDATE drivers SET archived_at = NOW() WHERE id = ?', [driver.id]);
    return { driver, archived: true, message: `${driver.name} was archived, not deleted: their past trips still show their name.` };
  }
  await conn.execute('DELETE FROM drivers WHERE id = ?', [driver.id]);
  return { driver, archived: false, message: `${driver.name} was deleted.` };
}

// Cancel: Draft → Cancelled (nothing else changes), or Dispatched → Cancelled (vehicle + driver freed).
async function cancelTrip(conn, id) {
  const [[trip]] = await conn.execute('SELECT * FROM trips WHERE id = ? FOR UPDATE', [id]);
  if (!trip) throw notFound('Trip not found');
  if (!['Draft', 'Dispatched'].includes(trip.status)) {
    throw new StatusError(`Cannot cancel a trip with status: ${trip.status}`);
  }
  await conn.execute("UPDATE trips SET status = 'Cancelled' WHERE id = ?", [trip.id]);
  if (trip.status === 'Dispatched') {
    const vehicle = await findVehicle(conn, trip.vehicle_id, { forUpdate: true });
    const driver  = await findDriver(conn, trip.driver_id, { forUpdate: true });
    await conn.execute('UPDATE vehicles SET status = ? WHERE id = ?', [freed('vehicle', vehicle.status, 'cancel'), vehicle.id]);
    await conn.execute('UPDATE drivers  SET status = ? WHERE id = ?', [freed('driver', driver.status, 'cancel'), driver.id]);
  }
  return { trip };
}

module.exports = { archiveDriver, cancelTrip, freed };
