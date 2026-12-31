# Stage 4 checklist — User management, audit log, requests and approvals

Week 7 (31 Dec 2026): steps 4.1 and 4.2, plus 4.3 from the portfolio re-plan.
Checked against the code in this repository (local run; CI runs the same suites on every pull request).
This is a portfolio project, so the "pilot fleet manager" in the validation column is played by the developer
on the reference dataset.

## Gate to Stage 5

**Stage 4 gate: passed** (31 Dec 2026).

| Gate item | Status | Evidence |
|-----------|--------|----------|
| Pilot fleet's own users invited and working | ✅ Done (simulated) | In the running app the Fleet Manager invited *Meena Iyer* as a Driver from the Team page. She opened the link, set a password, landed on her dashboard with the Driver menu, and sent a request from the Trips page. `backend/tests/team.test.js` covers the same path |
| Audit entry for every write, checked by test | ✅ Done | `backend/tests/audit.test.js` runs every protected write route (30) and the CSV export once and checks each leaves an entry naming who did it. A test also checks that the list of audited routes equals the list of write routes in the permission matrix, and `permissions.js` refuses to start if a write route has no audit entry. All 634 backend tests pass |

## Steps

| Step | Verified (built right) | Validated (right thing) |
|------|------------------------|-------------------------|
| 4.1 Invite, assign, deactivate | ✅ Migration `004_team_audit_requests.sql` adds `users.active`, `deactivated_at`, `invited_by` and the `invites` table. `POST /api/invites` returns a one-time token; only its SHA-256 is stored. The link works once, expires after 7 days (`INVITE_DAYS`) and can be revoked; used, expired and revoked links each get their own message (`410`). Accepting creates the user with the invited role and signs them in. `PUT /api/users/:id` changes a role and `POST /api/users/:id/deactivate` / `activate` switch access. Auth now reads the user from the database on every request, so **a deactivated user's token is refused at once** and a role change applies on the next click. You can't change your own account, so an active Fleet Manager always remains. In the live demo the four shared demo accounts can't be changed. 17 tests in `team.test.js` | ✅ In the app, as the Fleet Manager: invited a Driver, copied the link, and the invitee joined without help. Deactivating her signed her out on her next click; the login page said *"This account has been deactivated. Ask your fleet manager if you need access again."* Role changes are a dropdown per person on the Team page |
| 4.2 Audit log | ✅ Migration 004 adds `audit_log`: who (id, name and role copied), action, record, a one-line summary, and old and new values (only the changed fields for an edit). `permit()` adds the audit middleware to every audited route, so a new write route can't skip it. Refused changes (4xx) leave no entry. Password hashes and invite tokens are never copied in. The CSV export is logged too. `GET /api/audit` (Fleet Manager) filters by record, person and text, newest first, with paging. **There is no route that edits or deletes an entry**, and a test checks that. 43 tests in `audit.test.js` (31 of them one per audited route) | ✅ On the Audit Log page, three sample questions each took seconds. *Who archived Suresh Babu?* Search "Suresh": the Reference Fleet Manager, approving request #2, at 6:46 pm. *Who deactivated Meena?* The first entry, with active yes → no and the time. *Why was trip #19 cancelled?* The Fleet Manager cancelled it when approving request #1, with the note "OK, moved to January." |
| 4.3 Requests and approvals | ✅ `requests` table, `routes/requests.js`. A Safety Officer may ask to archive a driver and a Driver may ask to cancel a trip. Fleet Manager and Financial Analyst can't ask (403). Only the Fleet Manager approves or rejects. Approving runs the same function as the Fleet Manager's own button (`services/actions.js`) in the same transaction. If the rules don't allow it yet, the request stays Pending with *"Can't approve yet: …"*. One pending request per record; nobody decides twice. The request, the decision and the action itself are three audit entries. 18 tests in `requests.test.js`, including one per role | ✅ The reference dataset starts with two pending requests. On the Fleet Manager's dashboard, approving Suresh's archive first was refused (he is on draft trip #19). Approving the trip cancellation, then the archive, worked, and the KPI cards updated. Requesters see each request's outcome, who decided and the note on their own dashboard |

## Decisions (confirmed 31 Dec 2026)

1. **Invite links are sent by you, not by email.** The app shows the link once, to copy into an email or
   WhatsApp. Sending email needs a mail service and its keys; it can be added later.
2. **Invites last 7 days** (`INVITE_DAYS` in `backend/.env`).
3. **The audit entry is written just after the change is saved**, before the response goes out. Approving a
   request writes its action entry inside the same transaction. If writing an entry ever fails, the change
   stands and the error is logged.
4. **Sign-ins are not logged**, only changes and report exports.
5. **A Driver can ask to cancel any trip.** Users aren't linked to driver records yet; that comes with the
   driver phone view (week 9), after which a Driver will see and ask about only their own trips.
6. **Each request checks the user in the database**, one extra small query, so deactivation and role changes
   take effect at once instead of when the 24-hour token runs out.

## Needs you

1. After deploying, run `npm run db:setup` against the hosted database (migration 004), then the demo reset
   workflow, as in [DEPLOY.md](DEPLOY.md).
