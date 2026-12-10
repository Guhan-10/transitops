/**
 * Fleet financial report — the one place report numbers are worked out.
 * GET /api/reports/summary and GET /api/reports/csv both call vehicleSummary(),
 * so the screen and the CSV can't disagree.
 *
 * Each table is summed in its own subquery and joined to vehicles one row per
 * vehicle, so a vehicle with 3 fuel logs and 4 trips no longer multiplies rows
 * (v1 joined everything at once, then hid some of the damage with SUM(DISTINCT),
 * which also dropped genuinely equal amounts).
 *
 * Money is added up in whole paise to avoid floating-point drift, then returned in ₹.
 */

const SUMMARY_SQL = `
  SELECT
    v.id, v.name, v.registration_number, v.type, v.status, v.odometer, v.acquisition_cost,
    COALESCE(f.cost, 0)             AS fuel_cost,
    COALESCE(f.liters, 0)           AS fuel_liters,
    COALESCE(m.cost, 0)             AS maintenance_cost,
    COALESCE(e.amount, 0)           AS other_expenses,
    COALESCE(t.completed, 0)        AS completed_trips,
    COALESCE(t.revenue, 0)          AS revenue,
    COALESCE(t.distance, 0)         AS distance_driven,
    COALESCE(t.eff_distance, 0)     AS eff_distance,
    COALESCE(t.eff_liters, 0)       AS eff_liters,
    COALESCE(t.no_distance, 0)      AS trips_without_distance
  FROM vehicles v
  LEFT JOIN (
    SELECT vehicle_id, SUM(cost) AS cost, SUM(liters) AS liters
    FROM fuel_logs GROUP BY vehicle_id
  ) f ON f.vehicle_id = v.id
  LEFT JOIN (
    SELECT vehicle_id, SUM(cost) AS cost
    FROM maintenance_logs GROUP BY vehicle_id
  ) m ON m.vehicle_id = v.id
  LEFT JOIN (
    SELECT vehicle_id, SUM(amount) AS amount
    FROM expenses GROUP BY vehicle_id
  ) e ON e.vehicle_id = v.id
  LEFT JOIN (
    SELECT vehicle_id,
           COUNT(*)                                                         AS completed,
           SUM(revenue)                                                     AS revenue,
           SUM(actual_distance)                                             AS distance,
           SUM(CASE WHEN actual_distance IS NOT NULL AND fuel_consumed > 0
                    THEN actual_distance END)                               AS eff_distance,
           SUM(CASE WHEN actual_distance IS NOT NULL AND fuel_consumed > 0
                    THEN fuel_consumed END)                                 AS eff_liters,
           SUM(actual_distance IS NULL)                                     AS no_distance
    FROM trips
    WHERE status = 'Completed'
    GROUP BY vehicle_id
  ) t ON t.vehicle_id = v.id
  ORDER BY v.id
`;

const paise  = x => Math.round(Number(x) * 100);
const rupees = p => p / 100;
const round2 = x => Math.round(x * 100) / 100;
// km per litre over trips with a real distance and fuel reading; null when there are none
const efficiency = (km, litres) => (litres > 0 ? round2(km / litres) : null);

