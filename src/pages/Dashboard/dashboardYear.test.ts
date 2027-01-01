import { describe, expect, it } from 'vitest';
import { getDashboardDefaultYear } from './dashboardYear';

describe('getDashboardDefaultYear', () => {
  it('defaults to the current calendar year when previous years have entries', () => {
    expect(getDashboardDefaultYear([2026, 2025, 2024], 2027)).toBe(2027);
  });

  it('defaults to the current year when there are no completed entries', () => {
    expect(getDashboardDefaultYear([], 2027)).toBe(2027);
  });
});
