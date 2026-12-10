import { describe, expect, test } from 'vitest';
import { rupees, km, fixed2, percent } from './format';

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