async function vehicleSummary(db) {
  const [rows] = await db.query(SUMMARY_SQL);

  const sum = { revenue: 0, fuel: 0, maint: 0, other: 0, liters: 0, km: 0, effKm: 0, effL: 0, trips: 0, noDist: 0 };

  const vehicles = rows.map(r => {
    const revenue = paise(r.revenue);
    const fuel    = paise(r.fuel_cost);
    const maint   = paise(r.maintenance_cost);
    const other   = paise(r.other_expenses);
    const acq     = paise(r.acquisition_cost);
    const total   = fuel + maint + other;
    const profit  = revenue - total;

    const liters  = Number(r.fuel_liters);
    const km      = Number(r.distance_driven);
    const effKm   = Number(r.eff_distance);
    const effL    = Number(r.eff_liters);

    Object.assign(sum, {
      revenue: sum.revenue + revenue, fuel: sum.fuel + fuel, maint: sum.maint + maint, other: sum.other + other,
      liters: sum.liters + liters, km: sum.km + km, effKm: sum.effKm + effKm, effL: sum.effL + effL,
      trips: sum.trips + Number(r.completed_trips), noDist: sum.noDist + Number(r.trips_without_distance),
    });

    return {
      id:                     r.id,
      name:                   r.name,
      registration_number:    r.registration_number,
      type:                   r.type,
      status:                 r.status,
      odometer:               Number(r.odometer),
      acquisition_cost:       rupees(acq),
      completed_trips:        Number(r.completed_trips),
      revenue:                rupees(revenue),
      fuel_cost:              rupees(fuel),
      maintenance_cost:       rupees(maint),
      other_expenses:         rupees(other),
      total_cost:             rupees(total),
      profit:                 rupees(profit),
      // No acquisition cost recorded → ROI can't be worked out (v1 quietly divided by ₹1).
      roi_pct:                acq > 0 ? Math.round((profit / acq) * 10000) / 100 : null,
      fuel_liters:            round2(liters),
      distance_driven:        round2(km),
      fuel_efficiency:        efficiency(effKm, effL),
      trips_without_distance: Number(r.trips_without_distance),
    };
  });

  const total = sum.fuel + sum.maint + sum.other;
  const totals = {
    vehicles:               vehicles.length,
    completed_trips:        sum.trips,
    revenue:                rupees(sum.revenue),
    fuel_cost:              rupees(sum.fuel),
    maintenance_cost:       rupees(sum.maint),
    other_expenses:         rupees(sum.other),
    total_cost:             rupees(total),
    profit:                 rupees(sum.revenue - total),
    fuel_liters:            round2(sum.liters),
    distance_driven:        round2(sum.km),
    fuel_efficiency:        efficiency(sum.effKm, sum.effL),
    trips_without_distance: sum.noDist,
  };

  return { vehicles, totals };
}

// ── CSV ──────────────────────────────────────────────────────────────────────

const money = x => x.toFixed(2);
const blank = x => (x == null ? '' : x);

// RFC 4180 quoting. Free text (names, types) that a spreadsheet would run as a formula
// gets a leading '; number columns (including negative money like -29075.00) do not.
function csvField(value, { text = typeof value === 'string' } = {}) {
  let s = value == null ? '' : String(value);
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const TEXT_COLUMNS = new Set(['Name', 'Registration', 'Type', 'Status']);

const CSV_COLUMNS = [
  ['Vehicle ID',                     v => v.id],
  ['Name',                           v => v.name],
  ['Registration',                   v => v.registration_number],
  ['Type',                           v => v.type],
  ['Status',                         v => v.status],
  ['Odometer (km)',                  v => v.odometer],
  ['Acquisition Cost (₹)',           v => money(v.acquisition_cost)],
  ['Completed Trips',                v => v.completed_trips],
  ['Revenue (₹)',                    v => money(v.revenue)],
  ['Fuel Cost (₹)',                  v => money(v.fuel_cost)],
  ['Maintenance Cost (₹)',           v => money(v.maintenance_cost)],
  ['Other Expenses (₹)',             v => money(v.other_expenses)],
  ['Total Cost (₹)',                 v => money(v.total_cost)],
  ['Profit (₹)',                     v => money(v.profit)],
  ['ROI (%)',                        v => (v.roi_pct == null ? '' : v.roi_pct.toFixed(2))],
  ['Fuel (L)',                       v => v.fuel_liters],
  ['Distance Driven (km)',           v => v.distance_driven],
  ['Fuel Efficiency (km/L)',         v => (v.fuel_efficiency == null ? '' : v.fuel_efficiency.toFixed(2))],
  ['Trips Without Actual Distance',  v => v.trips_without_distance],
];

function summaryCsv({ vehicles, totals }) {
  const cell  = (h, value) => csvField(value, { text: TEXT_COLUMNS.has(h) });
  const lines = [CSV_COLUMNS.map(([h]) => csvField(h)).join(',')];
  for (const v of vehicles) lines.push(CSV_COLUMNS.map(([h, get]) => cell(h, get(v))).join(','));

  // Fleet total row: same columns, per-vehicle-only fields left blank.
  const t = {
    ...totals, id: null, name: 'Fleet total', registration_number: null, type: null, status: null,
    odometer: null, acquisition_cost: null, roi_pct: null,
  };
  lines.push(CSV_COLUMNS.map(([h, get]) => {
    if (['Odometer (km)', 'Acquisition Cost (₹)'].includes(h)) return '';
    return cell(h, blank(get(t)));
  }).join(','));

  return lines.join('\r\n') + '\r\n';
}

module.exports = { vehicleSummary, summaryCsv, csvField, SUMMARY_SQL };
