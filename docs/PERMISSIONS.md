# Permission matrix (Stage 1.1)

Who can call each API endpoint. The source of truth is
[`backend/permissions.js`](../backend/permissions.js); the table below is generated from it
with `npm run permissions:doc` (run in `backend/`), and a test fails if the two drift apart.

Every protected route is guarded by `permit('<METHOD path>')`, which calls `requireRole` with
the roles listed here. A refused request gets **403** with a message naming the role and the
action, e.g. *"A Driver can't add vehicles. Only Fleet Manager can."*

<!-- BEGIN GENERATED MATRIX -->
| Endpoint | Fleet Manager | Driver | Safety Officer | Financial Analyst | Action |
|---|:---:|:---:|:---:|:---:|---|
| `GET /api/health` | public | public | public | public | check API health |
| `POST /api/auth/login` | public | public | public | public | sign in |
| `POST /api/auth/signup` | public | public | public | public | sign up (closed: always refused) |
| `POST /api/auth/invite-info` | public | public | public | public | look up an invite link before accepting it |
| `POST /api/auth/accept-invite` | public | public | public | public | accept an invite and set a password |
| `GET /api/demo` | public | public | public | public | see whether the live demo is on |
| `POST /api/demo/login` | public | public | public | public | sign in to the live demo as a role (DEMO_MODE only) |
| `POST /api/demo/reset` | public | public | public | public | reload the demo data (DEMO_MODE + DEMO_RESET_TOKEN only) |
| `GET /api/vehicles` | ✅ | ✅ | ✅ | ✅ | view vehicles |
| `GET /api/vehicles/:id` | ✅ | ✅ | ✅ | ✅ | view a vehicle |
| `POST /api/vehicles` | ✅ | — | — | — | add vehicles |
| `PUT /api/vehicles/:id` | ✅ | — | — | — | edit vehicles |
| `DELETE /api/vehicles/:id` | ✅ | — | — | — | delete or archive vehicles |
| `POST /api/vehicles/:id/status` | ✅ | — | — | — | retire or reinstate vehicles |
| `POST /api/vehicles/:id/restore` | ✅ | — | — | — | restore archived vehicles |
| `GET /api/drivers` | ✅ | — | ✅ | — | view drivers |
| `GET /api/drivers/:id` | ✅ | — | ✅ | — | view a driver |
| `POST /api/drivers` | ✅ | — | ✅ | — | add drivers |
| `PUT /api/drivers/:id` | ✅ | — | ✅ | — | edit drivers |
| `DELETE /api/drivers/:id` | ✅ | — | — | — | delete or archive drivers |
| `POST /api/drivers/:id/status` | ✅ | — | ✅ | — | change a driver's duty status |
| `POST /api/drivers/:id/restore` | ✅ | — | — | — | restore archived drivers |
| `GET /api/trips` | ✅ | ✅ | — | ✅ | view trips |
| `GET /api/trips/:id` | ✅ | ✅ | — | ✅ | view a trip |
| `POST /api/trips` | ✅ | — | — | — | create trips |
| `PUT /api/trips/:id` | ✅ | — | — | — | edit draft trips |
| `DELETE /api/trips/:id` | ✅ | — | — | — | delete draft trips |
| `POST /api/trips/:id/dispatch` | ✅ | — | — | — | dispatch trips |
| `POST /api/trips/:id/complete` | ✅ | — | — | — | complete trips |
| `POST /api/trips/:id/cancel` | ✅ | — | — | — | cancel trips |
| `GET /api/maintenance` | ✅ | — | ✅ | — | view maintenance records |
| `POST /api/maintenance` | ✅ | — | ✅ | — | open maintenance records |
| `POST /api/maintenance/:id/close` | ✅ | — | ✅ | — | close maintenance records |
| `GET /api/fuel-logs` | ✅ | — | — | ✅ | view fuel logs |
| `POST /api/fuel-logs` | ✅ | — | — | ✅ | add fuel logs |
| `DELETE /api/fuel-logs/:id` | ✅ | — | — | ✅ | delete fuel logs |
| `GET /api/expenses` | ✅ | — | — | ✅ | view expenses |
| `POST /api/expenses` | ✅ | — | — | ✅ | add expenses |
| `DELETE /api/expenses/:id` | ✅ | — | — | ✅ | delete expenses |
| `GET /api/reports/dashboard` | ✅ | ✅ | ✅ | ✅ | view the dashboard |
| `GET /api/reports/summary` | ✅ | — | — | ✅ | view cost reports |
| `GET /api/reports/csv` | ✅ | — | — | ✅ | export cost reports |
| `GET /api/reports/trips` | ✅ | — | — | ✅ | view trip profit reports |
| `GET /api/users` | ✅ | — | — | — | view the team |
| `PUT /api/users/:id` | ✅ | — | — | — | change users' roles |
| `POST /api/users/:id/deactivate` | ✅ | — | — | — | deactivate users |
| `POST /api/users/:id/activate` | ✅ | — | — | — | reactivate users |
| `GET /api/invites` | ✅ | — | — | — | view invites |
| `POST /api/invites` | ✅ | — | — | — | invite users |
| `POST /api/invites/:id/revoke` | ✅ | — | — | — | revoke invites |
| `GET /api/audit` | ✅ | — | — | — | view the audit log |
| `GET /api/requests` | ✅ | ✅ | ✅ | — | view requests |
| `POST /api/requests` | — | ✅ | ✅ | — | make requests |
| `POST /api/requests/:id/approve` | ✅ | — | — | — | approve requests |
| `POST /api/requests/:id/reject` | ✅ | — | — | — | reject requests |
<!-- END GENERATED MATRIX -->

