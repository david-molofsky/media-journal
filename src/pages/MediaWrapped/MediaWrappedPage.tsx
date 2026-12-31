import { useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { FilterChip, type FilterChipOption } from '@/components/library/FilterChip';
import {
  MultiFilterChip,
  type TriStateSelection,
} from '@/components/library/MultiFilterChip';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Alert from '@mui/material/Alert';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/services/database/db';
import type { MediaEntry } from '@/models';
import { getEntryImageUrl } from '@/utils/entryImage';

type Ranking = 'top' | 'bottom';
type Scope = 'completed' | 'released';
const ALL_COLOUR = '#00becd';
const IMAGE_PROXY_BASE =
  'https://media-journal-comicvine-proxy.david-molofsky.workers.dev';
const PROXY_HOSTS = [
  'image.tmdb.org',
  'covers.openlibrary.org',
  'comicvine.gamespot.com',
];

function imageUrl(entry: MediaEntry): string | undefined {
  const url = getEntryImageUrl(entry, 'poster');
  if (!url) return undefined;
  try {
    if (PROXY_HOSTS.includes(new URL(url).hostname)) {
      return `${IMAGE_PROXY_BASE}/image-proxy?url=${encodeURIComponent(url)}`;
    }
  } catch {
    /* Keep the original URL; the image will show its normal fallback. */
  }
  return url;
}

function releaseYear(entry: MediaEntry): number | undefined {
  const meta = entry.metadata;
  const raw =
    meta.releaseDate ??
    meta.releaseYear ??
    meta.publishedDate ??
    meta.publicationDate ??
    meta.firstAirDate ??
    meta.coverDate;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const match = raw.match(/(?:^|[^0-9])(\d{4})(?:[^0-9]|$)/);
    if (match) return Number(match[1]);
  }
  return undefined;
}

function loadCanvasImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

