import { useState } from 'react';
import dayjs from 'dayjs';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Tooltip from '@mui/material/Tooltip';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Popover from '@mui/material/Popover';
import TextField from '@mui/material/TextField';
import ReplayIcon from '@mui/icons-material/Replay';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import type { MediaEntry, MediaType } from '@/models';
import { getMediaTypeIcon } from '@/utils/mediaTypeIcon';
import { comicIssueCount } from '@/utils/comicIssues';
import { getEntryImageUrl } from '@/utils/entryImage';

/** Position badge shown during Reorder mode — gold for the top 10 per
 * David's emphasis on those slots being precisely settable, neutral
 * grey beyond that. */
const TOP10_BADGE = { bgcolor: '#D4A017', color: '#2A1E00', border: '#D4A017' } as const;
const RANK_BADGE = {
  bgcolor: 'action.hover',
  color: 'text.secondary',
  border: 'divider',
} as const;

/** 30px circular icon buttons for the merged badge/action row (see
 * chat — replaces the old full-width text button row to shrink card
 * height). `primary` mirrors the old `variant="contained"` treatment
 * (Mark finished — the one clearly "forward" action); `outline`
 * mirrors the old `variant="outlined"` treatment (Start tracking /
 * Move to wishlist). Tooltip carries the label that used to be
 * visible text, since these are icon-only now. */
function iconBtnSx(colour: string, variant: 'primary' | 'outline') {
  return {
    width: 30,
    height: 30,
    ...(variant === 'primary'
      ? { bgcolor: colour, color: '#fff', '&:hover': { bgcolor: colour, opacity: 0.85 } }
      : { color: colour, border: `1.5px solid ${colour}` }),
  } as const;
}

interface EntryCardProps {
  entry: MediaEntry;
  mediaType: MediaType | undefined;
  onOpen: () => void;
  selected?: boolean;
  onMarkFinished?: () => void;
  onStartTracking?: () => void;
  onMoveToWishlist?: () => void;
  /** Reorder mode (Wishlist, "My Order" sort). When set, the card shows
   * a position badge and up/down arrows instead of being tappable. */
  reorder?: {
    position: number;
    maxPosition: number;
    onMoveUp?: () => void;
    onMoveDown?: () => void;
    /** Tap-the-position-number jump — a 1-based target position,
     * clamped by the caller. */
    onJumpToPosition: (newPosition: number) => void;
  };
}

const STATUS_CONFIG = {
  in_progress: {
    label: '▶ In Progress',
    bgcolor: '#FFF8E1',
    color: '#F57F17',
    border: '#FFE082',
  },
  wishlist: {
    label: '★ Wishlist',
    bgcolor: '#F3E5F5',
    color: '#7B1FA2',
    border: '#CE93D8',
  },
} as const;

// Same pastel-bg/dark-text/border formula as STATUS_CONFIG above, so the
// Source badge sits visually consistent next to the status badge it
// appears alongside.
const SOURCE_BADGE = { bgcolor: '#E3F2FD', color: '#1565C0', border: '#90CAF9' } as const;

/**
 * Derives the subtitle line shown beneath the title: just a date, plus
 * Source rendered separately as its own badge (see `completedSource` /
 * `source` below).
 *
 * Bug fix: this used to always format `entry.completedDate` regardless
 * of status. Wishlist entries (and In Progress entries before a start
 * date is set) have no `completedDate`, and `dayjs(undefined)` doesn't
 * return "no date" — it returns *right now* — so every Wishlist card
 * was silently showing today's date as if it had just been added,
 * which directly undermined the "Newest added" default sort (every
 * card looked equally recent). Mirrors the status-aware date already
 * used correctly in ShareEntrySheet.tsx's getFooterDateText.
 */
function buildSubtitle(entry: MediaEntry): string {
  if (entry.status === 'completed' && entry.completedDate) {
    return dayjs(entry.completedDate).format('D MMM YYYY');
  }
  if (entry.status === 'in_progress' && entry.startedDate) {
    return `Started ${dayjs(entry.startedDate).format('D MMM YYYY')}`;
  }
  return `Added ${dayjs(entry.createdAt).format('D MMM YYYY')}`;
}

