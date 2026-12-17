# Stage 2 checklist — Data correctness: reports, trips, status rules

Stage 2 ran over two weeks. Week 4 (10 Dec 2026) covered steps 2.1–2.3, and week 5 (17 Dec 2026) covered 2.4–2.7.
Checked against the code in this repository (local run; CI runs the same suites on every pull request).

## Gate to Stage 4

**Stage 2 gate: passed** (17 Dec 2026). Stage 3 was dropped from the revised plan, so the next stage is 4.

| Gate item | Status | Evidence |
|-----------|--------|----------|
| Report API, screen and CSV match the hand-worked totals exactly | ✅ Done | `backend/tests/reports.test.js`: every per-vehicle figure and the fleet totals equal the literal hand totals, and every CSV number equals the API number. The Reports screen in the running app showed the same figures (see 2.2 below) |
| Every status-change test passes | ✅ Done | `backend/tests/status-rules.test.js` tries every status × every event for vehicles and drivers (56 cases) against a hand-written table, plus the endpoints, maintenance rules and the impossible-state check. All 464 backend tests pass |
| The v1 dump migrates cleanly | ✅ Done (v1-shaped dump) | This is a portfolio project with no production v1 database, so the v1-shaped dump stands in for it. `backend/tests/migrations.test.js` applies all three migrations (001–003) to v1-shaped data on every test run: rows kept, running twice is safe. A fresh v1 schema + `npm run migrate` + `npm run seed:reference` + `npm run check:status` also ran clean |

## Steps

| Step | Verified (built right) | Validated (right thing) |
|------|------------------------|-------------------------|
| 2.1 Reference dataset | ✅ `npm run seed:reference` loads 5 vehicles, 3 drivers and 20 trips in one command. It refuses a database that already has data unless `--reset`, and refuses one that hasn't been migrated. Tests check the size, the odometer chain and the statuses | ✅ Includes two equal fuel fills, a vehicle with no trips, two cancelled trips, plus v1 trips with no start reading and a vehicle with no acquisition cost. Hand working and spreadsheet are in [reference-dataset/](reference-dataset/README.md) |
| 2.2 Rewrite report queries | ✅ `backend/services/reports.js`: each table is summed in its own subquery, money is added in paise, ROI includes all expenses, and summary and CSV share `vehicleSummary()`. The API matches the hand totals exactly (tests). A test also shows v1's query gets this dataset wrong | ✅ In the running app (signed in as the Financial Analyst), the Reports screen and the exported CSV showed the same numbers as the hand totals: e.g. fleet revenue ₹2,14,250.75, total cost ₹1,17,488.25, profit ₹96,762.50, 7.40 km/L |
| 2.3 Trip data | ✅ Migration `001_trip_readings.sql` adds start odometer, actual distance, dispatched and completed times, and a database CHECK that final ≥ start. The API also refuses final < start with *"Final Odometer Reading: must be at least the start reading of 5,000 km."* Tests run the migration on v1-shaped data: rows kept, old trips get no actual distance, running it twice is safe | ✅ km/L now uses distance actually driven. Old trips show "no actual distance" on the Trips page and are left out of km/L (the Reports page says how many). In the app, completing trip #25 recorded 212 km (61,530 − 61,318); the form wouldn't accept a reading below the start |
| 2.4 Status rules | ✅ One module, `backend/status-rules.js`, holds every allowed change; every route goes through it. Plain edits can't change status and new records start Available. New endpoints `POST /api/vehicles/:id/status` (Retire / Reinstate) and `POST /api/drivers/:id/status` (Off Duty, Available, Suspend, Reinstate; Safety Officers too). Maintenance can't be opened on a vehicle On Trip; it's Available again only when its *last* open job closes. `npm run check:status` lists any contradictions in existing data. [STATUS-RULES.md](STATUS-RULES.md) (state diagrams) is generated from the module and a test fails if it drifts | ✅ In the app the status dropdowns are gone; each row shows only the buttons its status allows (none for a vehicle On Trip). A refused change says what to do first, e.g. *"This vehicle is On Trip, so it can't be sent for maintenance. Complete or cancel its trip first."* As the Safety Officer: suspended and reinstated a driver |
| 2.5 Draft trips | ✅ `PUT /api/trips/:id` edits drafts only; a *changed* vehicle or driver must be free now, and cargo is checked again. Drafts can be cancelled as well as dispatched trips; `DELETE /api/trips/:id` removes drafts only. Two drafts on one vehicle or driver are allowed but each carries a `warnings` list. Dispatch re-checks status, archive, licence expiry and cargo vs capacity. 18 tests in `drafts.test.js` | ✅ In the app: retiring a vehicle and suspending a driver made their drafts show amber warnings; dispatching the suspended driver's draft was refused with the reason; editing a draft saved and repeated its warning |
| 2.6 Archive and CSV | ✅ Migration `002_archive.sql`. Delete removes a vehicle or driver with no history and archives one with history. It's refused while On Trip, with open maintenance, or on a draft trip. Archived records are hidden from lists (`?archived=include` / `only`), can't be used for new work, and come back with `POST …/restore`. Re-adding an archived registration or licence points to the archived record. Dashboard counts exclude archived vehicles; reports keep them, flagged. CSV escaping was done in week 4. 16 tests in `archive.test.js` | ✅ In the app: deleting Tata Ace Gold archived it with an explanation, hid it, showed it again under *Show archived* with Restore, and its old trips read "(archived)" |

| 2.7 Trip expenses | ✅ Migration `003_trip_expenses.sql` adds `expenses.trip_id`. Expense type is now a fixed list (Toll, Driver food, Lodging / freshen-up, On-road repair, Parking, Loading / unloading, Permit, Insurance, Fine, Other). A trip link must be for the same vehicle and not a draft, and fuel logs get the same check. `GET /api/reports/trips` (Fleet Manager, Financial Analyst) gives per-trip revenue, fuel, trip expenses, profit and totals by category; `GET /api/reports/csv?view=trips` exports it. Reference dataset: 11 of 13 expenses linked to their trips; hand totals in [reference-dataset/](reference-dataset/README.md) and a new *Trip profit* tab in the spreadsheet | ✅ The spreadsheet's own formulas (recalculated in LibreOffice) gave the same per-trip profits as the hand working, ₹1,61,987.50 in all. The Reports screen showed the same table and category totals. Logging a toll picked from only that vehicle's dispatched or completed trips |

## Needs you

1. **Confirm the report decisions below**, or tell me what to change.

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
6. **Trip profit counts only costs linked to the trip.** Fuel bought between trips, permits and insurance
   stay vehicle-level. A cancelled trip is listed only if it ran up costs, with revenue 0.
7. **Archived vehicles stay in report totals** (the trips and costs happened) but not in utilization.

## API changes

Week 5: plain `PUT` on vehicles and drivers no longer changes `status` (409 if it would; the edit form
may send the current status back). `DELETE` may archive instead of delete and returns
`{ archived, message }`. Trip responses carry `warnings`, `vehicle_archived` and `driver_archived`.
Expense `type` must come from the list above.

Week 4:

`GET /api/reports/summary` now returns `{ vehicles: [...], totals: {...} }` instead of a bare array.
Field names changed to match the CSV columns: `revenue`, `fuel_cost`, `maintenance_cost`,
`other_expenses`, `total_cost`, `profit`, `roi_pct`, `distance_driven`, `fuel_efficiency`, and so on.
The Reports page is the only consumer and has been updated. v1's shape is recorded in
[v1/ENDPOINTS.md](v1/ENDPOINTS.md).
