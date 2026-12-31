/**
 * Stage 4.3: requests and approvals.
 * Verification: Safety Officer and Driver can only request; only the Fleet Manager approves or
 * rejects; every request and decision is in the audit log; a test per role.
 */
const request = require('supertest');
const app     = require('../app');
const { pool, resetDb, createUser, insertDriver, insertTrip, insertRequest, getRow } = require('./helpers');

let fm, driver, so, fa;
beforeEach(async () => {
  await resetDb();
  [fm, driver, so, fa] = await Promise.all(['FleetManager', 'Driver', 'SafetyOfficer', 'FinancialAnalyst'].map(role => createUser({ role })));
});
afterAll(() => pool.end());

const as = who => ({ Authorization: `Bearer ${who.token}` });
const ask = (who, body) => request(app).post('/api/requests').set(as(who)).send(body);
const decide = (who, id, verdict, note) => request(app).post(`/api/requests/${id}/${verdict}`).set(as(who)).send(note ? { note } : {});
const audit = async () => (await pool.query('SELECT action, user_id, entity, entity_id, summary FROM audit_log ORDER BY id'))[0];

describe('who may ask (a test per role)', () => {
  test('Driver: may ask to cancel a trip, not to archive a driver', async () => {
    const trip = await insertTrip();
    const ok = await ask(driver, { type: 'cancel_trip', target_id: trip.id, reason: 'Load postponed' });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ status: 'Pending', requested_by_name: driver.user.name, target_label: expect.stringContaining(`Trip #${trip.id}`) });

    const no = await ask(driver, { type: 'archive_driver', target_id: (await insertDriver()).id, reason: 'x' });
    expect(no.status).toBe(403);
    expect(no.body.error).toBe("A Driver can't ask to archive a driver. Only Safety Officer can.");
  });

  test('Safety Officer: may ask to archive a driver, not to cancel a trip', async () => {
    const d = await insertDriver({ name: 'Suresh' });
    const ok = await ask(so, { type: 'archive_driver', target_id: d.id, reason: 'Left the company' });
    expect(ok.status).toBe(201);
    expect(ok.body.target_label).toBe('Suresh');

    const no = await ask(so, { type: 'cancel_trip', target_id: (await insertTrip()).id, reason: 'x' });
    expect(no.status).toBe(403);
  });

  test.each([['Fleet Manager', () => fm], ['Financial Analyst', () => fa]])('%s: may not make requests', async (_label, who) => {
    const res = await ask(who(), { type: 'cancel_trip', target_id: (await insertTrip()).id, reason: 'x' });
    expect(res.status).toBe(403);
  });

  test.each([['Driver', () => driver], ['Safety Officer', () => so], ['Financial Analyst', () => fa]])(
    '%s: may not approve or reject', async (_label, who) => {
      const { id } = await insertRequest();
      expect((await decide(who(), id, 'approve')).status).toBe(403);
      expect((await decide(who(), id, 'reject')).status).toBe(403);
      expect((await getRow('requests', id)).status).toBe('Pending');
    });
});

