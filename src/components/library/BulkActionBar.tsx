import { releaseYearOf } from '@/services/statistics/releaseYears';
import { compareCompletionNewest, compareCompletionOldest } from '@/utils/entryDateSort';
import { db } from './db';
import type {
  MediaEntry,
  NewMediaEntryInput,
  MediaEntryUpdate,
  EntryStatus,
} from '@/models';
import { generateId } from '@/utils/id';
import { nowIso, yearOf, todayIso } from '@/utils/dateUtils';
import { mediaEntrySchema, getMetadataSchema } from '@/services/validation/entrySchemas';
import { recordEntryDeletions, clearEntryDeletions } from './entryDeletionService';

function validateEntry(entry: NewMediaEntryInput): void {
  mediaEntrySchema.parse(entry);
  getMetadataSchema(entry.mediaType).parse(entry.metadata);
}

export async function createEntry(input: NewMediaEntryInput): Promise<MediaEntry> {
  validateEntry(input);

  const timestamp = nowIso();
  const entry: MediaEntry = {
    ...input,
    id: generateId(),
    completedYear: input.completedDate ? yearOf(input.completedDate) : undefined,
    completedAt: input.status === 'completed' ? timestamp : undefined,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  await db.mediaEntries.add(entry);
  return entry;
}

/** Runs a prepared batch of entry writes atomically. Keep network and file reads outside. */
export async function runEntryWriteTransaction<T>(
  operation: () => Promise<T>,
): Promise<T> {
  return db.transaction('rw', db.mediaEntries, operation);
}

export async function getEntry(id: string): Promise<MediaEntry | undefined> {
  return db.mediaEntries.get(id);
}

export async function updateEntry(
  id: string,
  patch: MediaEntryUpdate,
): Promise<MediaEntry> {
  const existing = await db.mediaEntries.get(id);
  if (!existing) throw new Error(`Entry not found: ${id}`);

  const merged: NewMediaEntryInput = {
    title: patch.title ?? existing.title,
    mediaType: patch.mediaType ?? existing.mediaType,
    status: patch.status ?? existing.status ?? 'completed',
    startedDate: patch.startedDate ?? existing.startedDate,
    completedDate: patch.completedDate ?? existing.completedDate,
    rating: patch.rating ?? existing.rating,
    notes: patch.notes ?? existing.notes,
    repeatConsumption: patch.repeatConsumption ?? existing.repeatConsumption,
    tags: patch.tags ?? existing.tags ?? [],
    genres: patch.genres ?? existing.genres ?? [],
    watchedWith: patch.watchedWith ?? existing.watchedWith ?? [],
    recommendedBy: patch.recommendedBy ?? existing.recommendedBy ?? [],
    metadata: patch.metadata ?? existing.metadata,
  };

  validateEntry(merged);

  const updatedAt = nowIso();
  const updated: MediaEntry = {
    ...existing,
    ...merged,
    completedYear: merged.completedDate ? yearOf(merged.completedDate) : undefined,
    completedAt:
      merged.status === 'completed'
        ? existing.status === 'completed'
          ? (existing.completedAt ?? existing.createdAt)
          : updatedAt
        : undefined,
    updatedAt,
  };

  await db.mediaEntries.put(updated);
  return updated;
}

/**
 * Moves an entry to a new status, handling date logic automatically:
 *   → completed: sets completedDate (today if not provided) and completedYear.
 *   → in_progress: clears completedDate/completedYear; defaults
 *     startedDate to today if it doesn't already have one, so the
 *     entry has something to place it on the Timeline (which renders
 *     in_progress entries as running from start to today) — matters
 *     most for the Library "Start tracking" quick action, which has no
 *     date field of its own for the person to fill in.
 *   → wishlist: clears completedDate and completedYear.
 */
export async function updateEntryStatus(
  id: string,
  status: EntryStatus,
  completedDate?: string,
  rating?: number,
): Promise<void> {
  const existing = await db.mediaEntries.get(id);
  if (!existing) throw new Error(`Entry not found: ${id}`);

  const update: Partial<MediaEntry> = { status, updatedAt: nowIso() };

  if (status === 'completed') {
    update.completedAt =
      existing.status === 'completed'
        ? (existing.completedAt ?? existing.createdAt)
        : update.updatedAt;
    const date = completedDate ?? existing.completedDate;
    update.completedDate = date;
    update.completedYear = date ? yearOf(date) : undefined;
    // Quick-action completion dialog captures rating alongside the
    // date (see chat, Aug 2026); undefined means "left blank", so we
    // only touch the field when a value was actually provided —
    // never clobber an existing rating on a no-op status refresh.
    if (rating !== undefined) {
      update.rating = rating;
    }
  } else {
    update.completedDate = undefined;
    update.completedYear = undefined;
    update.completedAt = undefined;
    if (status === 'in_progress' && !existing.startedDate) {
      update.startedDate = todayIso();
    }
  }

  await db.mediaEntries.update(id, update);
}

/**
 * Sets (or clears, via `undefined`) an entry's rating directly —
 * used by the Entry Detail page's inline Rating slider (see chat,
 * Aug 2026) so a rating can be amended without opening the full edit
 * form. Deliberately NOT built on top of `updateEntry()`, whose
 * `patch.rating ?? existing.rating` merge would silently ignore an
 * explicit clear (undefined always falls back to the existing value
 * there) — `db.mediaEntries.update()` correctly applies an explicit
 * undefined, same as the completedDate clearing above.
 */
export async function updateEntryRating(
  id: string,
  rating: number | undefined,
): Promise<void> {
  await db.mediaEntries.update(id, { rating, updatedAt: nowIso() });
}

/**
 * Sets (or clears) an entry's Started or Completed date directly —
 * same inline-editing motivation and clearing behaviour as
 * `updateEntryRating` above. Completed date changes recompute
 * `completedYear` alongside it, same as `updateEntry`/
 * `updateEntryStatus` already do.
 */
export async function updateEntryDate(
  id: string,
  field: 'startedDate' | 'completedDate',
  value: string | undefined,
): Promise<void> {
  const update: Partial<MediaEntry> = { [field]: value, updatedAt: nowIso() };
  if (field === 'completedDate') {
    update.completedYear = value ? yearOf(value) : undefined;
  }
  await db.mediaEntries.update(id, update);
}

export async function deleteEntry(id: string): Promise<void> {
  await deleteEntries([id]);
}

export async function deleteEntries(ids: string[]): Promise<void> {
  await db.transaction('rw', db.mediaEntries, db.appSettings, async () => {
    const existing = await getEntriesSnapshot(ids);
    await recordEntryDeletions(existing.map(({ id }) => id));
    await db.mediaEntries.bulkDelete(existing.map(({ id }) => id));
  });
}

export async function getEntriesSnapshot(ids: string[]): Promise<MediaEntry[]> {
  const entries = await db.mediaEntries.bulkGet(ids);
  return entries.filter((entry): entry is MediaEntry => entry !== undefined);
}

/**
 * Captures the exact records and deletes them in one transaction so
 * the UI can offer a reliable short-lived Undo action.
 */
export async function deleteEntriesWithSnapshot(ids: string[]): Promise<MediaEntry[]> {
  return db.transaction('rw', db.mediaEntries, db.appSettings, async () => {
    const entries = await getEntriesSnapshot(ids);
    await recordEntryDeletions(entries.map(({ id }) => id));
    await db.mediaEntries.bulkDelete(ids);
    return entries;
  });
}

/** Restores a captured snapshot, preserving original ids, timestamps,
 * metadata and wishlist ordering. Used for delete and bulk-edit Undo. */
export async function restoreEntriesSnapshot(entries: MediaEntry[]): Promise<void> {
  await db.transaction('rw', db.mediaEntries, db.appSettings, async () => {
    await db.mediaEntries.bulkPut(entries);
    await clearEntryDeletions(entries.map(({ id }) => id));
  });
}

export async function duplicateEntry(id: string): Promise<MediaEntry> {
  const existing = await db.mediaEntries.get(id);
  if (!existing) throw new Error(`Entry not found: ${id}`);
  const {
    id: _id,
    completedYear: _year,
    createdAt: _ca,
    updatedAt: _ua,
    ...rest
  } = existing;
  return createEntry(rest);
}

export async function bulkAddTags(ids: string[], tags: string[]): Promise<void> {
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({
      ...e,
      tags: Array.from(new Set([...(e.tags ?? []), ...tags])),
      updatedAt: nowIso(),
    }));
  await db.mediaEntries.bulkPut(updates);
}