/**
 * Title suffix shown on the Library card for TV/Anime (Season), Comics
 * (Volume, issue count) — see chat, confirmed against a real-app
 * reference screenshot ("Avatar: The Last Airbender (Live Action) —
 * S2"). Rendered as its own line beneath the title (see
 * TITLE_SUFFIX_STANDALONE below) rather than appended inline, so it's
 * always visible regardless of title length — the title itself clamps
 * to 2 lines instead of 3 when a suffix is present, guaranteeing room.
 * Manual-only fields (seasonNumber isn't set by TMDB/MAL auto-fill,
 * volume isn't set by ComicVine auto-fill), so this only ever reflects
 * what the person typed in themselves — except issue count, which is
 * derived from issueStart/issueEnd (also manual-only, same as volume).
 * Issue count only shows when BOTH issueStart and issueEnd are set;
 * entrySchemas.ts already enforces issueEnd >= issueStart at the form
 * level, so the count here is never negative.
 */
function getTitleSuffix(entry: MediaEntry): string | null {
  if (entry.mediaType === 'tv' || entry.mediaType === 'anime') {
    const season = entry.metadata.seasonNumber;
    if (typeof season === 'number') return `— S${season}`;
  }
  if (entry.mediaType === 'comic') {
    const parts: string[] = [];
    const volume = entry.metadata.volume;
    if (typeof volume === 'string' && volume.trim()) parts.push(`Vol. ${volume.trim()}`);
    if (entry.metadata.comicSubtype === 'Event') {
      parts.push('Event');
    } else if (
      entry.metadata.isGraphicNovel ||
      entry.metadata.comicSubtype === 'Graphic Novel'
    ) {
      // Graphic Novel entries never show an issue count, regardless of
      // whatever Issue Start/End happen to hold underneath — see chat,
      // Sept 2026 (EntryForm silently defaults Issue Start to 1 when
      // this is checked, purely to power the ComicVine fetch button).
      parts.push('GN');
    } else {
      const issueStart = entry.metadata.issueStart;
      const issueEnd = entry.metadata.issueEnd;
      if (
        typeof issueStart === 'number' &&
        typeof issueEnd === 'number' &&
        issueEnd >= issueStart
      ) {
        const count = comicIssueCount(issueStart, issueEnd);
        parts.push(`${count} issue${count === 1 ? '' : 's'}`);
      }
    }
    if (parts.length > 0) return `- ${parts.join(' - ')}`;
  }
  return null;
}

