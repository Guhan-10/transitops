# TransitOps

A full-stack fleet and transport management platform with role-based access control, transactional business rules, and a clean functional UI.

## Stack

| Layer    | Technology                        |
|----------|-----------------------------------|
| Frontend | React 18 + Vite + Tailwind CSS v4 |
| Backend  | Node.js + Express 4               |
| Database | MySQL 8+                          |
| Auth     | JWT (24h) + bcrypt                |

---

## Setup

Requirements: Node.js 22+, npm, MySQL 8+ (local install or Docker).

### 1. Create the database

```bash
mysql -u YOUR_USER -p < schema.sql
```

On Windows PowerShell: `Get-Content schema.sql | mysql -u YOUR_USER -p`

### 2. Configure environment

Backend: copy the template and fill in your MySQL details and a JWT secret.

```bash
cp .env.example backend/.env
```

Generate `JWT_SECRET` with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`APP_TIME_ZONE` (default `Asia/Kolkata`) decides what "today" is for licence-expiry checks and
the date on a trip's fuel log. Dates are stored as calendar days and timestamps as UTC, so the
server's own time zone doesn't matter; the browser shows timestamps in local time.

Frontend (optional for local dev; defaults to `http://localhost:3001`):

```bash
cp frontend/.env.example frontend/.env
```

On Windows use `copy` instead of `cp`.

### Apply database migrations

`schema.sql` is the v1 baseline. Changes since then live in `backend/migrations/` and are applied,
in order and only once, by:

```bash
cd backend
npm run migrate            # add -- --status to list applied/pending without changing anything
```

Run it again whenever you pull a change that adds a migration.

No `mysql` client (e.g. a new hosted database)? `npm run db:setup` does both steps with Node alone:
it loads `schema.sql` if the tables don't exist yet, then applies the pending migrations. It is safe
to run again.

### 3. Start the servers

**Backend** (port 3001):
```bash
cd backend
npm ci
npm run dev
```

**Frontend** (port 5173):
```bash
cd frontend
npm ci
npm run dev
```

Open **http://localhost:5173/transitops/** (the app is served under `/transitops/`, the same path as on GitHub Pages).

Check the API with `curl http://localhost:3001/api/health`.

### Create the first account

Public sign-up is closed, so create the first Fleet Manager from the command line.
It uses the database in `backend/.env` and asks for the password (hidden):

```bash
cd backend
npm run create-user -- --name "Your Name" --email you@example.com --role FleetManager
```

Then invite everyone else from the **Team** page: enter their name, email and role, and send them the
link it shows (it works once and expires after 7 days, `INVITE_DAYS`). On the same page you change roles
and deactivate people who leave; a deactivated user is signed out on their next click.

### Load the reference dataset (optional)

A small made-up fleet (5 vehicles, 3 drivers, 20 trips) whose report totals were worked out by hand,
for checking reports or demoing the app. It refuses to load into a database that already has data:

```bash
cd backend
npm run seed:reference              # empty database
npm run seed:reference -- --reset   # wipes every TransitOps table first
```

It adds one login per role (`manager@`, `driver@`, `safety@`, `finance@reference.test`, password
`reference-demo` or `SEED_PASSWORD`). The expected totals are in
[docs/reference-dataset/](docs/reference-dataset/README.md).

### Live demo mode (optional)

