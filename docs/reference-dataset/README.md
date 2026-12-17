# Reference dataset (Stage 2.1)

A small made-up fleet with every report total worked out by hand. The report API, the Reports
screen and the CSV export must show exactly these numbers.

| File | What it is |
|------|------------|
| [`backend/seeds/reference.js`](../../backend/seeds/reference.js) | The data: 5 vehicles, 3 drivers, 20 trips, 19 fuel logs, 6 maintenance jobs, 13 expenses (11 linked to a trip), 4 users |
| [`reference-totals.xlsx`](reference-totals.xlsx) | The same rows, one tab per table, with **Totals** and **Trip profit** tabs built from `SUMIFS`/`COUNTIFS` formulas so you can check every figure yourself |
| [`backend/seeds/reference-expected.js`](../../backend/seeds/reference-expected.js) | The hand totals as literal numbers; the tests compare against these |
| `backend/tests/reports.test.js` | Loads the dataset and checks the API and both CSVs against the hand totals |

Load it in one command (into an empty database, or `-- --reset` to wipe first):

```bash
cd backend
npm run seed:reference
```

## The tricky cases

| Case | Where | Why it matters |
|------|-------|----------------|
| Two identical fuel fills (30 L, ₹2,850, same day) | V1 | v1's `SUM(DISTINCT cost)` counted them once |
| Two identical tolls (₹450) and two ₹1,500 services | V1 | Same `SUM(DISTINCT …)` bug on expenses and maintenance |
| Many fuel logs × many trips × many expenses | V1, V2, V3 | v1 joined every table at once, multiplying revenue and distance |
| A vehicle with no trips at all | V4 | Revenue 0, km/L can't be worked out, ROI negative |
| An open maintenance job | V4 | Still counted as a cost (see decision 1 below) |
| No acquisition cost recorded | V5 | ROI can't be worked out; v1 divided by ₹1 |
| Cancelled trips with revenue (T14 ₹2,500, T17 ₹9,500) | V1, V2 | Must not count as revenue |
| Draft trips with revenue (T18, T19) and one still on the road (T20) | V2, V3, V5 | Not completed, so no revenue yet |
| Trips completed under v1, no start odometer (T01, T02) | V1, V3 | No actual distance: left out of km driven and km/L |
| Paise amounts (₹665.50, ₹26,250.75, ₹2,950.25) | V1, V3 | Totals must be right to the paisa, not just the rupee |
| Trip costs linked to trips; a permit and insurance not linked | all | Trip profit counts only trip costs; vehicle totals count both |
| Two costs on one trip (T05 toll + lodging, T08 food + puncture) | V3 | Per-trip sums must add every line, not just one |

## How each number is worked out

- **Revenue**: completed trips only.
- **Fuel cost / fuel (L)**: every fuel log for the vehicle. That includes the log created when a
  trip is completed and fills bought outside a trip.
- **Total cost** = fuel + maintenance + other expenses.  **Profit** = revenue − total cost.
- **ROI (%)** = profit ÷ acquisition cost × 100, to 2 decimals. Shown as "—" when no acquisition cost is recorded.
- **Driven (km)**: the sum of the actual distance (final − start odometer) of completed trips that have a start reading.
- **km/L** = driven km ÷ fuel used on those same trips, to 2 decimals.
- **Trip profit** (Stage 2.7) = trip revenue − fuel logged against the trip − expenses logged against the trip.
  Fuel and expenses not linked to a trip (fills between trips, permits, insurance) count for the vehicle only.

## Hand working