describe('asking', () => {
  test('one pending request per record', async () => {
    const trip = await insertTrip();
    await ask(driver, { type: 'cancel_trip', target_id: trip.id, reason: 'a' });
    const again = await ask(driver, { type: 'cancel_trip', target_id: trip.id, reason: 'b' });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already waiting/);
  });

  test("can't ask for what can't happen", async () => {
    const done = await insertTrip({ status: 'Completed' });
    expect((await ask(driver, { type: 'cancel_trip', target_id: done.id, reason: 'x' })).status).toBe(409);
    expect((await ask(driver, { type: 'cancel_trip', target_id: 99999, reason: 'x' })).status).toBe(400);
    const d = await insertDriver();
    await pool.query('UPDATE drivers SET archived_at = NOW() WHERE id = ?', [d.id]);
    expect((await ask(so, { type: 'archive_driver', target_id: d.id, reason: 'x' })).status).toBe(409);
  });

  test('a reason is required', async () => {
    const res = await ask(driver, { type: 'cancel_trip', target_id: (await insertTrip()).id, reason: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Reason: is required.');
  });
});

describe('deciding (Fleet Manager only)', () => {
  test('approving a trip cancellation cancels it and frees the vehicle and driver', async () => {
    const trip = await insertTrip({ status: 'Dispatched' });
    const { body: req } = await ask(driver, { type: 'cancel_trip', target_id: trip.id, reason: 'Breakdown' });

    const res = await decide(fm, req.id, 'approve', 'Agreed');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'Approved', decided_by_name: fm.user.name, decision_note: 'Agreed', target_status: 'Cancelled' });
    expect((await getRow('trips', trip.id)).status).toBe('Cancelled');
    expect((await getRow('vehicles', trip.vehicle.id)).status).toBe('Available');
    expect((await getRow('drivers', trip.driver.id)).status).toBe('Available');
  });

  test('approving a driver archive archives them (same rules as the button)', async () => {
    const d = await insertDriver({ name: 'Leaver' });
    await insertTrip({ status: 'Cancelled', driver: d });
    const { body: req } = await ask(so, { type: 'archive_driver', target_id: d.id, reason: 'Left' });
    const res = await decide(fm, req.id, 'approve');
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/archived, not deleted/);
    expect((await getRow('drivers', d.id)).archived_at).not.toBeNull();
  });

  test("an approval the rules don't allow yet is refused and the request stays pending", async () => {
    const d = await insertDriver({ name: 'Busy', status: 'On Trip' });
    const { body: req } = await ask(so, { type: 'archive_driver', target_id: d.id, reason: 'Left' });
    const res = await decide(fm, req.id, 'approve');
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("Can't approve yet: This driver is On Trip. Complete or cancel their trip first.");
    expect((await getRow('requests', req.id)).status).toBe('Pending');
    expect((await getRow('drivers', d.id)).archived_at).toBeNull();
  });

  test('rejecting changes nothing but the request', async () => {
    const trip = await insertTrip();
    const { body: req } = await ask(driver, { type: 'cancel_trip', target_id: trip.id, reason: 'x' });
    const res = await decide(fm, req.id, 'reject', 'Customer confirmed');
    expect(res.body).toMatchObject({ status: 'Rejected', decision_note: 'Customer confirmed' });
    expect((await getRow('trips', trip.id)).status).toBe('Draft');
  });

  test('nobody decides twice', async () => {
    const { id } = await insertRequest();
    expect((await decide(fm, id, 'reject')).status).toBe(200);
    const again = await decide(fm, id, 'approve');
    expect(again.status).toBe(409);
    expect(again.body.error).toBe(`Request #${id} was already rejected.`);
  });
});

describe('who sees what', () => {
  test('the Fleet Manager sees every request, pending first; a requester sees only their own, with the outcome', async () => {
    const mine = (await ask(driver, { type: 'cancel_trip', target_id: (await insertTrip()).id, reason: 'mine' })).body;
    const theirs = (await ask(so, { type: 'archive_driver', target_id: (await insertDriver()).id, reason: 'theirs' })).body;
    await decide(fm, mine.id, 'reject', 'Not now');

    const all = (await request(app).get('/api/requests').set(as(fm))).body;
    expect(all.map(r => r.id)).toEqual([theirs.id, mine.id]);
    expect((await request(app).get('/api/requests?status=Pending').set(as(fm))).body.map(r => r.id)).toEqual([theirs.id]);

    const own = (await request(app).get('/api/requests').set(as(driver))).body;
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ id: mine.id, status: 'Rejected', decision_note: 'Not now', decided_by_name: fm.user.name });
  });
});

describe('audit trail', () => {
  test('the request, the decision and the action itself are all in the audit log', async () => {
    const trip = await insertTrip();
    const { body: req } = await ask(driver, { type: 'cancel_trip', target_id: trip.id, reason: 'x' });
    await decide(fm, req.id, 'approve');

    const log = await audit();
    expect(log.map(e => [e.action, e.user_id])).toEqual([
      ['request.create', driver.user.id],
      ['trip.cancel', fm.user.id],
      ['request.approve', fm.user.id],
    ]);
    expect(log[1].summary).toBe(`FleetManager User cancelled trip #${trip.id} (Bengaluru → Mysuru) (approving request #${req.id})`);
    expect(log[2].summary).toContain('(Pending → Approved)');
  });

  test('a refused approval leaves no trace in the log', async () => {
    const d = await insertDriver({ status: 'On Trip' });
    const { body: req } = await ask(so, { type: 'archive_driver', target_id: d.id, reason: 'x' });
    await decide(fm, req.id, 'approve');
    expect((await audit()).map(e => e.action)).toEqual(['request.create']);
  });
});
