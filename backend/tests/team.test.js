/**
 * Stage 4.1: invite, assign, deactivate.
 * Verification: an invite link works once and expires; a deactivated user's token is refused at once.
 */
const request = require('supertest');
const app     = require('../app');
const { pool, resetDb, createUser, insertInvite, getRow } = require('./helpers');

let manager;
let auth;
beforeEach(async () => {
  await resetDb();
  manager = await createUser({ role: 'FleetManager' });
  auth = { Authorization: `Bearer ${manager.token}` };
});
afterAll(() => pool.end());

const as = token => ({ Authorization: `Bearer ${token}` });
const invite = body => request(app).post('/api/invites').set(auth).send(body);
const accept = body => request(app).post('/api/auth/accept-invite').send(body);
const info   = token => request(app).post('/api/auth/invite-info').send({ token });

describe('invites', () => {
  test('a Fleet Manager invites someone; the token comes back once and only its hash is stored', async () => {
    const res = await invite({ name: 'Priya Nair', email: 'Priya@Fleet.test', role: 'SafetyOfficer' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: 'priya@fleet.test', role: 'SafetyOfficer', status: 'Pending', invited_by_name: manager.user.name });
    expect(res.body.token).toMatch(/^[\w-]{40,}$/);

    const row = await getRow('invites', res.body.id);
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(res.body.token);

    // Expires in 7 days.
    const days = (new Date(row.expires_at) - new Date(row.created_at)) / 86_400_000;
    expect(days).toBeCloseTo(7, 1);

    const list = await request(app).get('/api/invites').set(auth);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].token).toBeUndefined();
    expect(list.body[0].token_hash).toBeUndefined();
  });

  test('the invite page shows who invited you and as what', async () => {
    const { token } = await insertInvite({ by: manager.user, role: 'FinancialAnalyst' });
    const res = await info(token);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: 'FinancialAnalyst', invited_by_name: manager.user.name });
  });

  test('accepting creates the account with the invited role and signs them in', async () => {
    const { token, email } = await insertInvite({ by: manager.user, role: 'Driver' });
    const res = await accept({ token, name: 'Ravi K', password: 'a-good-password' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ name: 'Ravi K', email, role: 'Driver' });

    const trips = await request(app).get('/api/trips').set(as(res.body.token));
    expect(trips.status).toBe(200);
    const login = await request(app).post('/api/auth/login').send({ email, password: 'a-good-password' });
    expect(login.status).toBe(200);

    const [[user]] = await pool.query('SELECT invited_by FROM users WHERE email = ?', [email]);
    expect(user.invited_by).toBe(manager.user.id);
  });

  test('the link works once', async () => {
    const { token } = await insertInvite({ by: manager.user });
    expect((await accept({ token, name: 'First', password: 'password-1' })).status).toBe(201);
    const again = await accept({ token, name: 'Second', password: 'password-2' });
    expect(again.status).toBe(410);
    expect(again.body.error).toMatch(/already been used/);
    expect((await info(token)).status).toBe(410);
  });

  test.each([
    ['Expired', /expired/],
    ['Revoked', /cancelled/],
  ])('a %s link is refused with a clear message', async (state, message) => {
    const { token, email } = await insertInvite({ by: manager.user, state });
    const res = await accept({ token, name: 'Late', password: 'password-1' });
    expect(res.status).toBe(410);
    expect(res.body.error).toMatch(message);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM users WHERE email = ?', [email]);
    expect(n).toBe(0);
  });

  test('a made-up token is a 404, a short password a 400', async () => {
    expect((await info('not-a-real-token')).status).toBe(404);
    const { token } = await insertInvite({ by: manager.user });
    const res = await accept({ token, name: 'Shorty', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Password: must be at least 8 characters.');
  });

  test("can't invite someone who already has an account, or invite them twice", async () => {
    const taken = await invite({ name: 'Me', email: manager.user.email, role: 'Driver' });
    expect(taken.status).toBe(409);
    expect(taken.body.error).toMatch(/already has an account/);

    expect((await invite({ name: 'A', email: 'a@fleet.test', role: 'Driver' })).status).toBe(201);
    const twice = await invite({ name: 'A', email: 'a@fleet.test', role: 'Driver' });
    expect(twice.status).toBe(409);
    expect(twice.body.error).toMatch(/pending invite/);
  });

  test('a revoked invite frees the email for a new one; a used one can\'t be revoked', async () => {
    const first = await invite({ name: 'A', email: 'a@fleet.test', role: 'Driver' });
    const revoke = await request(app).post(`/api/invites/${first.body.id}/revoke`).set(auth);
    expect(revoke.status).toBe(200);
    expect(revoke.body.status).toBe('Revoked');
    expect((await info(first.body.token)).status).toBe(410);
    expect((await invite({ name: 'A', email: 'a@fleet.test', role: 'Driver' })).status).toBe(201);

    const used = await insertInvite({ by: manager.user, state: 'Accepted' });
    const res = await request(app).post(`/api/invites/${used.id}/revoke`).set(auth);
    expect(res.status).toBe(409);
  });
});