## Why each role has what it has

| Role | Job | Can use |
|------|-----|---------|
| **Fleet Manager** | Runs the fleet | Everything |
| **Driver** | Drives assigned trips | Dashboard, vehicle list, trips (read only) |
| **Safety Officer** | Driver records and vehicle upkeep | Dashboard, vehicles (read), drivers (add/edit), maintenance |
| **Financial Analyst** | Costs and reports | Dashboard, vehicles and trips (read), fuel, expenses, cost reports and CSV |

How the lines were drawn:

- **Everyone sees the dashboard and the vehicle list.** Everyone lands on the dashboard after
  signing in, and it shows KPI counts and the vehicle list.
- **Only the Fleet Manager changes vehicles or runs trips** (create, dispatch, complete, cancel).
  These change vehicle and driver status, so one person owns them.
- **Deleting a driver is Fleet Manager only.** A Safety Officer can add and edit driver
  records (including suspending a driver) but not remove them.
- **Driver personal data** (licence numbers, phone) is visible only to Fleet Manager and Safety Officer.
- **The Financial Analyst can read trips** because fuel logs are linked to completed trips,
  and revenue comes from trips.
- **Public sign-up is closed** (Stage 1.3). Accounts are created with `npm run create-user`;
  invites replace this in Stage 4.

## Decisions to confirm with a fleet manager (validation)

These were judgement calls. Change them in `backend/permissions.js` if the pilot fleet works differently.

1. **Drivers can't complete their own trips yet.** Only the Fleet Manager records final odometer
   and fuel. The driver phone view (Stage 6.3) is planned to change this.
2. **Drivers see all trips, not only their own.** User accounts aren't linked to driver records
   yet; Stage 6.3 limits drivers to their own trips.
3. **Safety Officers can't see trips.** Add `GET /api/trips` for them if they review trip history.
4. **Financial Analysts can delete fuel logs and expenses.** Remove `DELETE` for them if only the
   Fleet Manager should delete money records. The audit log (Stage 4.2) will record who deletes.
5. **Financial Analysts can't see maintenance records** directly; maintenance costs reach them
   through the cost reports.
