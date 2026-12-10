/**
 * Hand-worked report totals for the reference dataset (seeds/reference.js).
 * Every figure here was added up by hand — see docs/reference-dataset/README.md for
 * the working and reference-totals.xlsx for the same sums as spreadsheet formulas.
 * Tests compare the report API and the CSV against these literal numbers; never
 * generate them from code, or the check proves nothing.
 *
 *   total_cost      = fuel_cost + maintenance_cost + other_expenses
 *   profit          = revenue − total_cost                (revenue: Completed trips only)
 *   roi_pct         = profit ÷ acquisition_cost × 100, 2 dp (null when acquisition cost is 0)
 *   distance_driven = Σ actual_distance of Completed trips that have one
 *   fuel_efficiency = distance_driven ÷ fuel used on those same trips, 2 dp
 */
const vehicles = {
  V1: { status: 'Available', odometer: 12378, completed_trips: 4, revenue: 25500,     fuel_cost: 9500.50, fuel_liters: 100,   maintenance_cost: 3000,  other_expenses: 1020,    total_cost: 13520.50, profit: 11979.50, roi_pct: 2.00,  distance_driven: 378,  fuel_efficiency: 11.12, trips_without_distance: 1 },
  V2: { status: 'Available', odometer: 45436, completed_trips: 4, revenue: 23500,     fuel_cost: 7315,    fuel_liters: 77,    maintenance_cost: 4200,  other_expenses: 3180,    total_cost: 14695,    profit: 8805,     roi_pct: 1.10,  distance_driven: 436,  fuel_efficiency: 11.78, trips_without_distance: 0 },
  V3: { status: 'Available', odometer: 89529, completed_trips: 5, revenue: 143750.75, fuel_cost: 29782.50, fuel_liters: 313.5, maintenance_cost: 18500, other_expenses: 7650.25, total_cost: 55932.75, profit: 87818,    roi_pct: 5.85,  distance_driven: 1529, fuel_efficiency: 6.03,  trips_without_distance: 1 },
  V4: { status: 'In Shop',   odometer: 30500, completed_trips: 0, revenue: 0,         fuel_cost: 2375,    fuel_liters: 25,    maintenance_cost: 8700,  other_expenses: 18000,   total_cost: 29075,    profit: -29075,   roi_pct: -3.23, distance_driven: 0,    fuel_efficiency: null,  trips_without_distance: 0 },
  V5: { status: 'On Trip',   odometer: 61318, completed_trips: 2, revenue: 21500,     fuel_cost: 3325,    fuel_liters: 35,    maintenance_cost: 0,     other_expenses: 940,     total_cost: 4265,     profit: 17235,    roi_pct: null,  distance_driven: 318,  fuel_efficiency: 9.09,  trips_without_distance: 0 },
};

const totals = {
  vehicles: 5, completed_trips: 15, revenue: 214250.75, fuel_cost: 52298, fuel_liters: 550.5,
  maintenance_cost: 34400, other_expenses: 30790.25, total_cost: 117488.25, profit: 96762.50,
  distance_driven: 2661, fuel_efficiency: 7.40, trips_without_distance: 2,
};

module.exports = { vehicles, totals };
