import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
import { db } from '@/services/database/db';
import type { ComicEventIssue, ComicEventIssueKind } from '@/models/ComicEvent';

const now = () => new Date().toISOString();
const makeId = () => crypto.randomUUID();

interface Props {
  eventId: string;
  publisher?: string;
  year?: number;
  eventTitle: string;
}

export function ComicEventReadingList({ eventId, publisher, year, eventTitle }: Props) {
  const issues =
    useLiveQuery(
      () => db.comicEventIssues.where('eventId').equals(eventId).sortBy('order'),
      [eventId],
    ) ?? [];
  const [quickAdd, setQuickAdd] = useState('');
  const [seriesTitle, setSeriesTitle] = useState('');
  const [issueNumber, setIssueNumber] = useState('');
  const [issueTitle, setIssueTitle] = useState('');
  const [issuePublisher, setIssuePublisher] = useState(publisher ?? '');
  const [issueYear, setIssueYear] = useState(year ? String(year) : '');
  const [kind, setKind] = useState<ComicEventIssueKind>('main_event');
  const [showManual, setShowManual] = useState(false);
  const [markingIssue, setMarkingIssue] = useState<ComicEventIssue | null>(null);
  const [completedDate, setCompletedDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [rating, setRating] = useState('');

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
      createdAt: now(),
      updatedAt: now(),
    });
    setSeriesTitle('');
    setIssueNumber('');
    setIssueTitle('');
    setShowManual(false);
  };

  const saveAsCompletedEntry = async () => {
    if (!markingIssue) return;
    const issue = markingIssue;
    const id = makeId();
    const date = completedDate || new Date().toISOString().slice(0, 10);
    const stamp = now();
    const numericIssue = Number(issue.issueNumber);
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
        comicSubtype: 'Issues',
        series: issue.seriesTitle,
        issueStart: Number.isFinite(numericIssue) ? numericIssue : 0,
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
      await db.comicEventIssues.update(issue.id, { linkedEntryId: id, updatedAt: stamp });
    });
    setMarkingIssue(null);
    setRating('');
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

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Box>
          <Typography fontWeight={700}>Event reading list</Typography>
          <Typography variant="body2" color="text.secondary">
            Add main-event issues and tie-ins, then arrange them in reading order.
          </Typography>
        </Box>
        <TextField
          label="Quick add comics"
          multiline
          minRows={3}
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
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Typography fontWeight={600}>Reading order ({issues.length})</Typography>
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
            />
            <Stack direction="row" spacing={1}>
              <TextField
                label="Issue number"
                value={issueNumber}
                onChange={(e) => setIssueNumber(e.target.value)}
              />
              <TextField
                label="Issue title (optional)"
                fullWidth
                value={issueTitle}
                onChange={(e) => setIssueTitle(e.target.value)}
              />
            </Stack>
            <Stack direction="row" spacing={1}>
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
              />
            </Stack>
            <TextField
              select
              label="Classification"
              value={kind}
              onChange={(e) => setKind(e.target.value as ComicEventIssueKind)}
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
        {!issues.length && (
          <Alert severity="info" variant="outlined">
            No comics added yet. Use Quick add or add an individual comic.
          </Alert>
        )}
        {issues.map((issue, index) => (
          <Box key={issue.id}>
            <Stack direction="row" spacing={1} alignItems="center">
              <Typography color="text.secondary" sx={{ minWidth: 24 }}>
                {index + 1}.
              </Typography>
              <Box flex={1} minWidth={0}>
                <Typography fontWeight={600}>
                  {issue.seriesTitle}
                  {issue.issueNumber ? ` #${issue.issueNumber}` : ''}
                </Typography>
                <Stack direction="row" spacing={0.75} alignItems="center">
                  <Chip
                    size="small"
                    label={issue.kind === 'main_event' ? 'Main Event' : 'Tie-in'}
                    color={issue.kind === 'main_event' ? 'warning' : 'default'}
                  />
                  {issue.linkedEntryId && (
                    <Chip size="small" label="In journal" color="success" />
                  )}
                  {issue.issueTitle && (
                    <Typography variant="caption" color="text.secondary">
                      {issue.issueTitle}
                    </Typography>
                  )}
                </Stack>
              </Box>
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
                sx={{ width: 112 }}
              >
                <MenuItem value="main_event">Main event</MenuItem>
                <MenuItem value="tie_in">Tie-in</MenuItem>
              </TextField>
              {!issue.linkedEntryId && (
                <Button
                  size="small"
                  onClick={() => {
                    setCompletedDate(new Date().toISOString().slice(0, 10));
                    setMarkingIssue(issue);
                  }}
                >
                  Read
                </Button>
              )}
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
            {index < issues.length - 1 && <Divider sx={{ mt: 1 }} />}
          </Box>
        ))}
      </Stack>
      <Dialog
        open={Boolean(markingIssue)}
        onClose={() => setMarkingIssue(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>Mark comic as read</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {markingIssue && (
              <Typography fontWeight={600}>
                {markingIssue.seriesTitle} #{markingIssue.issueNumber}
              </Typography>
            )}
            <Alert severity="info">
              This creates a normal completed Comic entry in your journal and links it to
              this event.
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
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMarkingIssue(null)}>Cancel</Button>
          <Button onClick={() => void saveAsCompletedEntry()}>
            Create journal entry
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
