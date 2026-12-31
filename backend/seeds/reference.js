/**
 * Stage 2.1 reference dataset: a small made-up fleet whose report totals are worked
 * out by hand (docs/reference-dataset/). Load it with `npm run seed:reference`.
 *
 * Tricky cases built in on purpose:
 *   - V1 has two identical fuel fills, two identical tolls and two identical
 *     maintenance jobs (v1's SUM(DISTINCT …) counted each pair once)
 *   - V1 and V3 each have several fuel logs, trips and expenses (v1's single big
 *     join multiplied revenue and distance by the number of fuel/expense rows)
 *   - V4 has no trips at all, an open maintenance job and an insurance bill (negative ROI)
 *   - V5 has no acquisition cost recorded (ROI can't be worked out; v1 divided by ₹1)
 *     and a trip still on the road
 *   - T14, T17 cancelled and T18, T19 drafts carry revenue that must not count
 *   - T01, T02 were completed under v1, with no start odometer → no actual distance
 *   - Trip costs (tolls, food, lodging, a puncture) are linked to their trips; a permit
 *     and an insurance bill stay vehicle-level (Stage 2.7 trip profit)
 *
 * Money is in ₹, distances in km, fuel in litres.
 */

const vehicles = [
  { key: 'V1', registration_number: 'KA01AB1001', name: 'Tata Ace Gold',          type: 'Mini Truck', region: 'Bengaluru', max_load_capacity: 750,  odometer: 12378, acquisition_cost: 600000,  status: 'Available' },
  { key: 'V2', registration_number: 'TN09CD2002', name: 'Ashok Leyland Dost',     type: 'Pickup',     region: 'Chennai',   max_load_capacity: 1250, odometer: 45436, acquisition_cost: 800000,  status: 'Available' },
  { key: 'V3', registration_number: 'KA05EF3003', name: 'Eicher Pro 2049',        type: 'Truck',      region: 'Bengaluru', max_load_capacity: 3500, odometer: 89529, acquisition_cost: 1500000, status: 'Available' },
  { key: 'V4', registration_number: 'MH12GH4004', name: 'Mahindra Bolero Pik-Up', type: 'Pickup',     region: 'Pune',      max_load_capacity: 1700, odometer: 30500, acquisition_cost: 900000,  status: 'In Shop'   },
  { key: 'V5', registration_number: 'MH14JK5005', name: 'Tata 407',               type: 'Truck',      region: 'Pune',      max_load_capacity: 2500, odometer: 61318, acquisition_cost: 0,       status: 'On Trip'   },
];

const drivers = [
  { key: 'D1', name: 'Ravi Kumar',  license_number: 'KA0120180004521', license_category: 'HMV', license_expiry: '2029-03-31', contact_number: '9845012345', safety_score: 96, status: 'Available' },
  { key: 'D2', name: 'Suresh Babu', license_number: 'TN0920170012345', license_category: 'HMV', license_expiry: '2028-08-15', contact_number: '9840054321', safety_score: 91, status: 'Available' },
  { key: 'D3', name: 'Anil Sharma', license_number: 'MH1220190007788', license_category: 'HMV', license_expiry: '2030-01-10', contact_number: '9822098765', safety_score: 88, status: 'On Trip'   },
];

