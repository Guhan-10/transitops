import { describe, expect, test } from 'vitest';
import { statusActions, EXPENSE_TYPES } from './rules';

describe('status buttons come from the backend rules', () => {
  test('a vehicle that is Available can be retired, nothing else', () => {
    expect(statusActions('vehicle', 'Available')).toEqual([expect.objectContaining({ label: 'Retire', send: 'Retired' })]);
  });

  test('a vehicle On Trip has no buttons', () => {
    expect(statusActions('vehicle', 'On Trip')).toEqual([]);
  });

  test('reinstating sends Available', () => {
    expect(statusActions('vehicle', 'Retired').map(a => [a.label, a.send])).toEqual([['Reinstate', 'Available']]);
    expect(statusActions('driver', 'Suspended').map(a => [a.label, a.send])).toEqual([['Reinstate', 'Available']]);
  });

  test('an Available driver can go Off Duty or be suspended', () => {
    expect(statusActions('driver', 'Available').map(a => a.label)).toEqual(['Mark Off Duty', 'Suspend']);
  });

  test('expense types include the trip costs', () => {
    expect(EXPENSE_TYPES).toEqual(expect.arrayContaining(['Toll', 'Driver food', 'Lodging / freshen-up', 'On-road repair']));
  });
});
