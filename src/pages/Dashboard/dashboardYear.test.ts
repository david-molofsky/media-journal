import { describe, expect, it } from 'vitest';
import { getDashboardDefaultYear } from './dashboardYear';

describe('getDashboardDefaultYear', () => {
  it('defaults to the latest year containing completed entries', () => {
    expect(getDashboardDefaultYear([2026, 2025, 2024], 2027)).toBe(2026);
  });

  it('falls back to the current year when there are no completed entries', () => {
    expect(getDashboardDefaultYear([], 2027)).toBe(2027);
  });
});
