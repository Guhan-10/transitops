const request = require('supertest');
const app     = require('../app');
const { pool, resetDb, createUser } = require('./helpers');
const { createUser: createAccount } = require('../scripts/create-user');

beforeEach(resetDb);
afterAll(() => pool.end());

describe('POST /api/auth/login', () => {
  test('returns a token and the user for valid credentials', async () => {
    const { user, password } = await createUser({ role: 'FleetManager' });
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toEqual({ id: user.id, name: user.name, email: user.email, role: 'FleetManager' });
  });

  test('rejects a wrong password with 401', async () => {
    const { user } = await createUser();
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password: 'nope' });
    expect(res.status).toBe(401);
  });

  test('rejects an unknown email with 401', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'ghost@test.local', password: 'x' });
    expect(res.status).toBe(401);
  });

  test('requires email and password', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
  });
});

describe('protected routes', () => {
  test('reject requests without a token', async () => {
    const res = await request(app).get('/api/vehicles');
    expect(res.status).toBe(401);
  });

  test('reject an invalid token', async () => {
    const res = await request(app).get('/api/vehicles').set('Authorization', 'Bearer not-a-jwt');
    expect(res.status).toBe(401);
  });

  test('accept a valid token', async () => {
    const { token } = await createUser();
    const res = await request(app).get('/api/vehicles').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });
});

describe('public sign-up is closed (1.3)', () => {
  test.each(['FleetManager', 'Driver', 'SafetyOfficer', 'FinancialAnalyst', undefined])(
    'sign-up with role %s is refused and creates no account',
    async role => {
      const res = await request(app).post('/api/auth/signup')
        .send({ name: 'Outsider', email: 'outsider@test.local', password: 'password123', role });
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/sign-up is closed/i);
      expect(res.body.token).toBeUndefined();

      const [[{ n }]] = await pool.execute('SELECT COUNT(*) AS n FROM users');
      expect(n).toBe(0);
    }
  );
});

describe('create-user setup command (1.3)', () => {
  const valid = { name: 'Asha Rao', email: 'Asha@Fleet.in', password: 'longenough1', role: 'FleetManager' };

  test('creates the first Fleet Manager, who can then sign in', async () => {
    const user = await createAccount(valid);
    expect(user).toMatchObject({ name: 'Asha Rao', email: 'asha@fleet.in', role: 'FleetManager' });

    const res = await request(app).post('/api/auth/login').send({ email: 'asha@fleet.in', password: 'longenough1' });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('FleetManager');
  });

  test.each([
    [{ role: 'Admin' },          /Role must be one of/],
    [{ password: 'short' },      /at least 8 characters/],
    [{ email: 'not-an-email' },  /valid email/],
    [{ name: '  ' },             /Name is required/],
  ])('rejects %o', async (override, message) => {
    await expect(createAccount({ ...valid, ...override })).rejects.toThrow(message);
  });

  test('rejects a duplicate email', async () => {
    await createAccount(valid);
    await expect(createAccount({ ...valid, role: 'Driver' })).rejects.toThrow(/already exists/);
  });
});