/** Adds genres to every selected entry, merging with whatever each
 * entry already has. Mirrors `bulkAddTags`. */
export async function bulkAddGenres(ids: string[], genres: string[]): Promise<void> {
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({
      ...e,
      genres: Array.from(new Set([...(e.genres ?? []), ...genres])),
      updatedAt: nowIso(),
    }));
  await db.mediaEntries.bulkPut(updates);
}

/** Removes the given tags from every selected entry that has them —
 * a set difference, opposite of `bulkAddTags`. An entry that never had
 * a given tag is simply unaffected; any other tags on that entry are
 * left untouched. See chat, Sept 2026 — bulk remove backlog item. */
export async function bulkRemoveTags(ids: string[], tags: string[]): Promise<void> {
  const removeSet = new Set(tags);
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({
      ...e,
      tags: (e.tags ?? []).filter((t) => !removeSet.has(t)),
      updatedAt: nowIso(),
    }));
  await db.mediaEntries.bulkPut(updates);
}

/** Removes the given genres from every selected entry that has them.
 * Mirrors `bulkRemoveTags` — see its comment for the removal semantics. */
export async function bulkRemoveGenres(ids: string[], genres: string[]): Promise<void> {
  const removeSet = new Set(genres);
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({
      ...e,
      genres: (e.genres ?? []).filter((g) => !removeSet.has(g)),
      updatedAt: nowIso(),
    }));
  await db.mediaEntries.bulkPut(updates);
}