function roundedImage(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const radius = 24;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.clip();
  const scale = Math.max(w / image.width, h / image.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(
    image,
    (image.width - sw) / 2,
    (image.height - sh) / 2,
    sw,
    sh,
    x,
    y,
    w,
    h,
  );
  ctx.restore();
}

async function createWrappedPng(
  entries: MediaEntry[],
  year: number | 'all',
  label: string,
  ranking: Ranking,
  colour: string,
) {
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 2000;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header treatment follows the existing Media Journal share card.
  ctx.fillStyle = '#1f1f1f';
  ctx.strokeStyle = 'rgba(255,255,255,0.24)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(48, 42, 1504, 400, 54);
  ctx.fill();
  ctx.stroke();
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#07fa9d';
  ctx.font = '700 48px system-ui, sans-serif';
  ctx.fillText('MEDIA JOURNAL', 112, 92);
  ctx.fillStyle = '#f7f7f7';
  ctx.font = '800 116px system-ui, sans-serif';
  ctx.fillText(year === 'all' ? 'MY ALL-TIME' : `MY ${year}`, 112, 158);
  ctx.fillStyle = '#07fa9d';
  ctx.font = '700 54px system-ui, sans-serif';
  ctx.fillText(`${label.toUpperCase()} WRAPPED`, 112, 292);
  ctx.fillStyle = '#bfc2c7';
  ctx.font = '400 30px system-ui, sans-serif';
  ctx.fillText(
    `${ranking === 'top' ? 'TOP' : 'BOTTOM'} 10  •  ${year === 'all' ? 'ALL-TIME' : `${label === 'All Media' ? 'COMPLETED' : 'COMPLETED IN'} ${year}`}`,
    112,
    365,
  );

  const cols = 5;
  const posterW = 260;
  const posterH = 390;
  const gapX = 34;
  const startX = (canvas.width - (cols * posterW + (cols - 1) * gapX)) / 2;
  const rowTop = [500, 1210];
  const imageResults = await Promise.all(
    entries.map((entry) => {
      const url = imageUrl(entry);
      return url ? loadCanvasImage(url) : Promise.resolve(null);
    }),
  );

  entries.forEach((entry, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = startX + col * (posterW + gapX);
    const y = rowTop[row] ?? 1210;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 56px system-ui, sans-serif';
    ctx.fillText(`${index + 1}.`, x + posterW / 2, y - 76);
    const poster = imageResults[index];
    if (poster) {
      roundedImage(ctx, poster, x, y, posterW, posterH);
    } else {
      ctx.fillStyle = 'rgba(20,20,20,0.88)';
      ctx.beginPath();
      ctx.roundRect(x, y, posterW, posterH, 24);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 25px system-ui, sans-serif';
      ctx.fillText('Artwork unavailable', x + posterW / 2, y + posterH / 2);
    }
    ctx.fillStyle = '#e50918';
    ctx.beginPath();
    ctx.roundRect(x + 12, y + posterH - 22, posterW - 24, 100, 50);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 64px system-ui, sans-serif';
    ctx.fillText((entry.rating ?? 0).toFixed(1), x + posterW / 2, y + posterH + 2);
  });

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1f1f1f';
  ctx.strokeStyle = 'rgba(255,255,255,0.24)';
  ctx.beginPath();
  ctx.roundRect(48, 1900, 1504, 66, 34);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#07fa9d';
  ctx.font = '700 30px system-ui, sans-serif';
  ctx.fillText('MEDIA JOURNAL', 110, 1917);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#bfc2c7';
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.fillText('YOUR YEAR IN MEDIA', 1490, 1920);
  return canvas;
}

export default function MediaWrappedPage() {
  const entries = useLiveQuery(() => db.mediaEntries.toArray(), []) ?? [];
  const mediaTypes = useLiveQuery(() => db.mediaTypes.toArray(), []) ?? [];
  const [year, setYear] = useState<number | 'all'>(new Date().getFullYear());
  const [mediaTypeId, setMediaTypeId] = useState('film');
  const [ranking, setRanking] = useState<Ranking>('top');
  const [scope, setScope] = useState<Scope>('completed');
  const [excludeRewatches, setExcludeRewatches] = useState(true);
  const [month, setMonth] = useState('');
  const [releaseYears, setReleaseYears] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>(['completed']);
  const [excludedStatuses, setExcludedStatuses] = useState<string[]>([]);
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [excludedTypeIds, setExcludedTypeIds] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [excludedTags, setExcludedTags] = useState<string[]>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const [excludedGenres, setExcludedGenres] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [excludedSources, setExcludedSources] = useState<string[]>([]);
  const [ratings, setRatings] = useState<string[]>([]);
  const [watchedWith, setWatchedWith] = useState<string[]>([]);
  const [excludedWatchedWith, setExcludedWatchedWith] = useState<string[]>([]);
  const [recommendedBy, setRecommendedBy] = useState<string[]>([]);
  const [excludedRecommendedBy, setExcludedRecommendedBy] = useState<string[]>([]);
  const [searchText, setSearchText] = useState('');
  const [generated, setGenerated] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const years = useMemo(() => {
    const values = entries
      .filter((entry) => entry.status === 'completed' && entry.completedDate)
      .map((entry) => Number(entry.completedDate!.slice(0, 4)))
      .filter(Number.isFinite);
    return [...new Set([new Date().getFullYear(), ...values])].sort((a, b) => b - a);
  }, [entries]);

  const selectedType = mediaTypes.find((type) => type.id === mediaTypeId);
  const isAll = mediaTypeId === 'all';
  const accent = isAll ? ALL_COLOUR : (selectedType?.colour ?? ALL_COLOUR);
  const label = isAll ? 'All Media' : (selectedType?.displayName ?? 'Media');
  const optionsFrom = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
  const tagOptions = optionsFrom(entries.flatMap((entry) => entry.tags ?? []));
  const genreOptions = optionsFrom(entries.flatMap((entry) => entry.genres ?? []));
  const sourceOptions = optionsFrom(
    entries.map((entry) => String(entry.metadata.source ?? '')),
  );
  const watchedWithOptions = optionsFrom(
    entries.flatMap((entry) => {
      const v = entry.watchedWith;
      return Array.isArray(v) ? v.map(String) : typeof v === 'string' ? [v] : [];
    }),
  );
  const recommendedByOptions = optionsFrom(
    entries.flatMap((entry) => {
      const v = entry.recommendedBy;
      return Array.isArray(v) ? v.map(String) : typeof v === 'string' ? [v] : [];
    }),
  );
  const releaseYearOptions = optionsFrom(
    entries.map((entry) => {
      const v = releaseYear(entry);
      return v === undefined ? '' : String(v);
    }),
  );
  const ratingOptions = optionsFrom(
    entries.map((entry) => (entry.rating === undefined ? '' : String(entry.rating))),
  );
  const rankedEntries = useMemo(() => {
    // Deduplicate inside the selected completion period. For each title and
    // media type, retain the most recently completed entry and its rating.
    const latestByTitleAndType = new Map<string, MediaEntry>();
    entries.forEach((entry) => {
      // Apply this before deduplication so excluding repeat consumptions keeps
      // the original first-time entry instead of dropping the title entirely.
      if (excludeRewatches && entry.repeatConsumption) return;
      const completed = entry.completedDate ? new Date(entry.completedDate) : undefined;
      if (!completed || Number.isNaN(completed.getTime())) return;
      if (year !== 'all' && completed.getFullYear() !== year) return;

      const key = `${entry.mediaType}::${entry.title.trim().toLocaleLowerCase()}`;
      const existing = latestByTitleAndType.get(key);
      const existingDate = existing?.completedDate
        ? new Date(existing.completedDate).getTime()
        : Number.NEGATIVE_INFINITY;
      if (!existing || completed.getTime() >= existingDate) {
        latestByTitleAndType.set(key, entry);
      }
    });

    const eligible = [...latestByTitleAndType.values()].filter((entry) => {
      const completed = new Date(entry.completedDate!);
      if (
        (statuses.length > 0 && !statuses.includes(entry.status)) ||
        excludedStatuses.includes(entry.status)
      )
        return false;
      if (month && String(completed.getMonth() + 1) !== month) return false;
      if (typeIds.length && !typeIds.includes(entry.mediaType)) return false;
      if (excludedTypeIds.includes(entry.mediaType)) return false;
      if (!isAll && entry.mediaType !== mediaTypeId) return false;
      const released = releaseYear(entry);
      if (scope === 'released' && year !== 'all' && released !== year) return false;
      if (
        releaseYears.length &&
        !releaseYears.includes(released === undefined ? 'unknown' : String(released))
      )
        return false;
      if (tags.length && !tags.every((v) => (entry.tags ?? []).includes(v))) return false;
      if (excludedTags.some((v) => (entry.tags ?? []).includes(v))) return false;
      if (genres.length && !genres.every((v) => (entry.genres ?? []).includes(v)))
        return false;
      if (excludedGenres.some((v) => (entry.genres ?? []).includes(v))) return false;
      if (sources.length && !sources.includes(String(entry.metadata.source ?? '')))
        return false;
      if (excludedSources.includes(String(entry.metadata.source ?? ''))) return false;
      if (
        ratings.length &&
        !ratings.includes(entry.rating === undefined ? 'none' : String(entry.rating))
      )
        return false;
      // Watched With is stored on the entry itself (not in metadata).
      // Keep this aligned with the options list above, which also reads entry.watchedWith.
      const w = entry.watchedWith;
      const wv = Array.isArray(w) ? w.map(String) : typeof w === 'string' ? [w] : [];
      if (watchedWith.length && !watchedWith.some((v) => wv.includes(v))) return false;
      if (excludedWatchedWith.some((v) => wv.includes(v))) return false;
      const r = entry.metadata.recommendedBy;
      const rv = Array.isArray(r) ? r.map(String) : typeof r === 'string' ? [r] : [];
      if (recommendedBy.length && !recommendedBy.some((v) => rv.includes(v)))
        return false;
      if (excludedRecommendedBy.some((v) => rv.includes(v))) return false;
      if (searchText && !entry.title.toLowerCase().includes(searchText.toLowerCase()))
        return false;
      return entry.rating !== undefined;
    });
    eligible.sort((a, b) =>
      ranking === 'top'
        ? (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title)
        : (a.rating ?? 0) - (b.rating ?? 0) || a.title.localeCompare(b.title),
    );
    return eligible.slice(0, 10);
  }, [
    entries,
    year,
    isAll,
    mediaTypeId,
    scope,
    excludeRewatches,
    ranking,
    month,
    releaseYears,
    statuses,
    excludedStatuses,
    typeIds,
    tags,
    genres,
    sources,
    ratings,
    watchedWith,
    recommendedBy,
    searchText,
    excludedTypeIds,
    excludedTags,
    excludedGenres,
    excludedSources,
    excludedWatchedWith,
    excludedRecommendedBy,
  ]);

  const generate = () => {
    setGenerated(true);
    setError('');
  };
  const exportPng = async () => {
    setExporting(true);
    setError('');
    try {
      const canvas = await createWrappedPng(rankedEntries, year, label, ranking, accent);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (value) =>
            value ? resolve(value) : reject(new Error('Could not create PNG.')),
          'image/png',
        ),
      );
      const file = new File(
        [blob],
        `media-journal-${year === 'all' ? 'all-time' : year}-wrapped.png`,
        {
          type: 'image/png',
        },
      );
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `My ${year === 'all' ? 'All-time' : year} ${label} Wrapped`,
        });
      } else {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = file.name;
        anchor.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') setError(err.message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Box sx={{ pb: 4 }}>
      <Typography variant="h6" component="h1" fontWeight={600}>
        Media Wrapped
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>
        Create a shareable snapshot of your best or worst media of the year.
      </Typography>

      <Stack spacing={2.5}>
        <TextField
          size="small"
          label="Search titles"
          value={searchText}
          onChange={(event) => {
            setSearchText(event.target.value);
            setGenerated(false);
          }}
        />
        <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1}>
          <FilterChip
            label="Year"
            value={year === 'all' ? 'all' : String(year)}
            options={[
              { label: 'All-time', value: 'all' },
              ...years.map((value): FilterChipOption => ({
                label: String(value),
                value: String(value),
              })),
            ]}
            onChange={(value) => {
              if (value) setYear(value === 'all' ? 'all' : Number(value));
              setGenerated(false);
            }}
          />
          <FilterChip
            label="Month"
            value={month || undefined}
            options={[
              { label: 'Any month', value: 'any' },
              ...Array.from({ length: 12 }, (_, i): FilterChipOption => ({
                label: new Date(2000, i, 1).toLocaleString('en-GB', { month: 'long' }),
                value: String(i + 1),
              })),
            ]}
            onChange={(value) => {
              setMonth(value === 'any' ? '' : (value ?? ''));
              setGenerated(false);
            }}
          />
          <MultiFilterChip
            label="Status"
            value={{ include: statuses, exclude: excludedStatuses }}
            options={[
              { label: 'Wishlist', value: 'wishlist' },
              { label: 'In Progress', value: 'in_progress' },
              { label: 'Completed', value: 'completed' },
            ]}
            onChange={(value: TriStateSelection) => {
              setStatuses(value.include);
              setExcludedStatuses(value.exclude);
              setGenerated(false);
            }}
          />
          <FilterChip
            label="Media"
            value={mediaTypeId}
            options={[
              { label: 'All Media', value: 'all' },
              ...mediaTypes.map((type): FilterChipOption => ({
                label: type.displayName,
                value: type.id,
              })),
            ]}
            onChange={(value) => {
              setMediaTypeId(value ?? 'all');
              setGenerated(false);
            }}
          />
          <MultiFilterChip
            label="Type"
            value={{ include: typeIds, exclude: excludedTypeIds }}
            options={mediaTypes.map((type): FilterChipOption => ({
              label: type.displayName,
              value: type.id,
            }))}
            onChange={(value: TriStateSelection) => {
              setTypeIds(value.include);
              setExcludedTypeIds(value.exclude);
              setGenerated(false);
            }}
          />
          <MultiFilterChip
            label="Source"
            value={{ include: sources, exclude: excludedSources }}
            options={sourceOptions.map((value): FilterChipOption => ({
              label: value,
              value,
            }))}
            onChange={(value: TriStateSelection) => {
              setSources(value.include);
              setExcludedSources(value.exclude);
              setGenerated(false);
            }}
          />
          <FilterChip
            label="Rating"
            value={ratings[0]}
            options={[
              ...ratingOptions.map((value): FilterChipOption => ({
                label: value,
                value,
              })),
              { label: 'Unrated', value: 'none' },
            ]}
            onChange={(value) => {
              setRatings(value ? [value] : []);
              setGenerated(false);
            }}
          />
          <MultiFilterChip
            label="Genre"
            value={{ include: genres, exclude: excludedGenres }}
            options={genreOptions.map((value): FilterChipOption => ({
              label: value,
              value,
            }))}
            onChange={(value: TriStateSelection) => {
              setGenres(value.include);
              setExcludedGenres(value.exclude);
              setGenerated(false);
            }}
          />
          <MultiFilterChip
            label="Tag"
            value={{ include: tags, exclude: excludedTags }}
            options={tagOptions.map((value): FilterChipOption => ({
              label: value,
              value,
            }))}
            onChange={(value: TriStateSelection) => {
              setTags(value.include);
              setExcludedTags(value.exclude);
              setGenerated(false);
            }}
          />
          <FilterChip
            label="Release Year"
            value={releaseYears[0]}
            options={[
              ...releaseYearOptions.map((value): FilterChipOption => ({
                label: value,
                value,
              })),
              { label: 'Unknown', value: 'unknown' },
            ]}
            onChange={(value) => {
              setReleaseYears(value ? [value] : []);
              setGenerated(false);
            }}
          />
          <MultiFilterChip
            label="Watched With"
            value={{ include: watchedWith, exclude: excludedWatchedWith }}
            options={watchedWithOptions.map((value): FilterChipOption => ({
              label: value,
              value,
            }))}
            onChange={(value: TriStateSelection) => {
              setWatchedWith(value.include);
              setExcludedWatchedWith(value.exclude);
              setGenerated(false);
            }}
          />
          <MultiFilterChip
            label="Recommended By"
            value={{ include: recommendedBy, exclude: excludedRecommendedBy }}
            options={recommendedByOptions.map((value): FilterChipOption => ({
              label: value,
              value,
            }))}
            onChange={(value: TriStateSelection) => {
              setRecommendedBy(value.include);
              setExcludedRecommendedBy(value.exclude);
              setGenerated(false);
            }}
          />
        </Stack>
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Ranking
          </Typography>
          <ToggleButtonGroup
            exclusive
            fullWidth
            size="large"
            value={ranking}
            onChange={(_, value: Ranking | null) => {
              if (value) {
                setRanking(value);
                setGenerated(false);
              }
            }}
          >
            <ToggleButton value="top">Top 10</ToggleButton>
            <ToggleButton value="bottom">Bottom 10</ToggleButton>
          </ToggleButtonGroup>
        </Box>

        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Include
          </Typography>
          <ToggleButtonGroup
            exclusive
            fullWidth
            size="small"
            value={scope}
            onChange={(_, value: Scope | null) => {
              if (value) {
                setScope(value);
                setGenerated(false);
              }
            }}
          >
            <ToggleButton value="completed">Everything completed</ToggleButton>
            <ToggleButton value="released">Released this year</ToggleButton>
          </ToggleButtonGroup>
          <FormControlLabel
            sx={{ mt: 1, ml: 0 }}
            control={
              <Switch
                checked={excludeRewatches}
                onChange={(event) => {
                  setExcludeRewatches(event.target.checked);
                  setGenerated(false);
                }}
              />
            }
            label="Exclude rewatches"
          />
          <Typography
            variant="caption"
            color="text.secondary"
            display="block"
            sx={{ mt: 0.5 }}
          >
            Released this year only includes entries both released and completed in{' '}
            {year === 'all' ? 'the selected year' : year}.
          </Typography>
        </Box>

        <Button
          variant="contained"
          onClick={generate}
          startIcon={<AutoAwesomeOutlinedIcon />}
          sx={{
            bgcolor: accent,
            '&:hover': { bgcolor: accent, filter: 'brightness(0.9)' },
          }}
        >
          Generate Wrapped
        </Button>

        {generated && (
          <Stack spacing={2}>
            <Alert
              severity={
                rankedEntries.length === 0
                  ? 'info'
                  : rankedEntries.length < 10
                    ? 'warning'
                    : 'success'
              }
            >
              {rankedEntries.length === 0
                ? 'No rated completed entries match these settings.'
                : `Your ${ranking === 'top' ? 'Top' : 'Bottom'} ${rankedEntries.length} ${label.toLowerCase()} ${year === 'all' ? 'of all time' : `for ${year}`}.`}
            </Alert>
            {rankedEntries.length > 0 && (
              <>
                <Paper
                  variant="outlined"
                  sx={{
                    p: 1.5,
                    bgcolor: '#1f1f1f',
                    borderRadius: 3,
                    borderColor: 'rgba(255,255,255,0.24)',
                  }}
                >
                  <Box
                    sx={{
                      p: 2,
                      borderRadius: 2,
                      bgcolor: '#1f1f1f',
                      color: '#fff',
                      border: '1px solid rgba(255,255,255,.24)',
                    }}
                  >
                    <Typography
                      sx={{ color: '#07fa9d', fontWeight: 800, letterSpacing: 1 }}
                    >
                      MEDIA JOURNAL
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: { xs: 38, sm: 52 },
                        fontWeight: 900,
                        lineHeight: 1.1,
                      }}
                    >
                      MY {year === 'all' ? 'ALL-TIME' : year}
                    </Typography>
                    <Typography sx={{ color: '#07fa9d', fontWeight: 800, fontSize: 22 }}>
                      {label.toUpperCase()} WRAPPED
                    </Typography>
                    <Typography variant="caption" sx={{ opacity: 0.8 }}>
                      {ranking === 'top' ? 'TOP' : 'BOTTOM'} 10 •{' '}
                      {scope === 'released' ? 'RELEASED & COMPLETED' : 'COMPLETED'}{' '}
                      {year === 'all' ? 'ALL-TIME' : `IN ${year}`}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                      gap: { xs: 0.75, sm: 1.5 },
                      p: { xs: 1, sm: 2 },
                      bgcolor: accent,
                      borderRadius: 2,
                    }}
                  >
                    {rankedEntries.map((entry, index) => {
                      const type = mediaTypes.find((item) => item.id === entry.mediaType);
                      const src = getEntryImageUrl(entry, 'poster');
                      return (
                        <Box key={entry.id} sx={{ minWidth: 0, textAlign: 'center' }}>
                          <Typography
                            sx={{
                              color: 'white',
                              fontWeight: 800,
                              fontSize: { xs: 16, sm: 24 },
                              mb: 0.5,
                            }}
                          >
                            {index + 1}.
                          </Typography>
                          {src ? (
                            <Box
                              component="img"
                              src={src}
                              alt={entry.title}
                              sx={{
                                display: 'block',
                                width: '100%',
                                aspectRatio: '2 / 3',
                                objectFit: 'cover',
                                borderRadius: 1.5,
                                border: '1px solid rgba(255,255,255,.35)',
                              }}
                            />
                          ) : (
                            <Box
                              sx={{
                                width: '100%',
                                aspectRatio: '2 / 3',
                                borderRadius: 1.5,
                                bgcolor: 'rgba(0,0,0,.35)',
                                display: 'grid',
                                placeItems: 'center',
                                p: 0.5,
                              }}
                            >
                              <Typography variant="caption">{entry.title}</Typography>
                            </Box>
                          )}
                          <Box
                            sx={{
                              mt: 0.5,
                              py: 0.5,
                              borderRadius: 5,
                              bgcolor: '#e50918',
                              color: '#fff',
                              fontWeight: 900,
                              fontSize: { xs: 12, sm: 18 },
                            }}
                          >
                            {entry.rating?.toFixed(1)}
                          </Box>
                          {isAll && (
                            <Typography
                              variant="caption"
                              sx={{ color: type?.colour ?? 'white' }}
                            >
                              {type?.displayName}
                            </Typography>
                          )}
                        </Box>
                      );
                    })}
                  </Box>
                  <Box
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      bgcolor: '#1f1f1f',
                      borderRadius: 2,
                      px: 2,
                      py: 1,
                    }}
                  >
                    <Typography sx={{ color: '#07fa9d', fontWeight: 800 }}>
                      MEDIA JOURNAL
                    </Typography>
                    <Typography variant="caption" color="grey.400">
                      YOUR YEAR IN MEDIA
                    </Typography>
                  </Box>
                </Paper>
                <Button
                  variant="contained"
                  startIcon={<DownloadOutlinedIcon />}
                  onClick={() => void exportPng()}
                  disabled={exporting}
                  sx={{
                    bgcolor: accent,
                    '&:hover': { bgcolor: accent, filter: 'brightness(0.9)' },
                  }}
                >
                  {exporting ? 'Preparing image…' : 'Share / Save PNG'}
                </Button>
              </>
            )}
          </Stack>
        )}
        {error && <Alert severity="error">{error}</Alert>}
      </Stack>
    </Box>
  );
}