// Completed trips also get a trip-linked fuel log (liters = fuel, cost = fuel_cost,
// dated the completion day), exactly as POST /api/trips/:id/complete creates one.
// `date` is when the trip was created; dispatched/completed on the same day unless noted.
const trips = [
  { key: 'T01', vehicle: 'V1', driver: 'D1', source: 'Bengaluru',   destination: 'Kolar',       cargo: 600,  planned: 68,  revenue: 3800,     status: 'Completed', v1: true, final: 12000, fuel: 6,    fuel_cost: 570,     date: '2026-10-28' },
  { key: 'T02', vehicle: 'V3', driver: 'D2', source: 'Bengaluru',   destination: 'Mangaluru',   cargo: 3000, planned: 350, revenue: 28000,    status: 'Completed', v1: true, final: 88000, fuel: 60,   fuel_cost: 5700,    date: '2026-10-30' },
  { key: 'T03', vehicle: 'V1', driver: 'D1', source: 'Bengaluru',   destination: 'Mysuru',      cargo: 600,  planned: 150, revenue: 9000,     status: 'Completed', start: 12000, final: 12158, fuel: 14,   fuel_cost: 1330,    date: '2026-11-02' },
  { key: 'T04', vehicle: 'V2', driver: 'D2', source: 'Chennai',     destination: 'Vellore',     cargo: 1000, planned: 140, revenue: 8000,     status: 'Completed', start: 45000, final: 45138, fuel: 12,   fuel_cost: 1140,    date: '2026-11-03' },
  { key: 'T05', vehicle: 'V3', driver: 'D1', source: 'Bengaluru',   destination: 'Hubballi',    cargo: 3000, planned: 410, revenue: 32000,    status: 'Completed', start: 88000, final: 88422, fuel: 70,   fuel_cost: 6650,    date: '2026-11-04', completed: '2026-11-05' },
  { key: 'T06', vehicle: 'V1', driver: 'D3', source: 'Mysuru',      destination: 'Bengaluru',   cargo: 500,  planned: 150, revenue: 8500,     status: 'Completed', start: 12158, final: 12305, fuel: 13,   fuel_cost: 1235,    date: '2026-11-06' },
  { key: 'T07', vehicle: 'V2', driver: 'D2', source: 'Vellore',     destination: 'Chennai',     cargo: 900,  planned: 140, revenue: 7600,     status: 'Completed', start: 45138, final: 45281, fuel: 12.5, fuel_cost: 1187.50, date: '2026-11-07' },
  { key: 'T08', vehicle: 'V3', driver: 'D1', source: 'Hubballi',    destination: 'Bengaluru',   cargo: 2800, planned: 410, revenue: 30500,    status: 'Completed', start: 88422, final: 88829, fuel: 68,   fuel_cost: 6460,    date: '2026-11-08', completed: '2026-11-09' },
  { key: 'T09', vehicle: 'V5', driver: 'D3', source: 'Pune',        destination: 'Mumbai',      cargo: 2200, planned: 150, revenue: 11000,    status: 'Completed', start: 61000, final: 61162, fuel: 18,   fuel_cost: 1710,    date: '2026-11-10' },
  { key: 'T10', vehicle: 'V1', driver: 'D1', source: 'Bengaluru',   destination: 'Tumakuru',    cargo: 650,  planned: 70,  revenue: 4200,     status: 'Completed', start: 12305, final: 12378, fuel: 7,    fuel_cost: 665.50,  date: '2026-11-11' },
  { key: 'T11', vehicle: 'V2', driver: 'D2', source: 'Chennai',     destination: 'Kanchipuram', cargo: 1100, planned: 75,  revenue: 4000,     status: 'Completed', start: 45281, final: 45360, fuel: 6.5,  fuel_cost: 617.50,  date: '2026-11-12' },
  { key: 'T12', vehicle: 'V3', driver: 'D2', source: 'Bengaluru',   destination: 'Chennai',     cargo: 3200, planned: 345, revenue: 27000,    status: 'Completed', start: 88829, final: 89180, fuel: 58.5, fuel_cost: 5557.50, date: '2026-11-13' },
  { key: 'T13', vehicle: 'V5', driver: 'D3', source: 'Mumbai',      destination: 'Pune',        cargo: 2000, planned: 150, revenue: 10500,    status: 'Completed', start: 61162, final: 61318, fuel: 17,   fuel_cost: 1615,    date: '2026-11-14' },
  { key: 'T14', vehicle: 'V1', driver: 'D1', source: 'Bengaluru',   destination: 'Hosur',       cargo: 400,  planned: 40,  revenue: 2500,     status: 'Cancelled', start: 12378,                                       date: '2026-11-15' },
  { key: 'T15', vehicle: 'V2', driver: 'D2', source: 'Kanchipuram', destination: 'Chennai',     cargo: 800,  planned: 75,  revenue: 3900,     status: 'Completed', start: 45360, final: 45436, fuel: 6,    fuel_cost: 570,     date: '2026-11-16' },
  { key: 'T16', vehicle: 'V3', driver: 'D1', source: 'Chennai',     destination: 'Bengaluru',   cargo: 2500, planned: 345, revenue: 26250.75, status: 'Completed', start: 89180, final: 89529, fuel: 57,   fuel_cost: 5415,    date: '2026-11-17' },
  { key: 'T17', vehicle: 'V2', driver: 'D2', source: 'Chennai',     destination: 'Puducherry',  cargo: 1200, planned: 150, revenue: 9500,     status: 'Cancelled', start: 45436,                                       date: '2026-11-18' },
  { key: 'T18', vehicle: 'V2', driver: 'D1', source: 'Chennai',     destination: 'Tirupati',    cargo: 1000, planned: 135, revenue: 8800,     status: 'Draft',                                                         date: '2026-11-24' },
  { key: 'T19', vehicle: 'V3', driver: 'D2', source: 'Bengaluru',   destination: 'Belagavi',    cargo: 3000, planned: 500, revenue: 38000,    status: 'Draft',                                                         date: '2026-11-25' },
  { key: 'T20', vehicle: 'V5', driver: 'D3', source: 'Pune',        destination: 'Nashik',      cargo: 2200, planned: 210, revenue: 14000,    status: 'Dispatched', start: 61318,                                      date: '2026-11-26' },
];