/** Adds names to every selected entry's `watchedWith`, merging with
 * whatever each entry already has. Mirrors `bulkAddTags`. */
export async function bulkAddWatchedWith(ids: string[], names: string[]): Promise<void> {
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({
      ...e,
      watchedWith: Array.from(new Set([...(e.watchedWith ?? []), ...names])),
      updatedAt: nowIso(),
    }));
  await db.mediaEntries.bulkPut(updates);
}

/** Removes the given names from every selected entry's `watchedWith`
 * that has them. Mirrors `bulkRemoveTags`. */
export async function bulkRemoveWatchedWith(
  ids: string[],
  names: string[],
): Promise<void> {
  const removeSet = new Set(names);
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({
      ...e,
      watchedWith: (e.watchedWith ?? []).filter((n) => !removeSet.has(n)),
      updatedAt: nowIso(),
    }));
  await db.mediaEntries.bulkPut(updates);
}

/** Adds names to every selected entry's `recommendedBy`, merging with
 * whatever each entry already has. Mirrors `bulkAddTags`. */
export async function bulkAddRecommendedBy(
  ids: string[],
  names: string[],
): Promise<void> {
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({
      ...e,
      recommendedBy: Array.from(new Set([...(e.recommendedBy ?? []), ...names])),
      updatedAt: nowIso(),
    }));
  await db.mediaEntries.bulkPut(updates);
}

/** Removes the given names from every selected entry's `recommendedBy`
 * that has them. Mirrors `bulkRemoveTags`. */
export async function bulkRemoveRecommendedBy(
  ids: string[],
  names: string[],
): Promise<void> {
  const removeSet = new Set(names);
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({
      ...e,
      recommendedBy: (e.recommendedBy ?? []).filter((n) => !removeSet.has(n)),
      updatedAt: nowIso(),
    }));
  await db.mediaEntries.bulkPut(updates);
}

/** Sets `metadata.source` to the same value on every selected entry,
 * regardless of media type — every type's metadata schema includes an
 * optional `source` field, so this is safe across a mixed-type
 * selection (e.g. Film + Comic selected together). */
export async function bulkSetSource(ids: string[], source: string): Promise<void> {
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({ ...e, metadata: { ...e.metadata, source }, updatedAt: nowIso() }));
  await db.mediaEntries.bulkPut(updates);
}

export async function bulkSetRepeatConsumption(
  ids: string[],
  repeatConsumption: boolean,
): Promise<void> {
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({ ...e, repeatConsumption, updatedAt: nowIso() }));
  await db.mediaEntries.bulkPut(updates);
}

export async function bulkSetRating(ids: string[], rating: number): Promise<void> {
  const entries = await db.mediaEntries.bulkGet(ids);
  const updates = entries
    .filter((e): e is MediaEntry => e !== undefined)
    .map((e) => ({ ...e, rating, updatedAt: nowIso() }));
  await db.mediaEntries.bulkPut(updates);
}

/**
 * Ensures every current Wishlist entry has an explicit `wishlistOrder`,
 * assigning sequential values (0, 1, 2…) in "Newest added" order to any
 * that don't yet — called once when Reorder mode is entered so the
 * arrow-swap logic always has real numbers to work with. A no-op (no
 * writes) if every Wishlist entry already has a value, so repeated
 * calls are safe.
 */
