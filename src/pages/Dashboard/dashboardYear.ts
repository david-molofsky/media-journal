/**
 * Pick the latest year with completed entries for the Dashboard's
 * initial view. The fallback keeps a newly-created library usable.
 */
export function getDashboardDefaultYear(
  availableYears: number[],
  currentYear: number,
): number {
  return availableYears.length > 0 ? Math.max(...availableYears) : currentYear;
}
