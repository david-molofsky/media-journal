import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  LinearProgress,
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
import { db } from '@/services/database/db';
import type {
  ComicEvent,
  ComicEventIssue,
  ComicEventIssueKind,
} from '@/models/ComicEvent';

const ORANGE = '#f28c28';
const now = () => new Date().toISOString();
const makeId = () => crypto.randomUUID();

export default function ComicEventsPage() {
  const events = useLiveQuery(() => db.comicEvents.toArray(), []) ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = events.find((event) => event.id === selectedId) ?? null;
  const issues =
    useLiveQuery(
      () =>
        selectedId
          ? db.comicEventIssues.where('eventId').equals(selectedId).sortBy('order')
          : Promise.resolve([] as ComicEventIssue[]),
      [selectedId],
    ) ?? [];
  const entries = useLiveQuery(() => db.mediaEntries.toArray(), []) ?? [];
  const [eventDialog, setEventDialog] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [publisher, setPublisher] = useState('Marvel');
  const [eventYear, setEventYear] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [issueDialog, setIssueDialog] = useState<ComicEventIssue | null>(null);
  const [completedDate, setCompletedDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [rating, setRating] = useState('');
  const [error, setError] = useState('');

  const linkedIds = useMemo(() => new Set(entries.map((entry) => entry.id)), [entries]);
  const completedCount = issues.filter(
    (issue) => issue.linkedEntryId && linkedIds.has(issue.linkedEntryId),
  ).length;

  const createEvent = async () => {
    if (!eventTitle.trim()) return;
    const event: ComicEvent = {
      id: makeId(),
      title: eventTitle.trim(),
      publisher: publisher.trim() || undefined,
      year: eventYear ? Number(eventYear) : undefined,
      createdAt: now(),
      updatedAt: now(),
    };
    await db.comicEvents.add(event);
    setEventDialog(false);
    setEventTitle('');
    setEventYear('');
    setSelectedId(event.id);
  };

  const addBulk = async () => {
    if (!selected || !bulkText.trim()) return;
    const lines = bulkText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const parsed = lines.map((line, index) => {
      const match = line.match(/^(.*?)\s+#?([\w.-]+)$/);
      return {
        id: makeId(),
        eventId: selected.id,
        order: issues.length + index + 1,
        seriesTitle: (match?.[1] ?? line).trim(),
        issueNumber: match?.[2] ?? '',
        publisher: selected.publisher,
        year: selected.year,
        kind: 'main_event' as ComicEventIssueKind,
        createdAt: now(),
        updatedAt: now(),
      };
    });
    await db.comicEventIssues.bulkAdd(parsed);
    setBulkText('');
  };

  const moveIssue = async (issue: ComicEventIssue, direction: -1 | 1) => {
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

  const saveIssue = async () => {
    if (!issueDialog) return;
    const issue = issueDialog;
    const existing = issue.linkedEntryId
      ? await db.mediaEntries.get(issue.linkedEntryId)
      : undefined;
    if (existing) {
      setError('This issue is already linked to a journal entry.');
      return;
    }
    const id = makeId();
    const date = completedDate || new Date().toISOString().slice(0, 10);
    const entry = {
      id,
      title: issue.seriesTitle,
      mediaType: 'comic',
      status: 'completed' as const,
      completedDate: date,
      completedYear: Number(date.slice(0, 4)),
      rating: rating ? Number(rating) : undefined,
      repeatConsumption: false,
      notes: issue.issueTitle || undefined,
      tags: [],
      genres: [],
      watchedWith: [],
      recommendedBy: [],
      metadata: {
        series: issue.seriesTitle,
        issueStart: Number.isFinite(Number(issue.issueNumber))
          ? Number(issue.issueNumber)
          : 0,
        publisher: issue.publisher || selected?.publisher || '',
        eventStartYear: issue.year || '',
        issueLabel: issue.issueNumber,
        issueTitle: issue.issueTitle || '',
        comicEventId: issue.eventId,
        comicEventIssueId: issue.id,
        comicEventTitle: selected?.title || '',
      },
      createdAt: now(),
      updatedAt: now(),
    };
    await db.transaction('rw', db.mediaEntries, db.comicEventIssues, async () => {
      await db.mediaEntries.add(entry);
      await db.comicEventIssues.update(issue.id, { linkedEntryId: id, updatedAt: now() });
    });
    setIssueDialog(null);
    setRating('');
    setError('');
  };

  const deleteEvent = async () => {
    if (!selected) return;
    await db.transaction('rw', db.comicEvents, db.comicEventIssues, async () => {
      await db.comicEvents.delete(selected.id);
      await db.comicEventIssues.where('eventId').equals(selected.id).delete();
    });
    setSelectedId(null);
  };

  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, pb: 10, maxWidth: 900, mx: 'auto' }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" mb={2}>
        <Box>
          <Typography variant="h5" fontWeight={700}>
            Comic Events
          </Typography>
          <Typography color="text.secondary">
            Track event reading orders and issue progress.
          </Typography>
        </Box>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={() => setEventDialog(true)}
          sx={{ bgcolor: ORANGE, color: '#171717', '&:hover': { bgcolor: '#d97716' } }}
        >
          New event
        </Button>
      </Stack>

      {!selected ? (
        <Stack spacing={1.5}>
          {events.length === 0 && (
            <Alert severity="info">
              Create a comic event, then add its issues in reading order.
            </Alert>
          )}
          {events.map((event) => (
            <Paper
              key={event.id}
              variant="outlined"
              sx={{ p: 2, cursor: 'pointer' }}
              onClick={() => setSelectedId(event.id)}
            >
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography fontWeight={700}>{event.title}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {[event.publisher, event.year].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
                <Chip
                  label="Open"
                  size="small"
                  sx={{ bgcolor: 'rgba(242,140,40,.16)', color: ORANGE }}
                />
              </Stack>
            </Paper>
          ))}
        </Stack>
      ) : (
        <Stack spacing={2}>
          <Button
            onClick={() => setSelectedId(null)}
            sx={{ alignSelf: 'flex-start', color: ORANGE }}
          >
            ← All events
          </Button>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
              <Box>
                <Typography variant="h5" fontWeight={700}>
                  {selected.title}
                </Typography>
                <Typography color="text.secondary">
                  {[selected.publisher, selected.year].filter(Boolean).join(' · ')} ·{' '}
                  {issues.length} issues
                </Typography>
              </Box>
              <IconButton aria-label="Delete event" onClick={deleteEvent}>
                <DeleteOutlineIcon />
              </IconButton>
            </Stack>
            <Box sx={{ mt: 2 }}>
              <Stack direction="row" justifyContent="space-between">
                <Typography variant="body2">Reading progress</Typography>
                <Typography variant="body2">
                  {completedCount} / {issues.length}
                </Typography>
              </Stack>
              <LinearProgress
                variant="determinate"
                value={issues.length ? (completedCount / issues.length) * 100 : 0}
                sx={{
                  mt: 1,
                  height: 8,
                  borderRadius: 4,
                  '& .MuiLinearProgress-bar': { bgcolor: ORANGE },
                }}
              />
            </Box>
          </Paper>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography fontWeight={700} mb={1}>
              Bulk add comics
            </Typography>
            <TextField
              multiline
              minRows={3}
              fullWidth
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'New Avengers #40\nMighty Avengers #12\nSecret Invasion #1'}
              helperText="One issue per line. Format: Series Title #Issue Number"
            />
            <Button
              sx={{
                mt: 1,
                bgcolor: ORANGE,
                color: '#171717',
                '&:hover': { bgcolor: '#d97716' },
              }}
              variant="contained"
              onClick={addBulk}
              disabled={!bulkText.trim()}
            >
              Import issues
            </Button>
          </Paper>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography fontWeight={700} mb={1}>
              Reading order
            </Typography>
            {issues.length === 0 && (
              <Typography color="text.secondary" variant="body2">
                No issues added yet.
              </Typography>
            )}
            {issues.map((issue, index) => {
              const isRead = Boolean(
                issue.linkedEntryId && linkedIds.has(issue.linkedEntryId),
              );
              return (
                <Box key={issue.id}>
                  <Stack direction="row" spacing={1} alignItems="center" py={1}>
                    <Typography color="text.secondary" sx={{ minWidth: 24 }}>
                      {String(index + 1).padStart(2, '0')}
                    </Typography>
                    <Box flex={1} minWidth={0}>
                      <Typography fontWeight={600}>
                        {issue.seriesTitle} #{issue.issueNumber}
                      </Typography>
                      <Stack direction="row" spacing={1}>
                        <Chip
                          size="small"
                          label={issue.kind === 'main_event' ? 'Main Event' : 'Tie-in'}
                          sx={{
                            bgcolor:
                              issue.kind === 'main_event'
                                ? 'rgba(242,140,40,.16)'
                                : 'action.selected',
                            color:
                              issue.kind === 'main_event' ? ORANGE : 'text.secondary',
                          }}
                        />
                        {isRead && <Chip size="small" color="success" label="Read" />}
                      </Stack>
                    </Box>
                    <IconButton
                      size="small"
                      aria-label="Move issue up"
                      disabled={index === 0}
                      onClick={() => void moveIssue(issue, -1)}
                    >
                      <ArrowUpwardIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      aria-label="Move issue down"
                      disabled={index === issues.length - 1}
                      onClick={() => void moveIssue(issue, 1)}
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
                      sx={{ width: 112 }}
                    >
                      <MenuItem value="main_event">Main event</MenuItem>
                      <MenuItem value="tie_in">Tie-in</MenuItem>
                    </TextField>
                    {!isRead && (
                      <Button
                        size="small"
                        onClick={() => {
                          setCompletedDate(new Date().toISOString().slice(0, 10));
                          setIssueDialog(issue);
                        }}
                        sx={{ color: ORANGE }}
                      >
                        Read
                      </Button>
                    )}
                  </Stack>
                  {index < issues.length - 1 && <Divider />}
                </Box>
              );
            })}
          </Paper>
        </Stack>
      )}

      <Dialog
        open={eventDialog}
        onClose={() => setEventDialog(false)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>New comic event</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              autoFocus
              label="Event title"
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
            />
            <TextField
              label="Publisher"
              value={publisher}
              onChange={(e) => setPublisher(e.target.value)}
            />
            <TextField
              label="Year"
              type="number"
              value={eventYear}
              onChange={(e) => setEventYear(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEventDialog(false)}>Cancel</Button>
          <Button
            onClick={createEvent}
            disabled={!eventTitle.trim()}
            sx={{ color: ORANGE }}
          >
            Create
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={Boolean(issueDialog)}
        onClose={() => setIssueDialog(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>Review completed issue</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {issueDialog && (
              <Typography fontWeight={700}>
                {issueDialog.seriesTitle} #{issueDialog.issueNumber}
              </Typography>
            )}
            <Alert severity="info">
              This creates a normal completed Comic entry and links it to this event.
            </Alert>
            <TextField
              label="Completion date"
              type="date"
              value={completedDate}
              onChange={(e) => setCompletedDate(e.target.value)}
              InputLabelProps={{ shrink: true }}
            />
            <TextField
              select
              label="Rating (optional)"
              value={rating}
              onChange={(e) => setRating(e.target.value)}
            >
              <MenuItem value="">Not rated</MenuItem>
              {[
                1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5,
                10,
              ].map((value) => (
                <MenuItem key={value} value={value}>
                  {value}/10
                </MenuItem>
              ))}
            </TextField>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIssueDialog(null)}>Cancel</Button>
          <Button onClick={() => void saveIssue()} sx={{ color: ORANGE }}>
            Create entry & mark read
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
