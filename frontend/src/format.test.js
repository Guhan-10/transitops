import { describe, expect, test } from 'vitest';
import { rupees, km, fixed2, percent, localDate, localDateTime, daysUntil } from './format';

describe('display formats', () => {
  test('rupees use Indian grouping and always 2 decimals', () => {
    expect(rupees(214250.75)).toBe('₹2,14,250.75');
    expect(rupees(9500.5)).toBe('₹9,500.50');
    expect(rupees(-29075)).toBe('-₹29,075.00');
    expect(rupees(0)).toBe('₹0.00');
    expect(rupees(null)).toBe('—');
  });

  test('km, km/L and ROI keep the server value, with a dash when there is none', () => {
    expect(km(1529)).toBe('1,529');
    expect(km(162.4)).toBe('162.4');
    expect(fixed2(7.4)).toBe('7.40');
    expect(fixed2(null)).toBe('—');
    expect(percent(-3.23)).toBe('-3.23%');
    expect(percent(2)).toBe('2.00%');
    expect(percent(null)).toBe('—');
  });
});

describe('dates', () => {
  test('calendar days from the API are shown exactly as stored', () => {
    expect(localDate('2029-03-31')).toBe('2029-03-31');
    expect(localDate(null)).toBe('—');
  });

  test("timestamps show the viewer's local date, not the UTC one", () => {
    // 01:30 on 18 Dec where the test runs; in India that instant is 17 Dec 20:00 UTC.
    const lateNight = new Date(2026, 11, 18, 1, 30);
    expect(localDate(lateNight.toISOString())).toBe('2026-12-18');
  });

  test('days until a licence expires: 0 on the day itself, negative after', () => {
    expect(daysUntil('2026-12-17', '2026-12-17')).toBe(0);
    expect(daysUntil('2026-12-16', '2026-12-17')).toBe(-1);
    expect(daysUntil('2027-01-16', '2026-12-17')).toBe(30);
  });
});

describe('localDateTime', () => {
  test('shows a timestamp as a readable local date and time', () => {
    const text = localDateTime('2026-12-24T20:30:00.000Z');
    expect(text).toMatch(/2026/);
    expect(text).toMatch(/Dec/);
  });

  test('blank or broken values show a dash', () => {
    expect(localDateTime(null)).toBe('—');
    expect(localDateTime('')).toBe('—');
    expect(localDateTime('not a date')).toBe('—');
  });
});
