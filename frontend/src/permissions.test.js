import { describe, expect, test } from 'vitest';
import MATRIX from './generated/permissions.json';
import { PAGES, ROLE_LABELS, can, canRequest, roleLabel, visiblePages } from './permissions';

const labels = role => visiblePages(role).map(p => p.label);

describe('sidebar per role (Stage 1.5)', () => {
  test('Fleet Manager sees every page', () => {
    expect(labels('FleetManager')).toEqual(PAGES.map(p => p.label));
  });

  test('Driver sees dashboard, vehicles and trips', () => {
    expect(labels('Driver')).toEqual(['Dashboard', 'Vehicles', 'Trips']);
  });

  test('Safety Officer sees dashboard, vehicles, drivers and maintenance', () => {
    expect(labels('SafetyOfficer')).toEqual(['Dashboard', 'Vehicles', 'Drivers', 'Maintenance']);
  });

  test('Financial Analyst sees dashboard, vehicles, trips, fuel & expenses and reports', () => {
    expect(labels('FinancialAnalyst')).toEqual(['Dashboard', 'Vehicles', 'Trips', 'Fuel & Expenses', 'Reports']);
  });

  test('every role can open the dashboard, where sign-in lands', () => {
    for (const role of ['FleetManager', 'Driver', 'SafetyOfficer', 'FinancialAnalyst']) {
      expect(labels(role)).toContain('Dashboard');
    }
  });
});

describe('permission keys', () => {
  test('every endpoint a page needs exists in the backend matrix', () => {
    for (const page of PAGES) {
      for (const key of page.needs) expect(Object.keys(MATRIX)).toContain(key);
    }
  });

  test('an unknown key is a programming error, not a silent "no"', () => {
    expect(() => can('FleetManager', 'GET /api/nope')).toThrow(/Unknown permission/);
  });

  test('buttons follow the matrix: only the Fleet Manager adds vehicles', () => {
    expect(can('FleetManager', 'POST /api/vehicles')).toBe(true);
    expect(can('Driver', 'POST /api/vehicles')).toBe(false);
  });
});

describe('role labels', () => {
  test('every role in the matrix has a readable label', () => {
    const roles = new Set(Object.values(MATRIX).flat());
    for (const role of roles) expect(ROLE_LABELS[role]).toMatch(/^[A-Z][a-z]+( [A-Z][a-z]+)?$/);
    expect(roleLabel('FinancialAnalyst')).toBe('Financial Analyst');
    expect(roleLabel('Someone')).toBe('Someone');
  });
});

describe('Stage 4 pages and requests', () => {
  test('only the Fleet Manager sees Team and Audit Log', () => {
    for (const role of ['Driver', 'SafetyOfficer', 'FinancialAnalyst']) {
      expect(labels(role)).not.toContain('Team');
      expect(labels(role)).not.toContain('Audit Log');
    }
    expect(labels('FleetManager')).toEqual(expect.arrayContaining(['Team', 'Audit Log']));
  });

  test('a Driver asks to cancel trips, a Safety Officer to archive drivers; nobody else asks', () => {
    expect(canRequest('Driver', 'cancel_trip')).toBe(true);
    expect(canRequest('Driver', 'archive_driver')).toBe(false);
    expect(canRequest('SafetyOfficer', 'archive_driver')).toBe(true);
    expect(canRequest('SafetyOfficer', 'cancel_trip')).toBe(false);
    for (const role of ['FleetManager', 'FinancialAnalyst']) {
      expect(canRequest(role, 'cancel_trip') || canRequest(role, 'archive_driver')).toBe(false);
    }
  });
});
