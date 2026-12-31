/**
 * Stage 1.1 + 1.2: the permission matrix matches the code, and every
 * endpoint × role cell returns 200/201 (allowed) or 403 (forbidden).
 */
const request = require('supertest');
const app     = require('../app');
const { ROLES, PERMISSIONS } = require('../permissions');
const { currentDoc, withMatrix, renderJson, currentJson } = require('../scripts/permissions-doc');
const { pool, resetDb, createUser, insertVehicle, routesInCode } = require('./helpers');
const CASES   = require('./cases');

afterAll(() => pool.end());

const PROTECTED = Object.keys(PERMISSIONS).filter(k => !PERMISSIONS[k].public);

describe('matrix matches the code (1.1 verification)', () => {
  test('every endpoint in the code appears in the matrix, and nothing extra', () => {
    const inCode = routesInCode().map(r => r.key).sort();
    expect(inCode).toEqual(Object.keys(PERMISSIONS).sort());
  });

  test('every protected route is guarded by permit() with its own matrix entry', () => {
    for (const { key, handlers } of routesInCode()) {
      const guards = handlers.filter(h => h.permissionKey).map(h => h.permissionKey);
      expect({ key, guards }).toEqual({ key, guards: PERMISSIONS[key].public ? [] : [key] });
    }
  });

  test('every protected endpoint has a test case', () => {
    expect(Object.keys(CASES).sort()).toEqual([...PROTECTED].sort());
  });

  test('docs/PERMISSIONS.md is up to date (npm run permissions:doc)', () => {
    const doc = currentDoc();
    expect(doc).toBe(withMatrix(doc));
  });

  test('frontend/src/generated/permissions.json is up to date (npm run permissions:doc)', () => {
    expect(currentJson()).toBe(renderJson());
  });
});

describe('every endpoint × role (1.2 verification)', () => {
  beforeEach(resetDb);

  const cells = PROTECTED.flatMap(key => ROLES.map(role => [key, role, PERMISSIONS[key].roles.includes(role)]));

  test.each(cells)('%s as %s → allowed: %s', async (key, role, allowed) => {
    const { token } = await createUser({ role });
    const { path, body } = await CASES[key](role);
    const method = key.split(' ')[0].toLowerCase();

    const res = await request(app)[method](path).set('Authorization', `Bearer ${token}`).send(body);

    if (allowed) {
      if (![200, 201].includes(res.status)) {
        throw new Error(`expected 200 or 201, got ${res.status}: ${JSON.stringify(res.body)}`);
      }
    } else {
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/can't .+\. Only .+ can\./);
    }
  });

  test('the 403 message names the role and the action', async () => {
    const { token } = await createUser({ role: 'Driver' });
    const res = await request(app).post('/api/vehicles').set('Authorization', `Bearer ${token}`)
      .send({ registration_number: 'X', name: 'X', type: 'X' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("A Driver can't add vehicles. Only Fleet Manager can.");
  });

  test('a forbidden request changes nothing', async () => {
    const { token } = await createUser({ role: 'FinancialAnalyst' });
    const v = await insertVehicle();
    await request(app).delete(`/api/vehicles/${v.id}`).set('Authorization', `Bearer ${token}`);
    const [[row]] = await pool.execute('SELECT id FROM vehicles WHERE id = ?', [v.id]);
    expect(row).toBeDefined();
  });
});
