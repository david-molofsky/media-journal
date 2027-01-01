import { describe, expect, it } from 'vitest';
import { getGoalsForYear } from './goalsService';

describe('getGoalsForYear', () => {
  it("uses the exact year's targets when they exist", () => {
    expect(
      getGoalsForYear({ '2026': { film: 30 }, '2027': { film: 40 } }, 2027),
    ).toEqual({ film: 40 });
  });

  it('carries forward the most recent prior year\'s targets', () => {
    expect(
      getGoalsForYear(
        { '2025': { film: 20 }, '2026': { film: 35 }, '2024': { book: 12 } },
        2027,
      ),
    ).toEqual({ film: 35 });
  });

  it('does not carry targets backwards from a future year', () => {
    expect(getGoalsForYear({ '2028': { film: 50 } }, 2027)).toEqual({});
  });

  it('returns no goals when no current or prior targets exist', () => {
    expect(getGoalsForYear({}, 2027)).toEqual({});
  });
});
