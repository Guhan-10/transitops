/**
 * Field rules for every write route (Stage 1.4), used with validateBody() from
 * middleware/validate.js. Labels match the form labels so a 400 tells the user
 * exactly which field to fix. Upper limits are generous sanity caps for small
 * Indian fleets; they catch typos (an extra zero) rather than set business rules.
 */
const VEHICLE_STATUSES = ['Available', 'On Trip', 'In Shop', 'Retired'];
const DRIVER_STATUSES  = ['Available', 'On Trip', 'Off Duty', 'Suspended'];

const text   = (label, max, required = false) => ({ type: 'text', label, max, required });
const number = (label, max, { required = false, positive = false } = {}) => ({ type: 'number', label, max, required, positive });
const id     = (label, required = true) => ({ type: 'id', label, required });
const date   = (label, required = true) => ({ type: 'date', label, required });

const login = {
  email:    { type: 'email', label: 'Email', required: true },
  password: { type: 'secret', label: 'Password', max: 200, required: true },
};

// One-click demo login (step 6.7): just the role to try.
const demoLogin = {
  role: { type: 'enum', label: 'Role', values: ['FleetManager', 'Driver', 'SafetyOfficer', 'FinancialAnalyst'], required: true },
};

const vehicle = {
  registration_number: { type: 'registration', label: 'Registration Number', required: true },
  name:                text('Vehicle Name', 120, true),
  type:                text('Type', 80, true),
  region:              text('Region', 100),
  max_load_capacity:   number('Max Load Capacity (kg)', 100000),     // heaviest Indian trucks carry ~50 t
  odometer:            number('Current Odometer', 2000000),
  acquisition_cost:    number('Acquisition Cost (₹)', 100000000),    // ₹10 crore
  // Stage 2.4: status changes only through trips, maintenance or POST /api/vehicles/:id/status;
  // here it is accepted only when it doesn't change anything (the edit form sends the whole row back).
  status:              { type: 'enum', label: 'Status', values: VEHICLE_STATUSES },
};

const vehicleStatus = {
  status: { type: 'enum', label: 'Status', values: VEHICLE_STATUSES, required: true },
};

const driver = {
  name:             text('Full Name', 120, true),
  license_number:   { type: 'licence', label: 'License Number', required: true },
  license_category: text('License Category', 20, true),
  license_expiry:   date('License Expiry'),
  contact_number:   { type: 'mobile', label: 'Contact Number' },
  safety_score:     number('Safety Score', 100),
  // Stage 2.4: only through POST /api/drivers/:id/status; accepted here only when it changes nothing.
  status:           { type: 'enum', label: 'Status', values: DRIVER_STATUSES },
};

const driverStatus = {
  status: { type: 'enum', label: 'Status', values: DRIVER_STATUSES, required: true },
};

const trip = {
  source:           text('Source', 200, true),
  destination:      text('Destination', 200, true),
  vehicle_id:       id('Vehicle'),
  driver_id:        id('Driver'),
  cargo_weight:     number('Cargo Weight (kg)', 100000),
  planned_distance: number('Planned Distance (km)', 10000),
  revenue:          number('Expected Revenue (₹)', 100000000),
};

const tripComplete = {
  final_odometer: number('Final Odometer Reading', 2000000, { required: true }),
  fuel_consumed:  number('Fuel Consumed (liters)', 5000, { required: true }),
  fuel_cost:      number('Fuel Cost (₹)', 1000000),
};

const maintenance = {
  vehicle_id:  id('Vehicle'),
  description: text('Description', 1000, true),
  cost:        number('Estimated Cost (₹)', 10000000),
};

const fuelLog = {
  vehicle_id: id('Vehicle'),
  trip_id:    id('Trip', false),
  liters:     number('Liters', 2000, { required: true, positive: true }),
  cost:       number('Cost (₹)', 1000000, { required: true }),
  log_date:   date('Date'),
};

// Stage 2.7: trip costs a driver runs into, plus vehicle-level ones. Old free-text types stay readable.
const EXPENSE_TYPES = [
  'Toll', 'Driver food', 'Lodging / freshen-up', 'On-road repair', 'Parking',
  'Loading / unloading', 'Permit', 'Insurance', 'Fine', 'Other',
];

const expense = {
  vehicle_id:   id('Vehicle'),
  trip_id:      id('Trip', false),
  type:         { type: 'enum', label: 'Expense Type', values: EXPENSE_TYPES, required: true },
  amount:       number('Amount (₹)', 100000000, { required: true, positive: true }),
  expense_date: date('Date'),
};

// ── Stage 4 ──────────────────────────────────────────────────────────────────
const ROLES = ['FleetManager', 'Driver', 'SafetyOfficer', 'FinancialAnalyst'];
const roleField = { type: 'enum', label: 'Role', values: ROLES, required: true };

// 4.1 invites and roles
const invite = {
  name:  text('Name', 120, true),
  email: { type: 'email', label: 'Email', required: true },
  role:  roleField,
};
const inviteToken = {
  token: text('Invite link', 200, true),
};
const acceptInvite = {
  token:    text('Invite link', 200, true),
  name:     text('Name', 120, true),
  password: { type: 'secret', label: 'Password', min: 8, max: 200, required: true },
};
const userRole = { role: roleField };

// 4.3 requests and approvals
const REQUEST_TYPES = ['archive_driver', 'cancel_trip'];
const request = {
  type:      { type: 'enum', label: 'Request', values: REQUEST_TYPES, required: true },
  target_id: id('Record'),
  reason:    text('Reason', 500, true),
};
const decision = {
  note: text('Note', 500),
};

module.exports = {
  invite, inviteToken, acceptInvite, userRole, request, decision, REQUEST_TYPES, ROLES,
  login, demoLogin, vehicle, vehicleStatus, driver, driverStatus, trip, tripComplete, maintenance, fuelLog, expense,
  VEHICLE_STATUSES, DRIVER_STATUSES, EXPENSE_TYPES,
};