export function EntryCard({
  entry,
  mediaType,
  onOpen,
  selected,
  onMarkFinished,
  onStartTracking,
  onMoveToWishlist,
  reorder,
}: EntryCardProps) {
  const [jumpAnchor, setJumpAnchor] = useState<HTMLElement | null>(null);
  const [jumpValue, setJumpValue] = useState('');
  // Tracks a failed image load (404, network error) so we fall back to
  // the icon rather than showing a broken-image box. Keyed off the URL
  // itself so a different entry (different image URL) always gets a
  // fresh attempt rather than inheriting a stale failure.
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);

  const openJumpPopover = (e: React.MouseEvent<HTMLElement>) => {
    if (!reorder) return;
    setJumpValue(String(reorder.position));
    setJumpAnchor(e.currentTarget);
  };
  const closeJumpPopover = () => setJumpAnchor(null);
  const confirmJump = () => {
    if (!reorder) return;
    const parsed = Number(jumpValue);
    if (Number.isFinite(parsed) && parsed >= 1) {
      const clamped = Math.max(1, Math.min(Math.round(parsed), reorder.maxPosition));
      reorder.onJumpToPosition(clamped);
    }
    closeJumpPopover();
  };

  // `Icon` is resolved from a module-level lookup table (utils/mediaTypeIcon.tsx)
  // keyed by a stable string — it doesn't change between renders for the same
  // media type. The react-compiler lint rule can't see that statically, so we
  // suppress it at the JSX usage site below.
  const Icon = getMediaTypeIcon(mediaType?.icon ?? '');
  const colour = mediaType?.colour ?? '#616161';
  const imageUrl = getEntryImageUrl(entry);
  const showImage = Boolean(imageUrl) && imageUrl !== failedImageUrl;

  const statusCfg =
    entry.status && entry.status !== 'completed' ? STATUS_CONFIG[entry.status] : null;
  // Suppressed entirely in reorder mode — David's call: reorder mode is
  // Wishlist-only, where these always render as "Mark finished" /
  // "Start tracking" (Move to wishlist never applies to a wishlist
  // entry), and dropping that row lets more cards fit on screen while
  // actively reordering. The buttons still show normally everywhere
  // else EntryCard is used.
  const hasActions = Boolean(
    !reorder && (onMarkFinished ?? onStartTracking ?? onMoveToWishlist),
  );
  // Shown next to the status badge only — Wishlist/In Progress cards
  // surface Source here since it's most useful when deciding what to
  // watch/read next or continuing something already started.
  const source =
    statusCfg && typeof entry.metadata.source === 'string' && entry.metadata.source.trim()
      ? entry.metadata.source
      : null;
  // Completed cards show Source inline next to the date instead —
  // there's no separate badge row for Completed, so it rides along
  // the subtitle line rather than adding a new row to every card.
  const completedSource =
    entry.status === 'completed' &&
    typeof entry.metadata.source === 'string' &&
    entry.metadata.source.trim()
      ? entry.metadata.source
      : null;
  const titleSuffix = getTitleSuffix(entry);

  return (
    <Card
      variant="outlined"
      sx={{
        borderRadius: 3,
        borderLeft: `4px solid ${colour}`,
        overflow: 'hidden',
        ...(selected !== undefined && {
          outline: selected ? `2px solid ${colour}` : '2px solid transparent',
        }),
      }}
    >
      <Stack direction="row" alignItems="stretch">
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {/* Deliberately NOT using CardActionArea's `disabled` prop
           * to stop the card body from navigating during Reorder mode
           * — `disabled` renders a real native <button disabled>, and
           * browsers refuse to dispatch click events to ANY descendant
           * of a disabled button (this happens beneath CSS entirely,
           * so pointer-events:auto on a child can't override it). That
           * silently broke the position badge's tap-to-jump popover
           * nested inside. onClick={undefined} already achieves the
           * same "tapping the card body does nothing" result without
           * disabling the button at the browser level. */}
          <CardActionArea
            onClick={reorder ? undefined : onOpen}
            disableRipple={Boolean(reorder)}
            sx={{ p: 2, cursor: reorder ? 'default' : 'pointer' }}
          >
            <Stack direction="row" spacing={2} alignItems="center">
              {reorder && (
                <Box
                  onClick={(e) => {
                    e.stopPropagation();
                    openJumpPopover(e);
                  }}
                  sx={{
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    bgcolor:
                      reorder.position <= 10 ? TOP10_BADGE.bgcolor : RANK_BADGE.bgcolor,
                    color: reorder.position <= 10 ? TOP10_BADGE.color : RANK_BADGE.color,
                    border: `1px solid ${reorder.position <= 10 ? TOP10_BADGE.border : 'transparent'}`,
                  }}
                >
                  {reorder.position}
                </Box>
              )}
              {selected !== undefined && (
                <Box
                  sx={{
                    width: 20,
                    height: 20,
                    borderRadius: '50%',
                    border: `2px solid ${selected ? colour : '#ccc'}`,
                    bgcolor: selected ? colour : 'transparent',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#fff',
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {selected ? '✓' : ''}
                </Box>
              )}
              {showImage && imageUrl ? (
                <Box
                  component="img"
                  src={imageUrl}
                  alt=""
                  onError={() => setFailedImageUrl(imageUrl)}
                  sx={{
                    width: 44,
                    height: 62,
                    borderRadius: 1.5,
                    flexShrink: 0,
                    objectFit: 'cover',
                    bgcolor: 'action.hover',
                  }}
                />
              ) : (
                <Box
                  sx={{
                    width: 44,
                    height: 44,
                    borderRadius: '50%',
                    bgcolor: `${colour}1A`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {/* eslint-disable-next-line react-hooks/static-components */}
                  <Icon sx={{ color: colour, fontSize: 22 }} />
                </Box>
              )}
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Stack direction="row" spacing={0.5} alignItems="flex-start">
                  <Typography
                    variant="subtitle1"
                    fontWeight={600}
                    sx={{
                      wordBreak: 'break-word',
                      display: '-webkit-box',
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {entry.title}
                    {titleSuffix && (
                      <Box component="span" sx={{ color: colour, fontWeight: 700 }}>
                        {' '}
                        {titleSuffix}
                      </Box>
                    )}
                  </Typography>
                  {entry.repeatConsumption && (
                    <Tooltip title="Re-read / Re-watch">
                      <ReplayIcon
                        sx={{
                          fontSize: 16,
                          color: 'text.secondary',
                          flexShrink: 0,
                          mt: 0.3,
                        }}
                      />
                    </Tooltip>
                  )}
                </Stack>
                <Stack
                  direction="row"
                  spacing={0.75}
                  alignItems="center"
                  sx={{ minWidth: 0 }}
                >
                  <Typography variant="body2" color="text.secondary" noWrap>
                    {buildSubtitle(entry)}
                  </Typography>
                  {completedSource && (
                    <Box
                      sx={{
                        flexShrink: 0,
                        display: 'inline-block',
                        bgcolor: SOURCE_BADGE.bgcolor,
                        color: SOURCE_BADGE.color,
                        border: `1px solid ${SOURCE_BADGE.border}`,
                        borderRadius: 1.5,
                        fontSize: 10,
                        fontWeight: 700,
                        px: 1,
                        py: 0.25,
                      }}
                    >
                      {completedSource}
                    </Box>
                  )}
                </Stack>
              </Box>
              {entry.rating !== undefined && (
                <Box
                  sx={{
                    flexShrink: 0,
                    bgcolor: colour,
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: 12,
                    borderRadius: 20,
                    px: 1.25,
                    py: 0.4,
                    lineHeight: 1.4,
                  }}
                >
                  {entry.rating % 1 === 0 ? entry.rating.toFixed(1) : entry.rating}
                </Box>
              )}
            </Stack>
          </CardActionArea>

          {statusCfg && (
            <Box sx={{ px: 2, pb: 1.5 }}>
              <Stack
                direction="row"
                flexWrap="wrap"
                alignItems="center"
                rowGap={1}
                columnGap={1}
              >
                <Box
                  sx={{
                    display: 'inline-block',
                    bgcolor: statusCfg.bgcolor,
                    color: statusCfg.color,
                    border: `1px solid ${statusCfg.border}`,
                    borderRadius: 1.5,
                    fontSize: 10,
                    fontWeight: 700,
                    px: 1,
                    py: 0.25,
                  }}
                >
                  {statusCfg.label}
                </Box>
                {source && (
                  <Box
                    sx={{
                      display: 'inline-block',
                      bgcolor: SOURCE_BADGE.bgcolor,
                      color: SOURCE_BADGE.color,
                      border: `1px solid ${SOURCE_BADGE.border}`,
                      borderRadius: 1.5,
                      fontSize: 10,
                      fontWeight: 700,
                      px: 1,
                      py: 0.25,
                    }}
                  >
                    {source}
                  </Box>
                )}
                {hasActions && (
                  <Stack
                    direction="row"
                    spacing={0.75}
                    sx={{ ml: 'auto', flexShrink: 0 }}
                  >
                    {onMarkFinished && (
                      <Tooltip title="Mark finished">
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            onMarkFinished();
                          }}
                          sx={iconBtnSx(colour, 'primary')}
                        >
                          <CheckCircleOutlineIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                      </Tooltip>
                    )}
                    {onStartTracking && (
                      <Tooltip title="Start tracking">
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onStartTracking();
                          }}
                          sx={iconBtnSx(colour, 'outline')}
                        >
                          <PlayArrowIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                      </Tooltip>
                    )}
                    {onMoveToWishlist && (
                      <Tooltip title="Move to wishlist">
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onMoveToWishlist();
                          }}
                          sx={iconBtnSx(colour, 'outline')}
                        >
                          <StarBorderIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Stack>
                )}
              </Stack>
            </Box>
          )}
        </Box>

        {reorder && (
          <Stack
            justifyContent="center"
            alignItems="center"
            spacing={0.25}
            sx={{ px: 1, borderLeft: 1, borderColor: 'divider' }}
          >
            <IconButton
              size="small"
              disabled={!reorder.onMoveUp}
              onClick={reorder.onMoveUp}
            >
              <KeyboardArrowUpIcon fontSize="small" />
            </IconButton>
            <IconButton
              size="small"
              disabled={!reorder.onMoveDown}
              onClick={reorder.onMoveDown}
            >
              <KeyboardArrowDownIcon fontSize="small" />
            </IconButton>
          </Stack>
        )}
      </Stack>

      {reorder && (
        <Popover
          open={Boolean(jumpAnchor)}
          anchorEl={jumpAnchor}
          onClose={closeJumpPopover}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        >
          <Box sx={{ p: 2, width: 200 }} onClick={(e) => e.stopPropagation()}>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mb: 1 }}
            >
              Move "{entry.title}" to position:
            </Typography>
            <TextField
              autoFocus
              size="small"
              type="number"
              fullWidth
              value={jumpValue}
              onChange={(e) => setJumpValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') confirmJump();
              }}
              slotProps={{
                htmlInput: {
                  min: 1,
                  max: reorder.maxPosition,
                  style: { textAlign: 'center' },
                },
              }}
              sx={{ mb: 1.5 }}
            />
            <Stack direction="row" spacing={1} justifyContent="flex-end">
              <Button size="small" onClick={closeJumpPopover}>
                Cancel
              </Button>
              <Button size="small" variant="contained" onClick={confirmJump}>
                Move
              </Button>
            </Stack>
          </Box>
        </Popover>
      )}
    </Card>
  );
}