describe('roles and deactivation', () => {
  test('the team list shows everyone without password hashes', async () => {
    await createUser({ role: 'Driver' });
    const res = await request(app).get('/api/users').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toMatchObject({ active: true });
    expect(JSON.stringify(res.body)).not.toMatch(/password/);
  });

  test("a role change applies to the user's very next request, with the token they already have", async () => {
    const driver = await createUser({ role: 'Driver' });
    expect((await request(app).get('/api/drivers').set(as(driver.token))).status).toBe(403);

    const res = await request(app).put(`/api/users/${driver.user.id}`).set(auth).send({ role: 'SafetyOfficer' });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('SafetyOfficer');
    expect((await request(app).get('/api/drivers').set(as(driver.token))).status).toBe(200);
  });

  test("a deactivated user's token is refused at once, and they can't sign in", async () => {
    const analyst = await createUser({ role: 'FinancialAnalyst' });
    expect((await request(app).get('/api/expenses').set(as(analyst.token))).status).toBe(200);

    const res = await request(app).post(`/api/users/${analyst.user.id}/deactivate`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body.active).toBe(false);

    const refused = await request(app).get('/api/expenses').set(as(analyst.token));
    expect(refused.status).toBe(401);
    expect(refused.body.error).toMatch(/deactivated/);

    const login = await request(app).post('/api/auth/login').send({ email: analyst.user.email, password: analyst.password });
    expect(login.status).toBe(403);
    expect(login.body.error).toMatch(/deactivated/);

    // Reactivated: the same token works again.
    expect((await request(app).post(`/api/users/${analyst.user.id}/activate`).set(auth)).status).toBe(200);
    expect((await request(app).get('/api/expenses').set(as(analyst.token))).status).toBe(200);
  });

  test('a wrong password on a deactivated account still says "invalid", not "deactivated"', async () => {
    const analyst = await createUser({ role: 'FinancialAnalyst' });
    await pool.query('UPDATE users SET active = 0 WHERE id = ?', [analyst.user.id]);
    const res = await request(app).post('/api/auth/login').send({ email: analyst.user.email, password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Invalid email or password');
  });

  test("you can't change or deactivate your own account", async () => {
    const role = await request(app).put(`/api/users/${manager.user.id}`).set(auth).send({ role: 'Driver' });
    expect(role.status).toBe(409);
    const off = await request(app).post(`/api/users/${manager.user.id}/deactivate`).set(auth);
    expect(off.status).toBe(409);
    expect(off.body.error).toMatch(/your own account/);
  });

  test('a Fleet Manager can demote another Fleet Manager (the one acting stays, so one always remains)', async () => {
    const other = await createUser({ role: 'FleetManager', email: 'second@test.local' });
    const res = await request(app).put(`/api/users/${other.user.id}`).set(auth).send({ role: 'Driver' });
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/users').set(as(other.token))).status).toBe(403);
  });

  test('changing a role to the one they already have is a 409', async () => {
    const driver = await createUser({ role: 'Driver' });
    const res = await request(app).put(`/api/users/${driver.user.id}`).set(auth).send({ role: 'Driver' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Driver User is already a Driver.');
  });

  test('in the live demo the shared demo accounts are protected', async () => {
    const saved = process.env.DEMO_MODE;
    process.env.DEMO_MODE = 'true';
    try {
      const demoDriver = await createUser({ role: 'Driver', email: 'driver@reference.test' });
      const res = await request(app).post(`/api/users/${demoDriver.user.id}/deactivate`).set(auth);
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/demo accounts/);
    } finally {
      if (saved === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = saved;
    }
  });
});