export async function normalizeWishlistOrder(): Promise<void> {
  const wishlist = await db.mediaEntries.where('status').equals('wishlist').toArray();
  const missing = wishlist.filter((e) => e.wishlistOrder === undefined);
  if (missing.length === 0) return;

  const alreadyOrdered = wishlist.filter((e) => e.wishlistOrder !== undefined);
  const nextStart =
    alreadyOrdered.length > 0
      ? Math.max(...alreadyOrdered.map((e) => e.wishlistOrder!)) + 1
      : 0;

  const sortedMissing = [...missing].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const updates = sortedMissing.map((e, i) => ({ ...e, wishlistOrder: nextStart + i }));
  await db.mediaEntries.bulkPut(updates);
}

/** Swaps the saved `wishlistOrder` of two Wishlist entries — used by
 * the Library's Reorder mode up/down arrows, which always move an
 * entry one position at a time against its immediate neighbour in the
 * currently displayed (unfiltered) "My Order" list. */
export async function swapWishlistOrder(idA: string, idB: string): Promise<void> {
  const [a, b] = await db.mediaEntries.bulkGet([idA, idB]);
  if (!a || !b || a.wishlistOrder === undefined || b.wishlistOrder === undefined) return;
  await db.mediaEntries.bulkPut([
    { ...a, wishlistOrder: b.wishlistOrder, updatedAt: nowIso() },
    { ...b, wishlistOrder: a.wishlistOrder, updatedAt: nowIso() },
  ]);
}

/** Moves a Wishlist entry directly to `newPosition` (1-based, clamped
 * to the list bounds) — the "tap the position number, type a new
 * position" jump, as opposed to swapWishlistOrder's single-step nudge.
 * Renumbers every entry in the Wishlist sequentially afterward, so
 * everything between the old and new position shifts by one to make
 * room, in whichever direction the move goes. O(n) writes (bulkPut
 * over the whole Wishlist) rather than a 1-2 row swap — an accepted
 * tradeoff for an arbitrary jump versus a single-step nudge (see
 * chat). */
export async function jumpWishlistOrder(id: string, newPosition: number): Promise<void> {
  const wishlist = await db.mediaEntries.where('status').equals('wishlist').toArray();
  const ordered = wishlist
    .filter((e) => e.wishlistOrder !== undefined)
    .sort((a, b) => a.wishlistOrder! - b.wishlistOrder!);

  const currentIndex = ordered.findIndex((e) => e.id === id);
  if (currentIndex === -1) return;
  const moved = ordered[currentIndex];
  if (!moved) return;

  ordered.splice(currentIndex, 1);
  const clampedIndex = Math.max(0, Math.min(newPosition - 1, ordered.length));
  ordered.splice(clampedIndex, 0, moved);

  const updates = ordered.map((e, i) => ({
    ...e,
    wishlistOrder: i,
    updatedAt: nowIso(),
  }));
  await db.mediaEntries.bulkPut(updates);
}

export interface EntryListFilter {
  year?: number;
  month?: number;
  /** Exact original publication/release year; independent of completion year. */
  releaseYear?: number;
  /** When true, only entries with no release-year metadata pass. */
  releaseYearMissing?: boolean;
  /** OR-matched: an entry passes if its mediaType is any of these. */
  mediaTypeIds?: string[];
  /** An entry is dropped if its mediaType is any of these — checked
   * before `mediaTypeIds`, see `passesCategory` below. */
  mediaTypeIdsExclude?: string[];
  searchText?: string;
  /** OR-matched against `tags` — an entry passes if it has any of these. */
  tags?: string[];
  /** An entry is dropped if it has any of these tags — checked before
   * `tags`, see `passesCategory` below. */
  tagsExclude?: string[];
  /** OR-matched against `genres` — an entry passes if it has any of
   * these. Cross-media-type, same shape as Tags. */
  genres?: string[];
  /** An entry is dropped if it has any of these genres — checked
   * before `genres`, see `passesCategory` below. */
  genresExclude?: string[];
  /** OR-matched against `metadata.source` — an entry passes if its
   * source is any of these (e.g. "Netflix", "Audible"). Cross-media-type,
   * like Tags. */
  sources?: string[];
  /** An entry is dropped if its source is any of these — checked
   * before `sources`, see `passesCategory` below. */
  sourcesExclude?: string[];
  /** Exact rating match. */
  rating?: number;
  /** When true, only entries without a rating pass. Takes precedence
   * over `rating`. */
  ratingMissing?: boolean;
  /** OR-matched against `watchedWith` — an entry passes if it was
   * watched/read/listened to/played with any of these people.
   * Cross-media-type, same shape as Tags/Genres. */
  watchedWith?: string[];
  /** An entry is dropped if it was watched/read/listened to/played with
   * any of these people — checked before `watchedWith`, see
   * `passesCategory` below. */
  watchedWithExclude?: string[];
  /** OR-matched against `recommendedBy` — an entry passes if it was
   * recommended by any of these people. */
  recommendedBy?: string[];
  /** An entry is dropped if it was recommended by any of these people —
   * checked before `recommendedBy`, see `passesCategory` below. */
  recommendedByExclude?: string[];
  /** Defaults to 'completed' when not provided so existing callers
   * (Dashboard, Statistics) see only finished entries. */
  status?: EntryStatus;
}