Set `DEMO_MODE=true` in `backend/.env` and the login page offers one-click sign-in for each role,
as the reference users above, with a banner saying it is the demo. The hosted demo reloads the
reference dataset every night (`.github/workflows/demo-reset.yml`). Only use it on a throwaway
database: the reset wipes every table. Setup: [docs/DEPLOY.md](docs/DEPLOY.md#live-demo-step-67).

### 4. Run the tests

The backend tests use a **separate** database and drop and recreate all of its tables.
The database name must end in `_test`.

```bash
cp backend/.env.test.example backend/.env.test
```

Edit `backend/.env.test` with a MySQL user that can create databases, then:

```bash
cd backend
npm test
```

No local MySQL? Start a throwaway one with Docker and set `DB_PORT=3307` in `.env.test`:

```bash
docker run -d --name transitops-test-mysql -e MYSQL_ROOT_PASSWORD=root -p 127.0.0.1:3307:3306 mysql:8.4
```

Frontend unit tests (no database needed):

```bash
cd frontend
npm test
```

### Hosting and CI

See [docs/DEPLOY.md](docs/DEPLOY.md). Every pull request runs the tests and the frontend build;
pushes to `main` deploy only when both pass. A second workflow resets the live demo's data nightly.

---

## Project Structure

```
transitops/
├── schema.sql                    # v1 baseline: run once to create DB and tables, then npm run migrate
├── .env.example                  # Backend env template (no secrets)
├── .github/workflows/ci.yml      # Tests on every PR; deploy on green main
├── .github/workflows/demo-reset.yml # Nightly reload of the live demo data (02:00 IST)
├── docs/
│   ├── DEPLOY.md                 # Hosting + CI setup
│   ├── PERMISSIONS.md            # Endpoint × role matrix (generated table + reasoning)
│   ├── STAGE-1-CHECKLIST.md      # Stage 1 gate: evidence for each item
│   ├── STAGE-2-CHECKLIST.md      # Stage 2 progress and gate
│   ├── STAGE-4-CHECKLIST.md      # Stage 4 gate: team, audit log, requests
│   ├── STATUS-RULES.md           # Vehicle/driver state diagrams (generated: npm run rules:doc)
│   ├── reference-dataset/        # Hand-worked report totals (README + spreadsheet)
│   └── v1/                       # Frozen v1 record (endpoints, freeze checklist)
├── scripts/db/
│   ├── dump.sh                   # mysqldump + exact row counts
│   ├── verify-restore.sh         # Restore into empty DB, compare counts
│   └── migrate-copy.sh           # Restore a dump into a scratch DB and migrate it (Stage 2.3 check)
├── backend/
│   ├── app.js                    # Express app (routes, health check, errors)
│   ├── permissions.js            # Permission matrix: who may call each endpoint
│   ├── schemas.js                # Field rules for every write route (validation)
│   ├── status-rules.js           # Allowed vehicle/driver status changes (Stage 2.4)
│   ├── server.js                 # Entry point: loads .env, starts listening
│   ├── db.js                     # mysql2 connection pool (DATE as 'YYYY-MM-DD', timestamps in UTC)
│   ├── dates.js                  # today() in APP_TIME_ZONE
│   ├── tokens.js                 # signIn(): the login JWT (24h; demo sessions 12h)
│   ├── demo.js                   # Live demo: DEMO_MODE, demo roles, reset token check
│   ├── audit.js                  # Audit log: which routes are logged, old/new values (Stage 4.2)
│   ├── .env.test.example         # Test database template
│   ├── migrations/               # Numbered SQL changes on top of schema.sql
│   ├── seeds/                    # Reference dataset + its hand-worked expected totals
│   ├── services/reports.js       # The report calculations (vehicle summary, trip profit, CSVs)
│   ├── services/records.js       # Shared look-ups: archive, history, open jobs, trip-cost checks
│   ├── services/actions.js       # Archive a driver, cancel a trip: shared by buttons and approvals
│   ├── services/invites.js       # Invite tokens (only the hash is stored) and statuses
│   ├── scripts/
│   │   ├── create-user.js        # npm run create-user (first admin, other users)
│   │   ├── migrate.js            # npm run migrate
│   │   ├── db-setup.js           # npm run db:setup (schema.sql if new, then migrations)
│   │   ├── seed-reference.js     # npm run seed:reference
│   │   ├── permissions-doc.js    # npm run permissions:doc → docs/PERMISSIONS.md
│   │   ├── rules-doc.js          # npm run rules:doc → docs/STATUS-RULES.md + frontend rules.json
│   │   └── check-status.js       # npm run check:status → lists impossible statuses
│   ├── middleware/
│   │   ├── auth.js               # JWT Bearer verification
│   │   ├── rbac.js               # requireRole(): 403 with a clear message
│   │   └── validate.js           # validateBody(): 400 naming each field to fix
│   ├── routes/
│   │   ├── index.js              # Router list and mount paths
│   │   ├── auth.js               # /api/auth/login (signup is closed)
│   │   ├── demo.js               # /api/demo: one-click demo login, nightly reset
│   │   ├── users.js              # /api/users: roles, deactivate (Stage 4.1)
│   │   ├── invites.js            # /api/invites (Stage 4.1)
│   │   ├── requests.js           # /api/requests: ask, approve, reject (Stage 4.3)
│   │   ├── audit.js              # /api/audit, read-only (Stage 4.2)
│   │   ├── vehicles.js           # /api/vehicles (CRUD)
│   │   ├── drivers.js            # /api/drivers (CRUD)
│   │   ├── trips.js              # /api/trips + dispatch/complete/cancel
│   │   ├── maintenance.js        # /api/maintenance + close
│   │   ├── fuel.js               # /api/fuel-logs
│   │   ├── expenses.js           # /api/expenses
│   │   └── reports.js            # /api/reports (dashboard, summary, csv)
│   └── tests/                    # Jest + Supertest (separate _test database)
└── frontend/
    ├── .env.example              # VITE_API_URL
    └── src/
        ├── permissions.js        # Role-aware menu and buttons (npm test: Vitest)
        ├── format.js             # ₹ / km / % display formats
        ├── generated/            # permissions.json, written by backend `npm run permissions:doc`
        ├── App.jsx               # Router + sidebar layout + PrivateRoute
        ├── api/client.js         # Axios instance with JWT interceptor
        ├── context/AuthContext.jsx
        └── pages/
            ├── Login.jsx
            ├── Dashboard.jsx
            ├── Vehicles.jsx
            ├── Drivers.jsx
            ├── Trips.jsx
            ├── Maintenance.jsx
            ├── FuelExpenses.jsx
            ├── Reports.jsx
            ├── Team.jsx          # Invites, roles, deactivate (Fleet Manager)
            ├── Audit.jsx         # Audit log (Fleet Manager)
            ├── Requests.jsx      # Request dialog + dashboard panel
            └── AcceptInvite.jsx  # Where an invite link lands
```

---

## API Reference

Full v1 inventory (30 endpoints): [docs/v1/ENDPOINTS.md](docs/v1/ENDPOINTS.md).

### Health
| Method | Path        | Notes                                           |
|--------|-------------|-------------------------------------------------|
| GET    | /api/health | `200 {status:"ok",db:"up"}`, or `503` if the DB is unreachable |

### Auth
| Method | Path               | Body                                  |
|--------|--------------------|---------------------------------------|
| POST   | /api/auth/signup   | Closed: always `403`. First admin: `npm run create-user`; others by invite |
| POST   | /api/auth/login    | `{ email, password }`; `403` if the account is deactivated |
| POST   | /api/auth/invite-info   | `{ token }` → who invited you, as what; `404` unknown, `410` used / expired / revoked |
| POST   | /api/auth/accept-invite | `{ token, name, password }` (8+ characters) → `{ token, user }`; the link then stops working |

### Team (Fleet Manager)
| Method | Path                         | Notes |
|--------|------------------------------|-------|
| GET    | /api/users                   | Everyone, active first |
| PUT    | /api/users/:id               | `{ role }`; applies on their next request. Not your own account |
| POST   | /api/users/:id/deactivate    | Their token is refused at once; history stays |
| POST   | /api/users/:id/activate      | |
| GET    | /api/invites                 | With status: Pending, Accepted, Revoked, Expired |
| POST   | /api/invites                 | `{ name, email, role }` → the invite plus `token`, returned this once only |
| POST   | /api/invites/:id/revoke      | Pending invites only |

### Audit log (Fleet Manager, read-only)
| Method | Path        | Notes |
|--------|-------------|-------|
| GET    | /api/audit  | `?entity=vehicle&entity_id=3`, `?user_id=`, `?q=` (search), `?limit=` (≤ 500), `?before=<id>` (paging). Newest first. No route edits or deletes an entry |

### Requests and approvals
| Method | Path                         | Who | Notes |
|--------|------------------------------|-----|-------|
| GET    | /api/requests                | FM, Driver, SO | Fleet Manager: all (`?status=Pending`); others: their own |
| POST   | /api/requests                | Driver, SO | `{ type, target_id, reason }`: Driver `cancel_trip`, Safety Officer `archive_driver` |
| POST   | /api/requests/:id/approve    | FM | `{ note? }`: does the action with the normal rules, or `409 "Can't approve yet: …"` |
| POST   | /api/requests/:id/reject     | FM | `{ note? }` |

### Live demo (only with `DEMO_MODE=true`)
| Method | Path             | Notes |
|--------|------------------|-------|
| GET    | /api/demo        | `{ enabled: false }`, or `{ enabled: true, loadedAt, roles: [{ role, label, summary }] }` |
| POST   | /api/demo/login  | `{ role }` → `{ token, user }` for that role's reference user; `404` when demo mode is off |
| POST   | /api/demo/reset  | `Authorization: Bearer <DEMO_RESET_TOKEN>`: wipes every table and reloads the reference dataset |

### Vehicles
| Method | Path               | Notes                                 |
|--------|--------------------|---------------------------------------|
| GET    | /api/vehicles      | `?status=Available&type=Truck&region=&archived=include\|only` (archived hidden by default) |
| POST   | /api/vehicles      | Create vehicle (always starts Available) |
| PUT    | /api/vehicles/:id  | Update details; can't change status    |
| POST   | /api/vehicles/:id/status  | Retire / Reinstate: `{ "status": "Retired" \| "Available" }` |
| DELETE | /api/vehicles/:id  | Deletes if no history, otherwise archives; refused On Trip, with open maintenance, or on a draft trip |
| POST   | /api/vehicles/:id/restore | Un-archive                       |

### Drivers
| Method | Path              | Notes                        |
|--------|-------------------|------------------------------|
| GET    | /api/drivers      | `?status=Available&archived=include\|only` |
| POST   | /api/drivers      | Create driver (always starts Available) |
| PUT    | /api/drivers/:id  | Update details; can't change status |
| POST   | /api/drivers/:id/status  | Off Duty / Available / Suspended (Fleet Manager or Safety Officer) |
| DELETE | /api/drivers/:id  | Deletes if no trips, otherwise archives; refused On Trip or on a draft trip |
| POST   | /api/drivers/:id/restore | Un-archive |

### Trips
| Method | Path                       | Notes                                       |
|--------|----------------------------|---------------------------------------------|
| GET    | /api/trips                 | `?status=Draft`                             |
| POST   | /api/trips                 | Create trip (Draft) — validates all rules; response has `warnings` for double-booked drafts |
| PUT    | /api/trips/:id             | Edit a Draft (a changed vehicle/driver must be free; cargo re-checked) |
| DELETE | /api/trips/:id             | Delete a Draft (other trips are kept for reports) |
| POST   | /api/trips/:id/dispatch    | Draft → Dispatched; re-checks status, licence, cargo; records start odometer |
| POST   | /api/trips/:id/complete    | Dispatched → Completed; final odometer ≥ start, records actual distance |
| POST   | /api/trips/:id/cancel      | Draft or Dispatched → Cancelled (atomic transaction) |

### Maintenance
| Method | Path                       | Notes                                     |
|--------|----------------------------|-------------------------------------------|
| GET    | /api/maintenance           | `?status=Open&vehicle_id=`                |
| POST   | /api/maintenance           | Creates Open record, sets vehicle In Shop (refused while On Trip or Retired) |
| POST   | /api/maintenance/:id/close | Closes record; vehicle Available once no other job is open |

### Fuel & Expenses
| Method | Path            | Notes |
|--------|-----------------|-------|
| GET    | /api/fuel-logs  | |
| POST   | /api/fuel-logs  | Optional `trip_id`: same vehicle, not a draft |
| GET    | /api/expenses   | `?vehicle_id=&trip_id=` |
| POST   | /api/expenses   | `type` from a fixed list (Toll, Driver food, Lodging / freshen-up, On-road repair, …); optional `trip_id` as above |

### Reports
| Method | Path                    | Notes                          |
|--------|-------------------------|--------------------------------|
| GET    | /api/reports/dashboard  | KPI counts for dashboard       |
| GET    | /api/reports/summary    | `{ vehicles: [...], totals }`: revenue, costs, profit, ROI %, km driven, km/L |
| GET    | /api/reports/trips      | Per-trip revenue, fuel, trip expenses, profit, plus totals by expense category |
| GET    | /api/reports/csv        | The same numbers as CSV, plus a total row; `?view=trips` for the trip report |

Revenue counts completed trips only; total cost = fuel + maintenance + other expenses;
ROI = profit ÷ acquisition cost (blank when no acquisition cost is recorded); km/L uses distance
actually driven on trips with a start and final odometer reading.

---

## Input validation

Every write is checked before it reaches the database (`backend/schemas.js`). A bad request gets
`400` with a message that uses the form's labels, e.g.
*"Please fix 2 fields. Registration Number: use the Indian format, e.g. KA01AB1234 or 22BH1234AA. Current Odometer: can't be negative."*
The rules are summarised in [docs/STAGE-1-CHECKLIST.md](docs/STAGE-1-CHECKLIST.md#what-the-validation-rules-are).

## Business Rules (enforced server-side)

All transitions run inside a single MySQL transaction.

| # | Rule |
|---|------|
| 1 | `registration_number` and `license_number` must be unique |
| 2 | Vehicles with status `Retired` or `In Shop` cannot be used in trips |
| 3 | Drivers with expired licenses or `Suspended` status cannot be assigned |
| 4 | A vehicle or driver already `On Trip` cannot be assigned again |
| 5 | `cargo_weight` cannot exceed `max_load_capacity` |
| 6 | Dispatch atomically sets vehicle + driver to `On Trip` and records the vehicle's odometer as the trip's start |
| 7 | Complete requires `final_odometer` (≥ start) + `fuel_consumed`; records actual distance, updates odometer, inserts fuel log, sets both `Available` |
| 8 | Cancel reverts vehicle + driver to `Available` |
| 9 | Opening a maintenance record sets vehicle to `In Shop`; not allowed while `On Trip` |
| 10 | Closing the last open maintenance record sets vehicle to `Available` (unless `Retired`) |
| 11 | All status transitions are wrapped in DB transactions |
| 12 | Status changes only through the events in [docs/STATUS-RULES.md](docs/STATUS-RULES.md) (generated from `backend/status-rules.js`); `npm run check:status` lists contradictions in existing data |
| 13 | A vehicle or driver with history is archived, not deleted; archived records can't be used until restored |
| 14 | Costs can be linked to a trip only for the same vehicle and once the trip is dispatched |

---

## Roles

Each role's sidebar shows only the pages it can use, and buttons for actions it can't take are hidden.
Every endpoint is restricted by role; the full endpoint × role matrix is in
[docs/PERMISSIONS.md](docs/PERMISSIONS.md). A refused request returns `403` with a message such as
*"A Driver can't add vehicles. Only Fleet Manager can."*

| Role               | Can use                                                                  |
|--------------------|--------------------------------------------------------------------------|
| FleetManager       | Everything, including the Team page, the Audit Log and approving requests |
| Driver             | Dashboard, vehicle list, trips (read only); can ask to cancel a trip     |
| SafetyOfficer      | Dashboard, vehicles (read), drivers (add/edit), maintenance; can ask to archive a driver |
| FinancialAnalyst   | Dashboard, vehicles and trips (read), fuel, expenses, reports and CSV    |

Every change anyone makes is in the audit log: who, when, and the old and new values.
