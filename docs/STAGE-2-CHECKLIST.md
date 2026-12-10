# Stage 2 checklist — Data correctness: reports, trips, status rules

Stage 2 runs over two weeks. Week 4 (10 Dec 2026) covered steps 2.1–2.3, and week 5 covers 2.4–2.6.
Checked against the code in this repository (local run; CI runs the same suites on every pull request).

## Gate to Stage 3

| Gate item | Status | Evidence |
|-----------|--------|----------|
| Report API, screen and CSV match the hand-worked totals exactly | ✅ Done | `backend/tests/reports.test.js`: every per-vehicle figure and the fleet totals equal the literal hand totals, and every CSV number equals the API number. The Reports screen in the running app showed the same figures (see 2.2 below) |
| Every status-change test passes | ⏳ Week 5 | Step 2.4 |
| The v1 dump migrates cleanly | ◐ Tooling done, real dump pending | `scripts/db/migrate-copy.sh` passed on a v1-shaped dump. **Needs you:** run it on the real v1 dump (see 2.3) |

## Steps

| Step | Verified (built right) | Validated (right thing) |
|------|------------------------|-------------------------|
| 2.1 Reference dataset | ✅ `npm run seed:reference` loads 5 vehicles, 3 drivers and 20 trips in one command. It refuses a database that already has data unless `--reset`, and refuses one that hasn't been migrated. Tests check the size, the odometer chain and the statuses | ✅ Includes two equal fuel fills, a vehicle with no trips, two cancelled trips, plus v1 trips with no start reading and a vehicle with no acquisition cost. Hand working and spreadsheet are in [reference-dataset/](reference-dataset/README.md) |
| 2.2 Rewrite report queries | ✅ `backend/services/reports.js`: each table is summed in its own subquery, money is added in paise, ROI includes all expenses, and summary and CSV share `vehicleSummary()`. The API matches the hand totals exactly (tests). A test also shows v1's query gets this dataset wrong | ✅ In the running app (signed in as the Financial Analyst), the Reports screen and the exported CSV showed the same numbers as the hand totals: e.g. fleet revenue ₹2,14,250.75, total cost ₹1,17,488.25, profit ₹96,762.50, 7.40 km/L |
| 2.3 Trip data | ✅ Migration `001_trip_readings.sql` adds start odometer, actual distance, dispatched and completed times, and a database CHECK that final ≥ start. The API also refuses final < start with *"Final Odometer Reading: must be at least the start reading of 5,000 km."* Tests run the migration on v1-shaped data: rows kept, old trips get no actual distance, running it twice is safe | ✅ km/L now uses distance actually driven. Old trips show "no actual distance" on the Trips page and are left out of km/L (the Reports page says how many). In the app, completing trip #25 recorded 212 km (61,530 − 61,318); the form wouldn't accept a reading below the start |
| 2.4 Status rules | ⏳ Week 5 | |
| 2.5 Draft trips | ⏳ Week 5 | |
| 2.6 Archive and CSV | ◐ CSV escaping done early | The new CSV quotes commas, quotes and line breaks, and puts a `'` in front of text that a spreadsheet would run as a formula (tested). Archiving is week 5 |

## Needs you

1. **Run the migration check on the real v1 dump** (the database itself is not touched):
   ```bash
   DB_HOST=... DB_PORT=... DB_USER=... DB_PASSWORD=... DB_NAME=transitops scripts/db/dump.sh
   DB_HOST=... DB_PORT=... DB_USER=... DB_PASSWORD=... scripts/db/migrate-copy.sh backups/transitops-<stamp>.sql
   ```
   It should end with "Migration check passed". Then run `npm run migrate` in `backend/` against the real database.
2. **Confirm the report decisions below**, or tell me what to change.

## Report decisions to confirm

1. **Open maintenance counts as a cost.** An open job's estimated cost counts as soon as the job is
   opened (v1 did the same). The alternative is to count only closed jobs.
2. **km/L uses fuel recorded on trips only.** Fuel bought outside a trip still counts in fuel *cost*,
   but not in km/L, because it can't be matched to a distance.
3. **ROI is left blank when no acquisition cost is recorded.** v1 divided by ₹1 and showed
   e.g. 39,67,500 %.
4. **Trips on the road when the migration runs** get the vehicle's current odometer as their start.
   v1 only moves the odometer when a trip completes, so this is the reading at dispatch, unless someone
   edited the vehicle's odometer by hand in the meantime.
5. **Cancelled trips keep their start reading** (taken at dispatch) but never get an actual distance.

## API change

`GET /api/reports/summary` now returns `{ vehicles: [...], totals: {...} }` instead of a bare array.
Field names changed to match the CSV columns: `revenue`, `fuel_cost`, `maintenance_cost`,
`other_expenses`, `total_cost`, `profit`, `roi_pct`, `distance_driven`, `fuel_efficiency`, and so on.
The Reports page is the only consumer and has been updated. v1's shape is recorded in
[v1/ENDPOINTS.md](v1/ENDPOINTS.md).