/** Synthetic option used by category filters to represent an entry
 * with no values in that category. Kept outside the user-visible
 * label so a real tag or source named "None" still works normally. */
export const MISSING_CATEGORY_FILTER_VALUE = '__media_journal_missing__';

/**
 * Tri-state category filter shared by Type/Source/Genre/Tag on the
 * Journal page (see chat, Aug 2026 — "Include/Exclude filtering"):
 * exclusions are checked first and always win; the include rule only
 * applies — and only requires a match — when at least one value in
 * the category is set to Include. An entry with none of the
 * category's values at all (e.g. no genres) passes when nothing is
 * excluded, but fails an active Include rule just like an entry whose
 * only value isn't in the Include list.
 */
function passesCategory(
  entryValues: string[],
  include?: string[],
  exclude?: string[],
): boolean {
  const values = entryValues.filter((value) => value.trim().length > 0);
  const matches = (filterValue: string) =>
    filterValue === MISSING_CATEGORY_FILTER_VALUE
      ? values.length === 0
      : values.includes(filterValue);

  if (exclude && exclude.length > 0 && exclude.some(matches)) return false;
  if (include && include.length > 0 && !include.some(matches)) return false;
  return true;
}

export type EntrySortOrder =
  | 'completedDateDesc'
  | 'completedDateAsc'
  | 'startedDateDesc'
  | 'startedDateAsc'
  | 'alphabetical'
  | 'ratingDesc'
  | 'ratingAsc'
  | 'createdAtDesc'
  | 'createdAtAsc'
  | 'byType'
  | 'wishlistOrderAsc';

export const TYPE_SORT_ORDER: Record<string, number> = {
  book: 0,
  audiobook: 1,
  comic: 2,
  film: 3,
  tv: 4,
};

