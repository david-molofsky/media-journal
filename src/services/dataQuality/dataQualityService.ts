import type { MediaEntry } from '@/models';

export type NormalizableField = 'source' | 'genre' | 'tag';

export interface DuplicateGroup {
  key: string;
  acceptanceKey: string;
  entries: MediaEntry[];
  repeatImportConflict: boolean;
}

export interface ValueVariation {
  field: NormalizableField;
  canonical: string;
  variants: string[];
  entryCount: number;
}

export interface IncompleteEntryIssue {
  entry: MediaEntry;
  missing: Array<'completion date' | 'media type'>;
}

export interface DataHealthReport {
  duplicates: DuplicateGroup[];
  variations: ValueVariation[];
  incompleteEntries: IncompleteEntryIssue[];
  issueCount: number;
}

const IMPORTED_FROM_PREFIX = 'imported from ';
const SOURCE_ALIASES: Record<string, string> = {
  'amazon prime': 'Amazon Prime Video',
  'amazon prime video': 'Amazon Prime Video',
  'prime video': 'Amazon Prime Video',
};

function comparable(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function presentationScore(value: string): number {
  const uppercase = (value.match(/[A-Z]/g) ?? []).length;
  const separators = (value.match(/[-&/]/g) ?? []).length;
  return uppercase * 2 + separators;
}

/** Treat common title punctuation, spacing and trailing-article styles as equivalent. */
function normalizedTitle(value: string): string {
  let title = comparable(value);
  title = title.replace(/^(.+) (the|a|an)$/, '$2 $1');
  return title.replace(/\s+/g, '');
}

function consumptionScope(entry: MediaEntry): string {
  const consumption =
    entry.status === 'completed' ? (entry.completedDate ?? 'no-date') : entry.status;
  return `${comparable(entry.mediaType)}::${consumption}`;
}

function titleKey(entry: MediaEntry): string {
  return `${normalizedTitle(entry.title)}::${consumptionScope(entry)}`;
}

/** Levenshtein distance; used only for conservative, same-scope title comparisons. */
function editDistance(left: string, right: string): number {
  // Treat one adjacent transposition as a single typo (e.g. "spidre").
  if (left.length === right.length) {
    const mismatches: number[] = [];
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) mismatches.push(index);
    }
    if (
      mismatches.length === 2 &&
      mismatches[1] === mismatches[0]! + 1 &&
      left[mismatches[0]!] === right[mismatches[1]!] &&
      left[mismatches[1]!] === right[mismatches[0]!]
    ) {
      return 1;
    }
  }

  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(
        current[j - 1]! + 1,
        previous[j]! + 1,
        previous[j - 1]! + (left[i - 1] === right[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[right.length]!;
}

/**
 * Exact normalized titles always match. Fuzzy matching is deliberately limited
 * to longer titles and one small edit, avoiding noisy matches on short titles
 * and title variants that contain different sequel/volume numbers.
 */
function titlesLikelyMatch(left: string, right: string): boolean {
  if (left === right) return true;
  const shortest = Math.min(left.length, right.length);
  if (shortest < 8 || Math.abs(left.length - right.length) > 1) return false;

  const leftNumbers = left.match(/\d+/g) ?? [];
  const rightNumbers = right.match(/\d+/g) ?? [];
  if (leftNumbers.join(',') !== rightNumbers.join(',')) return false;

  const distance = editDistance(left, right);
  const similarity = 1 - distance / Math.max(left.length, right.length);
  return distance <= 1 && similarity >= 0.88;
}

function importSources(entry: MediaEntry): string[] {
  return (entry.tags ?? [])
    .map((tag) => tag.trim().toLocaleLowerCase())
    .filter((tag) => tag.startsWith(IMPORTED_FROM_PREFIX));
}

export function duplicateAcceptanceKey(entryIds: string[]): string {
  return JSON.stringify([...entryIds].sort());
}

function buildDuplicateGroup(matches: MediaEntry[]): DuplicateGroup {
  const sources = new Set(matches.flatMap(importSources));
  const externalIds = new Set(
    matches.flatMap((entry) =>
      Object.entries(entry.metadata ?? {})
        .filter(([name, value]) => /id$/i.test(name) && value !== undefined)
        .map(([name, value]) => `${name}:${String(value)}`),
    ),
  );
  const acceptanceKey = duplicateAcceptanceKey(matches.map(({ id }) => id));
  return {
    key: titleKey(matches[0]!),
    acceptanceKey,
    entries: [...matches].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    repeatImportConflict: sources.size > 1 || externalIds.size > 1,
  };
}

function analyseDuplicates(
  entries: MediaEntry[],
  acceptedDuplicateGroups: ReadonlySet<string>,
): DuplicateGroup[] {
  const scopes = new Map<string, MediaEntry[]>();
  for (const entry of entries) {
    if (!normalizedTitle(entry.title) || !comparable(entry.mediaType)) continue;
    const scope = consumptionScope(entry);
    scopes.set(scope, [...(scopes.get(scope) ?? []), entry]);
  }

  const groups: DuplicateGroup[] = [];
  for (const scopedEntries of scopes.values()) {
    // Complete-link grouping prevents a chain of individually similar titles
    // from combining records whose titles are not themselves sufficiently close.
    const candidates: MediaEntry[][] = [];
    for (const entry of scopedEntries) {
      const title = normalizedTitle(entry.title);
      const matchingGroup = candidates.find((group) =>
        group.every((member) => titlesLikelyMatch(title, normalizedTitle(member.title))),
      );
      if (matchingGroup) matchingGroup.push(entry);
      else candidates.push([entry]);
    }
    for (const matches of candidates) {
      if (matches.length < 2) continue;
      const group = buildDuplicateGroup(matches);
      if (!acceptedDuplicateGroups.has(group.acceptanceKey)) groups.push(group);
    }
  }

  return groups.sort((a, b) => a.entries[0]!.title.localeCompare(b.entries[0]!.title));
}

interface ValueOccurrence {
  raw: string;
  entryId: string;
}

function analyseValues(
  entries: MediaEntry[],
  field: NormalizableField,
): ValueVariation[] {
  const occurrences: ValueOccurrence[] = [];
  for (const entry of entries) {
    const values =
      field === 'source'
        ? [entry.metadata?.source].filter(
            (value): value is string => typeof value === 'string',
          )
        : field === 'genre'
          ? (entry.genres ?? [])
          : (entry.tags ?? []);
    for (const raw of values) {
      if (raw.trim()) occurrences.push({ raw: raw.trim(), entryId: entry.id });
    }
  }

  const groups = new Map<string, ValueOccurrence[]>();
  for (const occurrence of occurrences) {
    const normalized = comparable(occurrence.raw);
    const key =
      field === 'source'
        ? comparable(SOURCE_ALIASES[normalized] ?? occurrence.raw)
        : normalized;
    groups.set(key, [...(groups.get(key) ?? []), occurrence]);
  }

  return Array.from(groups.values())
    .map((matches): ValueVariation | null => {
      const variants = Array.from(new Set(matches.map(({ raw }) => raw)));
      const alias =
        field === 'source' ? SOURCE_ALIASES[comparable(variants[0] ?? '')] : undefined;
      if (variants.length < 2 && (!alias || variants[0] === alias)) return null;
      const canonical =
        alias ??
        [...variants].sort((a, b) => {
          const countA = matches.filter(({ raw }) => raw === a).length;
          const countB = matches.filter(({ raw }) => raw === b).length;
          return (
            countB - countA ||
            presentationScore(b) - presentationScore(a) ||
            a.localeCompare(b)
          );
        })[0]!;
      return {
        field,
        canonical,
        variants: variants.filter((variant) => variant !== canonical).sort(),
        entryCount: new Set(matches.map(({ entryId }) => entryId)).size,
      };
    })
    .filter((variation): variation is ValueVariation => variation !== null)
    .sort(
      (a, b) => b.entryCount - a.entryCount || a.canonical.localeCompare(b.canonical),
    );
}

export function analyseDataHealth(
  entries: MediaEntry[],
  acceptedDuplicateGroups: readonly string[] = [],
): DataHealthReport {
  const duplicates = analyseDuplicates(entries, new Set(acceptedDuplicateGroups));
  const variations = (['source', 'genre', 'tag'] as const).flatMap((field) =>
    analyseValues(entries, field),
  );
  const incompleteEntries = entries
    .map((entry): IncompleteEntryIssue | null => {
      const missing: IncompleteEntryIssue['missing'] = [];
      if (!entry.mediaType?.trim()) missing.push('media type');
      if (entry.status === 'completed' && !entry.completedDate)
        missing.push('completion date');
      return missing.length > 0 ? { entry, missing } : null;
    })
    .filter((issue): issue is IncompleteEntryIssue => issue !== null);

  return {
    duplicates,
    variations,
    incompleteEntries,
    issueCount: duplicates.length + variations.length + incompleteEntries.length,
  };
}
