/**
 * Stage 2.4 — the allowed status changes for vehicles and drivers.
 *
 * Every status change in the code goes through nextStatus() or manualChange() here;
 * plain PUT no longer accepts a status. docs/STATUS-RULES.md (state diagrams) and
 * frontend/src/generated/rules.json are generated from this file: `npm run rules:doc`.
 * tests/status-rules.test.js tries every status × event, allowed and blocked.
 */

class StatusError extends Error {
  constructor(message) { super(message); this.status = 409; }
}

// Each row: from → to on an event. `when` (optional) picks between rows for the same
// from + event; `manual: true` = a person can choose it directly (Retire, Suspend …).
const VEHICLE = {
  kind: 'vehicle',
  statuses: ['Available', 'On Trip', 'In Shop', 'Retired'],
  rows: [
    { from: 'Available', to: 'On Trip',   on: 'dispatch' },
    { from: 'On Trip',   to: 'Available', on: 'complete' },
    { from: 'On Trip',   to: 'Available', on: 'cancel' },
    { from: 'Available', to: 'In Shop',   on: 'maintenance_open' },
    { from: 'In Shop',   to: 'In Shop',   on: 'maintenance_open' },
    { from: 'In Shop',   to: 'Available', on: 'maintenance_close', when: { label: 'no other open job', test: c => c.otherOpenJobs === 0 } },
    { from: 'In Shop',   to: 'In Shop',   on: 'maintenance_close', when: { label: 'other jobs still open', test: c => c.otherOpenJobs > 0 } },
    { from: 'Retired',   to: 'Retired',   on: 'maintenance_close' },
    // Jobs left open by v1 (which let status be edited freely) can still be closed.
    { from: 'On Trip',   to: 'On Trip',   on: 'maintenance_close', note: 'job left open by v1' },
    { from: 'Available', to: 'Available', on: 'maintenance_close', note: 'job left open by v1' },
    { from: 'Available', to: 'Retired',   on: 'retire', manual: true },
    { from: 'In Shop',   to: 'Retired',   on: 'retire', manual: true },
    { from: 'Retired',   to: 'Available', on: 'reinstate', manual: true, when: { label: 'no open job', test: c => c.openJobs === 0 } },
    { from: 'Retired',   to: 'In Shop',   on: 'reinstate', manual: true, when: { label: 'open jobs', test: c => c.openJobs > 0 } },
  ],
};

const DRIVER = {
  kind: 'driver',
  statuses: ['Available', 'On Trip', 'Off Duty', 'Suspended'],
  rows: [
    { from: 'Available', to: 'On Trip',   on: 'dispatch' },
    { from: 'On Trip',   to: 'Available', on: 'complete' },
    { from: 'On Trip',   to: 'Available', on: 'cancel' },
    { from: 'Available', to: 'Off Duty',  on: 'off_duty', manual: true },
    { from: 'Off Duty',  to: 'Available', on: 'on_duty', manual: true },
    { from: 'Available', to: 'Suspended', on: 'suspend', manual: true },
    { from: 'Off Duty',  to: 'Suspended', on: 'suspend', manual: true },
    { from: 'Suspended', to: 'Available', on: 'reinstate', manual: true },
  ],
};

// How each event reads in a sentence and on a button.
const EVENTS = {
  dispatch:          { verb: 'dispatched on a trip',     label: 'Trip dispatched' },
  complete:          { verb: 'completed',                label: 'Trip completed' },
  cancel:            { verb: 'cancelled',                label: 'Trip cancelled' },
  maintenance_open:  { verb: 'sent for maintenance',     label: 'Maintenance opened' },
  maintenance_close: { verb: 'released from maintenance', label: 'Maintenance closed' },
  retire:            { verb: 'retired',                  label: 'Retire' },
  reinstate:         { verb: 'reinstated',               label: 'Reinstate' },
  off_duty:          { verb: 'marked Off Duty',          label: 'Mark Off Duty' },
  on_duty:           { verb: 'marked Available',         label: 'Mark Available' },
  suspend:           { verb: 'suspended',                label: 'Suspend' },
};

// What to do first, by the status that blocks the change.
const HINTS = {
  vehicle: {
    'On Trip':   'Complete or cancel its trip first.',
    'In Shop':   'Close its open maintenance first.',
    'Retired':   'Reinstate it first.',
    'Available': '',
  },
  driver: {
    'On Trip':   'Complete or cancel their trip first.',
    'Off Duty':  'Mark them Available first.',
    'Suspended': 'Reinstate them first.',
    'Available': '',
  },
};

const MACHINES = { vehicle: VEHICLE, driver: DRIVER };

function blocked(machine, from, what) {
  const hint = HINTS[machine.kind][from];
  const [who, pronoun] = machine.kind === 'vehicle' ? ['This vehicle', 'it'] : ['This driver', 'they'];
  return new StatusError(`${who} is ${from}, so ${pronoun} can't be ${what}.${hint ? ' ' + hint : ''}`);
}

// Statuses only the system sets, and what sets them.
const SET_BY_SYSTEM = {
  'On Trip': 'dispatching a trip',
  'In Shop': 'opening a maintenance job',
};

/** The status after `event`, or a StatusError (409) saying why it isn't allowed. */
function nextStatus(kind, from, event, ctx = {}) {
  const machine = MACHINES[kind];
  const row = machine.rows.find(r => r.from === from && r.on === event && (!r.when || r.when.test(ctx)));
  if (!row) throw blocked(machine, from, EVENTS[event].verb);
  return row.to;
}

/** A person choosing a status directly (Retire, Suspend …). Returns { event, to }. */
function manualChange(kind, from, wanted, ctx = {}) {
  const machine = MACHINES[kind];
  if (!machine.statuses.includes(wanted)) {
    throw Object.assign(new StatusError(`Status: choose one of ${machine.statuses.join(', ')}.`), { status: 400 });
  }
  if (from === wanted) throw new StatusError(`This ${kind} is already ${from}.`);
  const options = machine.rows.filter(r => r.manual && r.from === from && (!r.when || r.when.test(ctx)));
  // Reinstate may land in In Shop when jobs are open: asking for Available still means "reinstate".
  const row = options.find(r => r.to === wanted) || options.find(r => r.on === 'reinstate' && wanted === 'Available');
  if (!row) {
    if (SET_BY_SYSTEM[wanted]) {
      throw new StatusError(`${wanted} can't be chosen by hand: it is set by ${SET_BY_SYSTEM[wanted]}.`);
    }
    throw blocked(machine, from, `set to ${wanted}`);
  }
  return { event: row.on, to: row.to };
}

// A plain create / edit may carry a status (forms send the whole row) but must not change it.
const BUTTONS = { vehicle: 'Retire or Reinstate', driver: 'Mark Off Duty, Mark Available, Suspend or Reinstate' };
function assertStatusUnchanged(kind, current, sent) {
  if (sent === undefined || sent === current) return;
  if (current === undefined) {
    throw Object.assign(new StatusError(`Status: a new ${kind} always starts Available.`), { status: 400 });
  }
  throw new StatusError(`Status can't be changed by editing. Use ${BUTTONS[kind]}; trips${kind === 'vehicle' ? ' and maintenance' : ''} set the rest.`);
}

module.exports = { VEHICLE, DRIVER, EVENTS, HINTS, MACHINES, SET_BY_SYSTEM, StatusError, nextStatus, manualChange, assertStatusUnchanged };
