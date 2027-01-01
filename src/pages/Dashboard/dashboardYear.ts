/**
 * Default the Dashboard to the current calendar year so annual scorecards
 * start at zero when a new year begins. Previous years remain available
 * through the year selector.
 */
export function getDashboardDefaultYear(
  _availableYears: number[],
  currentYear: number,
): number {
  return currentYear;
}
