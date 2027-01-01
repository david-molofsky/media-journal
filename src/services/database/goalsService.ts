import { db } from './db';

/** `{ [year]: { [mediaTypeId]: target } }` */
type GoalsData = Record<string, Record<string, number>>;

async function loadGoalsData(): Promise<GoalsData> {
  const record = await db.appSettings.get('yearly_goals');
  return (record?.value as GoalsData) ?? {};
}

async function saveGoalsData(data: GoalsData): Promise<void> {
  await db.appSettings.put({ key: 'yearly_goals', value: data });
}

/** Resolve a year's goals, carrying forward the most recent prior
 * year's targets when no goals have been configured for that year. */
export function getGoalsForYear(
  data: GoalsData,
  year: number,
): Record<string, number> {
  const yearKey = String(year);
  if (data[yearKey]) return data[yearKey];
  const priorYears = Object.keys(data)
    .map(Number)
    .filter((candidate) => Number.isInteger(candidate) && candidate < year)
    .sort((a, b) => b - a);
  return priorYears.length > 0 ? data[String(priorYears[0])] ?? {} : {};
}

/** Returns the target count for every media type in `year` that has
 * one set. If the year has no saved targets, the latest prior year's
 * targets are carried forward automatically. */
export async function getGoals(year: number): Promise<Record<string, number>> {
  const data = await loadGoalsData();
  return getGoalsForYear(data, year);
}

/** Sets (or clears, when `target` is `undefined`) a single goal. */
export async function setGoal(
  year: number,
  mediaTypeId: string,
  target: number | undefined,
): Promise<void> {
  const data = await loadGoalsData();
  const yearKey = String(year);
  const yearGoals = { ...(data[yearKey] ?? {}) };

  if (target === undefined || target <= 0) {
    delete yearGoals[mediaTypeId];
  } else {
    yearGoals[mediaTypeId] = target;
  }

  await saveGoalsData({ ...data, [yearKey]: yearGoals });
}