**V1 — Tata Ace Gold (KA01AB1001), acquisition ₹6,00,000**
- Completed: T01 ₹3,800 (v1, no start), T03 ₹9,000, T06 ₹8,500, T10 ₹4,200 → **4 trips, revenue ₹25,500.00**. T14 cancelled, not counted.
- Fuel: trip fills 570 + 1,330 + 1,235 + 665.50 = 3,800.50, plus 2,850 + 2,850 = 5,700 → **₹9,500.50**, 6 + 14 + 13 + 7 + 30 + 30 = **100 L**
- Maintenance 1,500 + 1,500 = **₹3,000.00**. Other: 450 + 450 + 120 = **₹1,020.00**
- Total cost 9,500.50 + 3,000 + 1,020 = **₹13,520.50**. Profit 25,500 − 13,520.50 = **₹11,979.50**
- ROI 11,979.50 ÷ 6,00,000 = 1.9966 % → **2.00 %**
- Driven 158 + 147 + 73 = **378 km** on 14 + 13 + 7 = 34 L → **11.12 km/L**. 1 trip without actual distance (T01).

**V2 — Ashok Leyland Dost (TN09CD2002), acquisition ₹8,00,000**
- Completed: T04 ₹8,000, T07 ₹7,600, T11 ₹4,000, T15 ₹3,900 → **4 trips, ₹23,500.00**. T17 cancelled, T18 draft.
- Fuel: 1,140 + 1,187.50 + 617.50 + 570 = 3,515, plus 3,800 → **₹7,315.00**, 12 + 12.5 + 6.5 + 6 + 40 = **77 L**
- Maintenance **₹4,200.00**. Other 2,500 + 680 = **₹3,180.00**
- Total **₹14,695.00**. Profit **₹8,805.00**. ROI 8,805 ÷ 8,00,000 = 1.1006 % → **1.10 %**
- Driven 138 + 143 + 79 + 76 = **436 km** on 37 L → **11.78 km/L**

**V3 — Eicher Pro 2049 (KA05EF3003), acquisition ₹15,00,000**
- Completed: T02 ₹28,000 (v1, no start), T05 ₹32,000, T08 ₹30,500, T12 ₹27,000, T16 ₹26,250.75 → **5 trips, ₹1,43,750.75**. T19 draft.
- Fuel: 5,700 + 6,650 + 6,460 + 5,557.50 + 5,415 → **₹29,782.50**, 60 + 70 + 68 + 58.5 + 57 = **313.5 L**
- Maintenance **₹18,500.00**. Other 3,200 + 800 + 400 + 350 + 2,950.25 + 1,500 = **₹9,200.25**
- Total 29,782.50 + 18,500 + 9,200.25 = **₹57,482.75**. Profit 1,43,750.75 − 57,482.75 = **₹86,268.00**. ROI 86,268 ÷ 15,00,000 = 5.7512 % → **5.75 %**
- Driven 422 + 407 + 351 + 349 = **1,529 km** on 70 + 68 + 58.5 + 57 = 253.5 L → **6.03 km/L**. 1 trip without actual distance (T02).

**V4 — Mahindra Bolero Pik-Up (MH12GH4004), acquisition ₹9,00,000, In Shop, no trips**
- Revenue **₹0.00**. Fuel **₹2,375.00**, **25 L**. Maintenance 5,200 + 3,500 (open) = **₹8,700.00**. Other **₹18,000.00**
- Total **₹29,075.00**. Profit **−₹29,075.00**. ROI −29,075 ÷ 9,00,000 = −3.2306 % → **−3.23 %**
- Driven **0 km**. km/L **—** (nothing driven)

**V5 — Tata 407 (MH14JK5005), no acquisition cost, On Trip**
- Completed: T09 ₹11,000, T13 ₹10,500 → **2 trips, ₹21,500.00**. T20 still dispatched.
- Fuel 1,710 + 1,615 = **₹3,325.00**, **35 L**. Maintenance **₹0.00**. Other **₹940.00**
- Total **₹4,265.00**. Profit **₹17,235.00**. ROI **—** (no acquisition cost)
- Driven 162 + 156 = **318 km** on 35 L → **9.09 km/L**

**Fleet total**
- 15 completed trips. Revenue **₹2,14,250.75**. Fuel **₹52,298.00** (550.5 L). Maintenance **₹34,400.00**. Other 1,020 + 3,180 + 9,200.25 + 18,000 + 940 = **₹32,340.25**
- Total cost **₹1,19,038.25**. Profit **₹95,212.50**
- Driven 378 + 436 + 1,529 + 318 = **2,661 km** on 34 + 37 + 253.5 + 35 = 359.5 L → **7.40 km/L**. 2 trips without actual distance.

