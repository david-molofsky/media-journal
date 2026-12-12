import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import { db } from '@/services/database/db';
import { updateEntryStatus } from '@/services/database/entryService';
import type { ComicEventIssue, ComicEventIssueKind } from '@/models/ComicEvent';
import type { EntryStatus, MediaEntry } from '@/models/MediaEntry';

const now = () => new Date().toISOString();
const makeId = () => crypto.randomUUID();
const today = () => new Date().toISOString().slice(0, 10);

interface Props {
  eventId: string;
  publisher?: string;
  year?: number;
  eventTitle: string;
  mode?: 'edit' | 'view';
}

interface IssueWithStatus extends ComicEventIssue {
  status: EntryStatus;
}

export function ComicEventReadingList({
  eventId,
  publisher,
  year,
  eventTitle,
  mode = 'edit',
}: Props) {
  const issues =
    useLiveQuery(async (): Promise<IssueWithStatus[]> => {
      const ordered = await db.comicEventIssues
        .where('eventId')
        .equals(eventId)
        .sortBy('order');
      const linked = await db.mediaEntries.bulkGet(
        ordered
          .map((issue) => issue.linkedEntryId)
          .filter((id): id is string => Boolean(id)),
      );
      const entries = new Map<string, MediaEntry>(
        linked
          .filter((entry): entry is MediaEntry => Boolean(entry))
          .map((entry) => [entry.id, entry] as const),
      );
      return ordered.map((issue) => ({
        ...issue,
        status: issue.linkedEntryId
          ? (entries.get(issue.linkedEntryId)?.status ?? 'wishlist')
          : 'wishlist',
      }));
    }, [eventId]) ?? [];

  const [quickAdd, setQuickAdd] = useState('');
  const [seriesTitle, setSeriesTitle] = useState('');
  const [issueNumber, setIssueNumber] = useState('');
  const [issueTitle, setIssueTitle] = useState('');
  const [issuePublisher, setIssuePublisher] = useState(publisher ?? '');
  const [issueYear, setIssueYear] = useState(year ? String(year) : '');
  const [kind, setKind] = useState<ComicEventIssueKind>('main_event');
  const [showManual, setShowManual] = useState(false);

  const addIssues = async (rows: Array<{ seriesTitle: string; issueNumber: string }>) => {
    const stamp = now();
    const records: ComicEventIssue[] = rows.map((row, index) => ({
      id: makeId(),
      eventId,
      order: issues.length + index + 1,
      seriesTitle: row.seriesTitle,
      issueNumber: row.issueNumber,
      publisher: publisher || undefined,
      year,
      kind: 'main_event',
      createdAt: stamp,
      updatedAt: stamp,
    }));
    if (records.length) await db.comicEventIssues.bulkAdd(records);
  };

  const importQuickAdd = async () => {
    const rows = quickAdd
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const match = line.match(/^(.*?)\s+#?([\w.-]+)$/);
        return {
          seriesTitle: (match?.[1] ?? line).trim(),
          issueNumber: match?.[2] ?? '',
        };
      });
    await addIssues(rows);
    setQuickAdd('');
  };

  const addManual = async () => {
    if (!seriesTitle.trim()) return;
    const stamp = now();
    await db.comicEventIssues.add({
      id: makeId(),
      eventId,
      order: issues.length + 1,
      seriesTitle: seriesTitle.trim(),
      issueNumber: issueNumber.trim(),
      issueTitle: issueTitle.trim() || undefined,
      publisher: issuePublisher.trim() || undefined,
      year: issueYear ? Number(issueYear) : undefined,
      kind,
      createdAt: stamp,
      updatedAt: stamp,
    });
    setSeriesTitle('');
    setIssueNumber('');
    setIssueTitle('');
    setShowManual(false);
  };

  const setIssueStatus = async (
    issue: IssueWithStatus,
    status: 'in_progress' | 'completed',
  ) => {
    const stamp = now();
    const date = status === 'completed' ? today() : undefined;
    const linkedEntry = issue.linkedEntryId
      ? await db.mediaEntries.get(issue.linkedEntryId)
      : undefined;

    if (linkedEntry) {
      await updateEntryStatus(linkedEntry.id, status, date);
    } else {
      const id = makeId();
      const entry: MediaEntry = {
        id,
        title: issue.seriesTitle,
        mediaType: 'comic',
        status,
        ...(status === 'completed'
          ? {
              completedDate: date,
              completedYear: Number((date ?? today()).slice(0, 4)),
              completedAt: stamp,
            }
          : { startedDate: today() }),
        repeatConsumption: false,
        notes: issue.issueTitle || undefined,
        tags: [],
        genres: [],
        watchedWith: [],
        recommendedBy: [],
        metadata: {
          comicSubtype: 'Issues',
          series: issue.seriesTitle,
          issueStart: Number.isFinite(Number(issue.issueNumber))
            ? Number(issue.issueNumber)
            : 0,
          publisher: issue.publisher || publisher || '',
          eventStartYear: issue.year || year || '',
          issueLabel: issue.issueNumber,
          issueTitle: issue.issueTitle || '',
          comicEventId: eventId,
          comicEventIssueId: issue.id,
          comicEventTitle: eventTitle,
        },
        createdAt: stamp,
        updatedAt: stamp,
      };
      await db.transaction('rw', db.mediaEntries, db.comicEventIssues, async () => {
        await db.mediaEntries.add(entry);
        await db.comicEventIssues.update(issue.id, {
          linkedEntryId: id,
          updatedAt: stamp,
        });
      });
    }
  };

  const move = async (issue: ComicEventIssue, direction: -1 | 1) => {
    const index = issues.findIndex((item) => item.id === issue.id);
    const other = issues[index + direction];
    if (!other) return;
    await db.transaction('rw', db.comicEventIssues, async () => {
      await db.comicEventIssues.update(issue.id, {
        order: other.order,
        updatedAt: now(),
      });
      await db.comicEventIssues.update(other.id, {
        order: issue.order,
        updatedAt: now(),
      });
    });
  };

  const completedCount = issues.filter((issue) => issue.status === 'completed').length;
  const progress = issues.length ? Math.round((completedCount / issues.length) * 100) : 0;
  const isView = mode === 'view';

  return (
    <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, minWidth: 0 }}>
      <Stack spacing={1.5}>
        <Box>
          <Typography fontWeight={700}>Reading Order</Typography>
          {isView ? (
            <Typography variant="body2" color="text.secondary">
              {completedCount} of {issues.length} issues finished · {progress}% complete
            </Typography>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Add issues, classify them, then arrange all issues in one continuous reading
              order.
            </Typography>
          )}
        </Box>
        {isView && (
          <Box
            sx={{
              height: 7,
              borderRadius: 5,
              bgcolor: 'action.hover',
              overflow: 'hidden',
            }}
          >
            <Box
              sx={{
                height: '100%',
                width: `${progress}%`,
                bgcolor: '#07fa9d',
                transition: 'width 180ms ease',
              }}
            />
          </Box>
        )}
        {!isView && (
          <>
            <TextField
              label="Quick add comics"
              multiline
              minRows={2}
              fullWidth
              value={quickAdd}
              onChange={(event) => setQuickAdd(event.target.value)}
              placeholder={'New Avengers #40\nMighty Avengers #12\nSecret Invasion #1'}
              helperText="One comic per line: Series Title #Issue Number"
            />
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              disabled={!quickAdd.trim()}
              onClick={() => void importQuickAdd()}
              sx={{
                alignSelf: 'flex-start',
                bgcolor: '#f28c28',
                color: '#171717',
                '&:hover': { bgcolor: '#d97716' },
              }}
            >
              Quick add
            </Button>
            <Divider />
            <Stack
              direction="row"
              alignItems="center"
              justifyContent="space-between"
              flexWrap="wrap"
              gap={1}
            >
              <Typography fontWeight={600}>Issues ({issues.length})</Typography>
              <Button size="small" onClick={() => setShowManual((value) => !value)}>
                Add individual comic
              </Button>
            </Stack>
            {showManual && (
              <Stack spacing={1}>
                <TextField
                  label="Series title"
                  value={seriesTitle}
                  onChange={(e) => setSeriesTitle(e.target.value)}
                  fullWidth
                />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  <TextField
                    label="Issue number"
                    value={issueNumber}
                    onChange={(e) => setIssueNumber(e.target.value)}
                    fullWidth
                  />
                  <TextField
                    label="Issue title (optional)"
                    value={issueTitle}
                    onChange={(e) => setIssueTitle(e.target.value)}
                    fullWidth
                  />
                </Stack>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  <TextField
                    label="Publisher"
                    value={issuePublisher}
                    onChange={(e) => setIssuePublisher(e.target.value)}
                    fullWidth
                  />
                  <TextField
                    label="Year"
                    value={issueYear}
                    onChange={(e) => setIssueYear(e.target.value)}
                    fullWidth
                  />
                </Stack>
                <TextField
                  select
                  label="Classification"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as ComicEventIssueKind)}
                  fullWidth
                >
                  <MenuItem value="main_event">Main Event</MenuItem>
                  <MenuItem value="tie_in">Tie-in</MenuItem>
                </TextField>
                <Stack direction="row" spacing={1}>
                  <Button onClick={() => setShowManual(false)}>Cancel</Button>
                  <Button
                    variant="contained"
                    disabled={!seriesTitle.trim()}
                    onClick={() => void addManual()}
                  >
                    Add comic
                  </Button>
                </Stack>
              </Stack>
            )}
          </>
        )}

        {!issues.length && (
          <Alert severity="info" variant="outlined">
            No comics added yet.
          </Alert>
        )}
        {issues.map((issue, index) => (
          <Box key={issue.id} sx={{ minWidth: 0 }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              alignItems={{ xs: 'stretch', sm: 'center' }}
            >
              <Stack
                direction="row"
                spacing={1}
                alignItems="center"
                sx={{ minWidth: 0, flex: 1 }}
              >
                <Typography
                  color="text.secondary"
                  sx={{ width: 28, flexShrink: 0, fontWeight: 700 }}
                >
                  {String(index + 1).padStart(2, '0')}
                </Typography>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>
                    {issue.seriesTitle}
                    {issue.issueNumber ? ` #${issue.issueNumber}` : ''}
                  </Typography>
                  <Stack
                    direction="row"
                    spacing={0.75}
                    alignItems="center"
                    flexWrap="wrap"
                    useFlexGap
                  >
                    <Chip
                      size="small"
                      label={issue.kind === 'main_event' ? 'Main Event' : 'Tie-in'}
                      sx={{
                        height: 22,
                        bgcolor:
                          issue.kind === 'main_event'
                            ? 'action.selected'
                            : 'rgba(156,39,176,0.14)',
                        color: issue.kind === 'main_event' ? 'text.secondary' : '#ce93d8',
                      }}
                    />
                    {issue.status === 'completed' && (
                      <Chip size="small" color="success" label="Finished" />
                    )}
                    {issue.status === 'in_progress' && (
                      <Chip size="small" color="warning" label="In Progress" />
                    )}
                  </Stack>
                </Box>
              </Stack>

              {isView ? (
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{ pl: { xs: 4.5, sm: 0 }, width: { xs: '100%', sm: 'auto' } }}
                >
                  <Button
                    size="small"
                    fullWidth
                    variant={issue.status === 'in_progress' ? 'contained' : 'outlined'}
                    color="warning"
                    startIcon={<PlayArrowIcon />}
                    disabled={issue.status === 'in_progress'}
                    onClick={() => void setIssueStatus(issue, 'in_progress')}
                  >
                    In Progress
                  </Button>
                  <Button
                    size="small"
                    fullWidth
                    variant={issue.status === 'completed' ? 'contained' : 'outlined'}
                    color="success"
                    startIcon={<CheckCircleOutlineIcon />}
                    disabled={issue.status === 'completed'}
                    onClick={() => void setIssueStatus(issue, 'completed')}
                  >
                    Finished
                  </Button>
                </Stack>
              ) : (
                <Stack
                  direction="row"
                  spacing={0.25}
                  alignItems="center"
                  justifyContent="flex-end"
                >
                  <IconButton
                    size="small"
                    aria-label="Move comic up"
                    disabled={index === 0}
                    onClick={() => void move(issue, -1)}
                  >
                    <ArrowUpwardIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    aria-label="Move comic down"
                    disabled={index === issues.length - 1}
                    onClick={() => void move(issue, 1)}
                  >
                    <ArrowDownwardIcon fontSize="small" />
                  </IconButton>
                  <TextField
                    select
                    size="small"
                    value={issue.kind}
                    onChange={(e) =>
                      void db.comicEventIssues.update(issue.id, {
                        kind: e.target.value as ComicEventIssueKind,
                        updatedAt: now(),
                      })
                    }
                    sx={{ width: 116 }}
                  >
                    <MenuItem value="main_event">Main Event</MenuItem>
                    <MenuItem value="tie_in">Tie-in</MenuItem>
                  </TextField>
                  {!issue.linkedEntryId && (
                    <IconButton
                      size="small"
                      aria-label="Remove comic"
                      onClick={() => void db.comicEventIssues.delete(issue.id)}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  )}
                </Stack>
              )}
            </Stack>
            {index < issues.length - 1 && <Divider sx={{ mt: 1.25 }} />}
          </Box>
        ))}
        {isView && issues.length > 0 && (
          <Alert severity="info" variant="outlined">
            All issues stay in the reading order. Main Event and Tie-in labels identify
            each issue without splitting the sequence.
          </Alert>
        )}
      </Stack>
    </Paper>
  );
}
