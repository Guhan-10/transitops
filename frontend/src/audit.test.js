import { describe, expect, test } from 'vitest';
import { changeLines } from './audit';

describe('audit change lines', () => {
  test('an update shows each changed field, old → new', () => {
    expect(changeLines({ status: 'Available' }, { status: 'Retired' })).toEqual(['status: Available → Retired']);
    const [line] = changeLines({ archived_at: null }, { archived_at: '2026-12-31T10:00:00.000Z' });
    expect(line).toMatch(/^archived_at: — → \d{1,2} Dec 2026, /); // local time, not the raw UTC string
    expect(changeLines({ active: 1 }, { active: 0 })).toEqual(['active: yes → no']);
  });

  test('a create or delete shows the record without ids, timestamps or empty fields', () => {
    expect(changeLines(null, { id: 4, name: 'Van', region: null, created_at: 'x', odometer: 0 })).toEqual(['name: Van', 'odometer: 0']);
    expect(changeLines({ id: 2, email: 'a@b.c' }, null)).toEqual(['email: a@b.c']);
  });

  test('an export shows its filters; nothing to show is an empty list', () => {
    expect(changeLines(null, { query: { view: 'trips' } })).toEqual(['filters: {"view":"trips"}']);
    expect(changeLines(null, null)).toEqual([]);
  });
});
