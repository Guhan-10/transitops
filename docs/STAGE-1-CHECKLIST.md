# Stage 1 checklist — Security fixes: roles, signup, validation

Gate to Stage 2, from the v2 work plan. Checked on 3 Dec 2026 against the code in this repository
(local run; CI runs the same suites on every pull request).

## Gate

| Gate item | Status | Evidence |
|-----------|--------|----------|
| Permission matrix tests: 100% pass | ✅ Done | `backend/tests/permissions.test.js`: 119/119 — all 112 endpoint × role cells, plus checks that every route in the code is in the matrix, is guarded by its own `permit()`, and that the doc and frontend copy match |
| No way to sign up as an admin | ✅ Done | `POST /api/auth/signup` always returns 403 and creates nothing (tested with every role and with none); the Sign Up tab is gone; accounts come only from `npm run create-user` |
| Every write route rejects invalid input with a 400 and a clear message | ✅ Done | `backend/tests/validation.test.js`: every POST/PUT/DELETE route has a must-reject case, every POST/PUT route that takes a body is checked to run `validateBody`, and 28 rule tests check the exact message |

## Steps

| Step | Verified (built right) | Validated (right thing) |
|------|------------------------|-------------------------|
| 1.1 Permission matrix | ✅ Every endpoint in the code appears in [PERMISSIONS.md](PERMISSIONS.md) (test) | ⏳ **Needs you:** a fleet manager (or you, playing one) agrees with the matrix and the 5 open decisions in [PERMISSIONS.md](PERMISSIONS.md#decisions-to-confirm-with-a-fleet-manager-validation) |
| 1.2 Enforce roles | ✅ `permit()` → `requireRole` on every protected route; one test per matrix cell expects 200/201 or 403 | ✅ Signed in as each role; each forbidden action was refused with a message naming the role and action |
| 1.3 Lock signup | ✅ Signup refused for every role; `create-user` validates role, email, password length, duplicates | ✅ Nobody outside the fleet can create an account: the only way in is a command run with database access |
| 1.4 Validate every write | ✅ `validateBody` + `backend/schemas.js` on every POST/PUT; `:id` checked on every route; unknown referenced records give 400, not 500 | ✅ In the app, a bad registration number and a negative odometer gave: *"Please fix 2 fields. Registration Number: use the Indian format, e.g. KA01AB1234 or 22BH1234AA. Current Odometer: can't be negative."* |
| 1.5 Role-aware menu | ✅ `frontend/src/permissions.test.js`: each role's sidebar shows exactly its pages | ✅ Signed in as Driver, Safety Officer and Financial Analyst: every API call on every visible page returned 200 (no 403s), and typing a forbidden page's URL redirects to the dashboard |

## Sidebar per role

| Role | Pages |
|------|-------|
| Fleet Manager | Dashboard, Vehicles, Drivers, Trips, Maintenance, Fuel & Expenses, Reports |
| Driver | Dashboard, Vehicles, Trips (no action buttons) |
| Safety Officer | Dashboard, Vehicles (view only), Drivers (add/edit, no delete), Maintenance |
| Financial Analyst | Dashboard, Vehicles (view only), Trips (view only), Fuel & Expenses, Reports |

## What the validation rules are

Field rules live in `backend/schemas.js`; messages use the form labels.

- **No negatives** for any cost, amount, cargo, distance, odometer, load capacity, litres or revenue;
  litres and expense amounts must be more than 0.
- **Real dates** only, `YYYY-MM-DD`, between 2000 and 2100 (`2026-02-30` is refused).
- **Indian registration numbers** (e.g. `KA01AB1234`, `DL3CAF0001`, BH series `22BH1234AA`) with a real
  state code; stored uppercase without spaces, so `KA 01 AB 1234` and `ka-01-ab-1234` count as duplicates.
- **Mobile numbers**: 10 digits starting 6–9; `+91`/`0` prefixes and spaces are accepted and stripped.
- **Licence numbers**: only the shape is checked (state code + 3–18 letters/digits), because formats
  vary by state and year. Stage 3's import of real pilot data will show whether this needs tightening.
- **Sanity caps** catch an extra zero (e.g. load capacity ≤ 1,00,000 kg, acquisition cost ≤ ₹10 crore).

## Not yet done (outside Stage 1 code)

- Hosting: the public site still points at `localhost` until `VITE_API_URL` and the backend are set up
  ([DEPLOY.md](DEPLOY.md)). The Stage 0 "public site works end to end" item is still open.
- Existing v1 data that breaks the new rules (e.g. a registration number with a typo) can't be saved
  from the edit form until it's corrected; the error names the field. Stage 2.3 migrates the v1 dump.