## Trip profit (Stage 2.7)

Each completed trip: revenue − its own fuel fill − the expenses logged against it.

| Trip | Vehicle | Revenue | Fuel | Trip expenses | Profit |
|------|---------|--------:|-----:|---------------|-------:|
| T01 | V1 | 3,800 | 570 | — | **3,230.00** |
| T02 | V3 | 28,000 | 5,700 | — | **22,300.00** |
| T03 | V1 | 9,000 | 1,330 | toll 450 | **7,220.00** |
| T04 | V2 | 8,000 | 1,140 | toll 680 | **6,180.00** |
| T05 | V3 | 32,000 | 6,650 | toll 3,200 + lodging 800 = 4,000 | **21,350.00** |
| T06 | V1 | 8,500 | 1,235 | toll 450 | **6,815.00** |
| T07 | V2 | 7,600 | 1,187.50 | — | **6,412.50** |
| T08 | V3 | 30,500 | 6,460 | food 400 + on-road repair 350 = 750 | **23,290.00** |
| T09 | V5 | 11,000 | 1,710 | toll 940 | **8,350.00** |
| T10 | V1 | 4,200 | 665.50 | parking 120 | **3,414.50** |
| T11 | V2 | 4,000 | 617.50 | — | **3,382.50** |
| T12 | V3 | 27,000 | 5,557.50 | toll 2,950.25 | **18,492.25** |
| T13 | V5 | 10,500 | 1,615 | — | **8,885.00** |
| T15 | V2 | 3,900 | 570 | — | **3,330.00** |
| T16 | V3 | 26,250.75 | 5,415 | food 1,500 | **19,335.75** |
| **15 trips** | | **2,14,250.75** | **40,423.00** | **11,840.25** | **1,61,987.50** |

- By category: toll 450 + 450 + 680 + 3,200 + 2,950.25 + 940 = **₹8,670.25**; driver food 400 + 1,500 =
  **₹1,900**; lodging **₹800**; on-road repair **₹350**; parking **₹120** → ₹11,840.25.
- Cross-check against the fleet totals: trip fuel 40,423 + fuel outside trips (2,850 + 2,850 + 3,800 + 2,375 = 11,875)
  = 52,298 ✓. Trip expenses 11,840.25 + permit 2,500 + insurance 18,000 = 32,340.25 ✓.
- T14 and T17 were cancelled with no costs, so they are not listed. A cancelled trip that did run up
  costs (say a toll before turning back) is listed with revenue 0 and a loss.

## What v1 showed for the same data

Recorded on 2026-12-10 by running v1's summary and CSV queries on this dataset, before Stage 2.7
added V3's three extra trip costs (₹1,550). V3's correct total cost is now ₹57,482.75.

| Vehicle | Correct revenue | v1 screen revenue | v1 screen ROI | v1 CSV total cost | Correct total cost |
|---------|----------------:|------------------:|--------------:|------------------:|-------------------:|
| V1 | ₹25,500.00 | ₹9,18,000 (36×) | 151.6 % | ₹4,92,972 | ₹13,520.50 |
| V2 | ₹23,500.00 | ₹2,35,000 (10×) | 27.9 % | ₹2,90,120 | ₹14,695.00 |
| V3 | ₹1,43,750.75 | ₹21,56,261.25 (15×) | 140.5 % | ₹20,25,493.75 | ₹55,932.75 |
| V4 | ₹0 | ₹0 | −1.2 % | ₹49,450 | ₹29,075.00 |
| V5 | ₹21,500.00 | ₹43,000 (2×) | 39,67,500 % | ₹10,410 | ₹4,265.00 |

The v1 screen also dropped V1's twin fuel fill, toll and service (fuel ₹6,650.50 instead of
₹9,500.50). The v1 screen and CSV disagreed with each other on every vehicle. Today both come from
one function, `backend/services/reports.js`.
