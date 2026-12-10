const router = require('express').Router();
const pool   = require('../db');
const auth   = require('../middleware/auth');
const { permit } = require('../permissions');
const { vehicleSummary, summaryCsv } = require('../services/reports');

router.use(auth);

router.get('/dashboard', permit('GET /api/reports/dashboard'), async (req, res, next) => {
  try {
    const [[vehicleStats]] = await pool.execute(`
      SELECT
        COUNT(*) AS total_vehicles,
        SUM(status = 'Available') AS available_vehicles,
        SUM(status = 'On Trip')   AS on_trip_vehicles,
        SUM(status = 'In Shop')   AS in_maintenance_vehicles,
        SUM(status = 'Retired')   AS retired_vehicles
      FROM vehicles
    `);
    const [[tripStats]] = await pool.execute(`
      SELECT
        SUM(status = 'Dispatched') AS active_trips,
        SUM(status = 'Draft')      AS pending_trips,
        SUM(status = 'Completed')  AS completed_trips
      FROM trips
    `);
    const [[driverStats]] = await pool.execute(`
      SELECT SUM(status = 'On Trip') AS drivers_on_duty FROM drivers
    `);

    const total   = parseInt(vehicleStats.total_vehicles) || 0;
    const onTrip  = parseInt(vehicleStats.on_trip_vehicles) || 0;

    res.json({
      total_vehicles:          total,
      available_vehicles:      parseInt(vehicleStats.available_vehicles) || 0,
      on_trip_vehicles:        onTrip,
      in_maintenance_vehicles: parseInt(vehicleStats.in_maintenance_vehicles) || 0,
      retired_vehicles:        parseInt(vehicleStats.retired_vehicles) || 0,
      active_trips:            parseInt(tripStats.active_trips) || 0,
      pending_trips:           parseInt(tripStats.pending_trips) || 0,
      completed_trips:         parseInt(tripStats.completed_trips) || 0,
      drivers_on_duty:         parseInt(driverStats.drivers_on_duty) || 0,
      fleet_utilization_pct:   total > 0 ? Math.round((onTrip / total) * 100) : 0,
    });
  } catch (err) { next(err); }
});

// Per-vehicle financials plus fleet totals: { vehicles: [...], totals: {...} }.
router.get('/summary', permit('GET /api/reports/summary'), async (req, res, next) => {
  try {
    res.json(await vehicleSummary(pool));
  } catch (err) { next(err); }
});

// Same numbers as /summary, as a spreadsheet-ready CSV (UTF-8 with BOM so Excel shows ₹).
router.get('/csv', permit('GET /api/reports/csv'), async (req, res, next) => {
  try {
    const csv = summaryCsv(await vehicleSummary(pool));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="transitops_report.csv"');
    res.send('\uFEFF' + csv);
  } catch (err) { next(err); }
});

module.exports = router;
