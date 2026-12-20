import { describe, expect, it } from 'vitest';
import { getMetadataSchema } from './entrySchemas';

describe('Comic Event-linked issue metadata', () => {
  const comicSchema = getMetadataSchema('comic');

  it('accepts linked issues with an unspecified event year', () => {
    const result = comicSchema.safeParse({
      comicSubtype: 'Issues',
      issueStart: 12,
      eventStartYear: '',
      eventEndYear: '',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const data = result.data as Record<string, unknown>;
      expect(data.eventStartYear).toBeUndefined();
      expect(data.eventEndYear).toBeUndefined();
    }
  });

  it('normalises legacy blank issue numbers stored as zero', () => {
    const result = comicSchema.safeParse({
      comicSubtype: 'Issues',
      issueStart: 0,
      eventStartYear: '',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const data = result.data as Record<string, unknown>;
      expect(data.issueStart).toBeUndefined();
      expect(data).not.toHaveProperty('eventStartYear');
    }
  });

  it('continues to reject invalid non-empty event years', () => {
    const result = comicSchema.safeParse({
      comicSubtype: 'Issues',
      eventStartYear: 'not-a-year',
    });

    expect(result.success).toBe(false);
  });
});