export async function listEntries(
  filter: EntryListFilter = {},
  sort: EntrySortOrder = 'completedDateDesc',
): Promise<MediaEntry[]> {
  const targetStatus = filter.status ?? 'completed';

  let entries: MediaEntry[];

  if (filter.year !== undefined && targetStatus === 'completed') {
    entries = await db.mediaEntries
      .where('completedYear')
      .equals(filter.year)
      .filter((e) => e.status === 'completed')
      .toArray();
  } else {
    entries = await db.mediaEntries.where('status').equals(targetStatus).toArray();
    if (filter.year !== undefined) {
      entries = entries.filter((e) => e.completedYear === filter.year);
    }
  }

  if (filter.month !== undefined) {
    entries = entries.filter(
      (e) =>
        e.completedDate !== undefined &&
        new Date(e.completedDate).getMonth() + 1 === filter.month,
    );
  }
  if (filter.releaseYearMissing) {
    entries = entries.filter((entry) => releaseYearOf(entry) === null);
  } else if (filter.releaseYear !== undefined) {
    entries = entries.filter((entry) => releaseYearOf(entry) === filter.releaseYear);
  }
  if (
    (filter.mediaTypeIds && filter.mediaTypeIds.length > 0) ||
    (filter.mediaTypeIdsExclude && filter.mediaTypeIdsExclude.length > 0)
  ) {
    entries = entries.filter((e) =>
      passesCategory([e.mediaType], filter.mediaTypeIds, filter.mediaTypeIdsExclude),
    );
  }
  if (filter.searchText) {
    const needle = filter.searchText.trim().toLowerCase();
    if (needle) {
      entries = entries.filter((e) => {
        if (e.title.toLowerCase().includes(needle)) return true;
        return Object.values(e.metadata)
          .filter((v): v is string => typeof v === 'string')
          .some((v) => v.toLowerCase().includes(needle));
      });
    }
  }
  if (
    (filter.tags && filter.tags.length > 0) ||
    (filter.tagsExclude && filter.tagsExclude.length > 0)
  ) {
    entries = entries.filter((e) =>
      passesCategory(e.tags ?? [], filter.tags, filter.tagsExclude),
    );
  }
  if (
    (filter.genres && filter.genres.length > 0) ||
    (filter.genresExclude && filter.genresExclude.length > 0)
  ) {
    entries = entries.filter((e) =>
      passesCategory(e.genres ?? [], filter.genres, filter.genresExclude),
    );
  }
  if (
    (filter.sources && filter.sources.length > 0) ||
    (filter.sourcesExclude && filter.sourcesExclude.length > 0)
  ) {
    entries = entries.filter((e) => {
      const source =
        typeof e.metadata.source === 'string' ? e.metadata.source.trim() : '';
      return passesCategory(
        source ? [source] : [],
        filter.sources,
        filter.sourcesExclude,
      );
    });
  }
  if (filter.ratingMissing) {
    entries = entries.filter((e) => e.rating === undefined);
  } else if (filter.rating !== undefined) {
    entries = entries.filter((e) => e.rating === filter.rating);
  }
  if (
    (filter.watchedWith && filter.watchedWith.length > 0) ||
    (filter.watchedWithExclude && filter.watchedWithExclude.length > 0)
  ) {
    entries = entries.filter((e) =>
      passesCategory(e.watchedWith ?? [], filter.watchedWith, filter.watchedWithExclude),
    );
  }
  if (
    (filter.recommendedBy && filter.recommendedBy.length > 0) ||
    (filter.recommendedByExclude && filter.recommendedByExclude.length > 0)
  ) {
    entries = entries.filter((e) =>
      passesCategory(
        e.recommendedBy ?? [],
        filter.recommendedBy,
        filter.recommendedByExclude,
      ),
    );
  }

  return sortEntries(entries, sort);
}

function sortEntries(entries: MediaEntry[], sort: EntrySortOrder): MediaEntry[] {
  const sorted = [...entries];
  switch (sort) {
    case 'completedDateDesc':
      return sorted.sort(compareCompletionNewest);
    case 'completedDateAsc':
      return sorted.sort(compareCompletionOldest);
    // In Progress has no completedDate yet — sorts by startedDate
    // instead (see chat, Aug 2026: In Progress previously defaulted
    // to completedDateDesc, which is undefined for every in-progress
    // entry and so didn't produce a real order at all). Entries
    // without a startedDate fall back to createdAt so they still land
    // somewhere sensible in the timeline rather than clustering.
    case 'startedDateDesc':
      return sorted.sort((a, b) =>
        (b.startedDate ?? b.createdAt).localeCompare(a.startedDate ?? a.createdAt),
      );
    case 'startedDateAsc':
      return sorted.sort((a, b) =>
        (a.startedDate ?? a.createdAt).localeCompare(b.startedDate ?? b.createdAt),
      );
    case 'alphabetical':
      return sorted.sort((a, b) => a.title.localeCompare(b.title));
    case 'ratingDesc':
      return sorted.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    case 'ratingAsc':
      return sorted.sort((a, b) => (a.rating ?? 11) - (b.rating ?? 11));
    case 'createdAtDesc':
      return sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'createdAtAsc':
      return sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case 'byType':
      return sorted.sort((a, b) => {
        const orderA = TYPE_SORT_ORDER[a.mediaType] ?? 99;
        const orderB = TYPE_SORT_ORDER[b.mediaType] ?? 99;
        if (orderA !== orderB) return orderA - orderB;
        return a.title.localeCompare(b.title);
      });
    case 'wishlistOrderAsc':
      // Entries without an explicit wishlistOrder yet (never reordered)
      // sort after every explicitly-ordered entry, in "Newest added"
      // order among themselves — matches the Wishlist's previous
      // default so the list looks unchanged until the user actually
      // starts reordering. normalizeWishlistOrder backfills real
      // values the first time reorder mode is entered.
      return sorted.sort((a, b) => {
        if (a.wishlistOrder !== undefined && b.wishlistOrder !== undefined) {
          return a.wishlistOrder - b.wishlistOrder;
        }
        if (a.wishlistOrder !== undefined) return -1;
        if (b.wishlistOrder !== undefined) return 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }
}