// Fuel bought outside a trip (not linked to one).
const fuelLogs = [
  { vehicle: 'V1', liters: 30, cost: 2850, log_date: '2026-11-20' },
  { vehicle: 'V1', liters: 30, cost: 2850, log_date: '2026-11-20' }, // identical twin fill — must count twice
  { vehicle: 'V2', liters: 40, cost: 3800, log_date: '2026-11-22' },
  { vehicle: 'V4', liters: 25, cost: 2375, log_date: '2026-11-09' },
];

const maintenance = [
  { vehicle: 'V1', description: 'Oil change',                 cost: 1500,  status: 'Closed', date: '2026-11-01' },
  { vehicle: 'V1', description: 'Tyre rotation',              cost: 1500,  status: 'Closed', date: '2026-11-19' },
  { vehicle: 'V2', description: 'Brake pads replaced',        cost: 4200,  status: 'Closed', date: '2026-11-20' },
  { vehicle: 'V3', description: 'Clutch overhaul',            cost: 18500, status: 'Closed', date: '2026-11-21' },
  { vehicle: 'V4', description: 'Battery replacement',        cost: 5200,  status: 'Closed', date: '2026-11-05' },
  { vehicle: 'V4', description: 'Engine check — warning light', cost: 3500, status: 'Open', date: '2026-11-23' },
];

// `trip` links a cost to the trip it was spent on (Stage 2.7); the rest are vehicle-level.
const expenses = [
  { vehicle: 'V1', trip: 'T03', type: 'Toll',                 amount: 450,     expense_date: '2026-11-02' },
  { vehicle: 'V1', trip: 'T06', type: 'Toll',                 amount: 450,     expense_date: '2026-11-06' }, // same amount again
  { vehicle: 'V1', trip: 'T10', type: 'Parking',              amount: 120,     expense_date: '2026-11-11' },
  { vehicle: 'V2',              type: 'Permit',               amount: 2500,    expense_date: '2026-11-01' },
  { vehicle: 'V2', trip: 'T04', type: 'Toll',                 amount: 680,     expense_date: '2026-11-03' },
  { vehicle: 'V3', trip: 'T05', type: 'Toll',                 amount: 3200,    expense_date: '2026-11-04' },
  { vehicle: 'V3', trip: 'T05', type: 'Lodging / freshen-up', amount: 800,     expense_date: '2026-11-04' }, // overnight stop
  { vehicle: 'V3', trip: 'T08', type: 'Driver food',          amount: 400,     expense_date: '2026-11-08' },
  { vehicle: 'V3', trip: 'T08', type: 'On-road repair',       amount: 350,     expense_date: '2026-11-09' }, // puncture
  { vehicle: 'V3', trip: 'T12', type: 'Toll',                 amount: 2950.25, expense_date: '2026-11-13' },
  { vehicle: 'V3', trip: 'T16', type: 'Driver food',          amount: 1500,    expense_date: '2026-11-17' },
  { vehicle: 'V4',              type: 'Insurance',            amount: 18000,   expense_date: '2026-11-01' },
  { vehicle: 'V5', trip: 'T09', type: 'Toll',                 amount: 940,     expense_date: '2026-11-10' },
];

// One login per role so every screen can be checked. Made-up accounts for a local
// demo/test database only; the seed script refuses to load into a database with data.
const users = [
  { name: 'Reference Fleet Manager',     email: 'manager@reference.test', role: 'FleetManager' },
  { name: 'Reference Driver',            email: 'driver@reference.test',  role: 'Driver' },
  { name: 'Reference Safety Officer',    email: 'safety@reference.test',  role: 'SafetyOfficer' },
  { name: 'Reference Financial Analyst', email: 'finance@reference.test', role: 'FinancialAnalyst' },
];
const DEFAULT_PASSWORD = 'reference-demo';

// Stage 4.3: two requests waiting for the Fleet Manager. Suresh (D2) is on draft trip T19, so
// archiving him is refused until T19 is cancelled: approve the trip request first.
const requests = [
  { type: 'cancel_trip',    target: 'T19', by: 'Driver',        reason: 'Customer postponed the Belagavi load to next month.' },
  { type: 'archive_driver', target: 'D2',  by: 'SafetyOfficer', reason: 'Suresh has left the company; his last day was 30 November.' },
];

module.exports = { vehicles, drivers, trips, fuelLogs, maintenance, expenses, users, requests, DEFAULT_PASSWORD };
