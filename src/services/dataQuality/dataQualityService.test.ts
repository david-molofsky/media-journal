import { describe, expect, it } from 'vitest';
import { storedEntry } from '@/test/factories';
import { analyseDataHealth } from './dataQualityService';

describe('data quality analysis', () => {
  it('finds same-consumption duplicates but permits a later rewatch', () => {
    const report = analyseDataHealth([
      storedEntry({ id: 'one', title: 'Dune: Part Two' }),
      storedEntry({ id: 'two', title: ' dune part two ' }),
      storedEntry({ id: 'three', title: 'Dune Part Two', completedDate: '2026-09-16' }),
    ]);

    expect(report.duplicates).toHaveLength(1);
    expect(report.duplicates[0]?.entries.map(({ id }) => id).sort()).toEqual([
      'one',
      'two',
    ]);
  });

  it('finds minor title typos and common trailing-article variations', () => {
    const report = analyseDataHealth([
      storedEntry({ id: 'typo-a', title: 'The Amazing Spider-Man' }),
      storedEntry({ id: 'typo-b', title: 'The Amazing Spidre-Man' }),
      storedEntry({ id: 'article-a', title: 'The Office', completedDate: '2026-09-16' }),
      storedEntry({ id: 'article-b', title: 'Office, The', completedDate: '2026-09-16' }),
    ]);

    expect(report.duplicates).toHaveLength(2);
    expect(
      report.duplicates.map(({ entries }) => entries.map(({ id }) => id).sort()),
    ).toEqual(
      expect.arrayContaining([
        ['typo-a', 'typo-b'],
        ['article-a', 'article-b'],
      ]),
    );
  });

  it('does not fuzzy-match short titles, sequels, different media types or different completion dates', () => {
    const report = analyseDataHealth([
      storedEntry({ id: 'short-a', title: 'Arrival' }),
      storedEntry({ id: 'short-b', title: 'Arrivals' }),
      storedEntry({ id: 'sequel-a', title: 'Spider-Man 2' }),
      storedEntry({ id: 'sequel-b', title: 'Spider-Man 3' }),
      storedEntry({ id: 'type-a', title: 'The Amazing Spider-Man', mediaType: 'Film' }),
      storedEntry({ id: 'type-b', title: 'The Amazing Spidre-Man', mediaType: 'Comic' }),
      storedEntry({
        id: 'date-a',
        title: 'The Amazing Spider-Man',
        mediaType: 'Book',
        completedDate: '2026-09-15',
      }),
      storedEntry({
        id: 'date-b',
        title: 'The Amazing Spidre-Man',
        mediaType: 'Book',
        completedDate: '2026-09-16',
      }),
    ]);

    expect(report.duplicates).toHaveLength(0);
  });

  it('finds source aliases and case or punctuation variations', () => {
    const report = analyseDataHealth([
      storedEntry({
        id: 'one',
        metadata: { source: 'Prime Video' },
        genres: ['Sci-Fi'],
        tags: ['Space Opera'],
      }),
      storedEntry({
        id: 'two',
        title: 'Arrival',
        metadata: { source: 'Amazon Prime' },
        genres: ['sci fi'],
        tags: ['space-opera'],
      }),
    ]);

    expect(report.variations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'source', canonical: 'Amazon Prime Video' }),
        expect.objectContaining({ field: 'genre' }),
        expect.objectContaining({ field: 'tag' }),
      ]),
    );
  });

  it('hides an accepted group but flags it again when the group changes', () => {
    const entries = [
      storedEntry({ id: 'one', title: 'Dune' }),
      storedEntry({ id: 'two', title: 'Dune' }),
    ];
    const acceptanceKey = JSON.stringify(['one', 'two']);

    expect(analyseDataHealth(entries, [acceptanceKey]).duplicates).toHaveLength(0);
    expect(
      analyseDataHealth(
        [...entries, storedEntry({ id: 'three', title: 'Dune' })],
        [acceptanceKey],
      ).duplicates,
    ).toHaveLength(1);
  });

  it('flags completed records without a date and records without a media type', () => {
    const report = analyseDataHealth([
      storedEntry({ id: 'one', completedDate: undefined }),
      storedEntry({ id: 'two', mediaType: '' }),
    ]);

    expect(report.incompleteEntries).toHaveLength(2);
    expect(report.issueCount).toBe(2);
  });
});
