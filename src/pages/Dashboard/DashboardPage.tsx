import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import dayjs from 'dayjs';
import { useMediaTypes } from '@/hooks/useMediaTypes';
import { useAvailableYears } from '@/hooks/useAvailableYears';
import { useDashboardData } from '@/hooks/useDashboardData';
import { useRollingMonthlyBreakdown } from '@/hooks/useRollingMonthlyBreakdown';
import { useGoals } from '@/hooks/useGoals';
import { YearSelector } from '@/components/common/YearSelector';
import { SummaryCard } from '@/components/dashboard/SummaryCard';
import { GoalStatusLegend } from '@/components/dashboard/GoalStatusLegend';
import { getGoalStatus } from '@/components/dashboard/goalStatus';
import { GoalsSection } from '@/components/dashboard/GoalsSection';
import { InProgressSection } from '@/components/dashboard/InProgressSection';
import { UpcomingRemindersSection } from '@/components/dashboard/UpcomingRemindersSection';
import { MonthlyActivityChart } from '@/components/charts/MonthlyActivityChart';
import { MediaBreakdownChart } from '@/components/charts/MediaBreakdownChart';
import { RatingDistributionChart } from '@/components/charts/RatingDistributionChart';
import { EntryCard } from '@/components/library/EntryCard';
import { PagePlaceholder } from '@/components/common/PagePlaceholder';
import { WelcomeScreen } from '@/components/dashboard/WelcomeScreen';
import { GettingStartedCard } from '@/components/dashboard/GettingStartedCard';
import { BackupNudgeBanner } from '@/components/dashboard/BackupNudgeBanner';
import { LoadingIndicator } from '@/components/common/LoadingIndicator';
import { useBooleanSetting } from '@/hooks/useBooleanSetting';
import { useGuidedTour } from '@/tour/GuidedTourContext';
import { SETTINGS_KEYS } from '@/models';
import { ROUTES, entryDetailPath } from '@/routes/paths';
import type { LibraryFilterRequest } from '@/pages/Library/LibraryPage';
import { getDashboardDefaultYear } from './dashboardYear';

export default function DashboardPage() {
  const navigate = useNavigate();
  const mediaTypes = useMediaTypes();
  const availableYears = useAvailableYears();
  // Keep "not chosen yet" separate from the explicit All time (null)
  // selection. On first load, use the newest year with completed entries
  // rather than defaulting to an empty new calendar year.
  const [selectedYear, setSelectedYear] = useState<number | null | undefined>(undefined);
  const year =
    selectedYear === undefined
      ? getDashboardDefaultYear(availableYears ?? [], dayjs().year())
      : selectedYear;
  const data = useDashboardData(year);
  const currentYear = dayjs().year();
  const currentYearData = useDashboardData(currentYear);
  const goals = useGoals(currentYear);
  // Always a rolling 12 months, independent of the Dashboard's own
  // year selector above — see chat, Sept 2026.
  const rollingMonthlyData = useRollingMonthlyBreakdown();
  const [hasSeenWelcome, setHasSeenWelcome] = useBooleanSetting(
    SETTINGS_KEYS.hasSeenWelcome,
    false,
  );
  const { active: tourActive } = useGuidedTour();

  const goToLibrary = (filter: LibraryFilterRequest) => {
    navigate(ROUTES.library, { state: filter });
  };

  if (mediaTypes === undefined || data === undefined || availableYears === undefined) {
    return <LoadingIndicator />;
  }

  const mediaTypeById = new Map(mediaTypes.map((type) => [type.id, type]));

  // Welcome is a first-run screen, not a year-specific empty state.
  // Use the all-time library count (including wishlist and in-progress
  // records) so an established library never sees onboarding again when
  // the Dashboard's selected year has no completed entries.
  const showWelcomeScreen =
    !tourActive && data.totalLibraryEntries === 0 && !hasSeenWelcome;
  // An empty selected year is not an empty library. Only show this
  // placeholder when there are no records anywhere on the device.
  const showEmptyPlaceholder =
    !tourActive && !showWelcomeScreen && data.totalLibraryEntries === 0;

  return (
    <Box>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ mb: 3 }}
      >
        <Typography variant="h6" component="h1" fontWeight={600}>
          Overview
        </Typography>
        <YearSelector year={year} years={availableYears} onChange={setSelectedYear} />
      </Stack>

      <Stack spacing={4}>
        <UpcomingRemindersSection />
        <InProgressSection mediaTypes={mediaTypes} />

        {showWelcomeScreen ? (
          <WelcomeScreen
            onAddEntry={() => {
              setHasSeenWelcome(true);
              navigate(ROUTES.addEntry);
            }}
            onOpenSettings={() => {
              setHasSeenWelcome(true);
              navigate(ROUTES.settings);
            }}
          />
        ) : showEmptyPlaceholder ? (
          <PagePlaceholder
            title="No entries yet"
            description="Add your first entry to start seeing your yearly overview here."
          />
        ) : (
          <>
            <GettingStartedCard />
            <BackupNudgeBanner />

            <Box
              data-tour-target="dashboard-stats"
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))',
                gap: 1.5,
              }}
            >
              {mediaTypes.map((mediaType) => {
                const count = data.totalsByMediaType[mediaType.id] ?? 0;
                const goal = year === currentYear ? goals?.[mediaType.id] : undefined;
                const goalStatus =
                  goal !== undefined && year !== null
                    ? getGoalStatus({ count, target: goal, year })
                    : undefined;
                return (
                  <SummaryCard
                    key={mediaType.id}
                    mediaType={mediaType}
                    count={count}
                    goalStatus={goalStatus}
                    onClick={() =>
                      goToLibrary(
                        year === null
                          ? { status: 'completed', mediaTypeIds: [mediaType.id] }
                          : { year, status: 'completed', mediaTypeIds: [mediaType.id] },
                      )
                    }
                  />
                );
              })}
            </Box>

            {goals && Object.keys(goals).length > 0 && (
              <GoalStatusLegend />
            )}

            {currentYearData && (
              <GoalsSection
                year={currentYear}
                mediaTypes={mediaTypes}
                totalsByMediaType={currentYearData.totalsByMediaType}
              />
            )}

            <Box>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Monthly activity
              </Typography>
              {rollingMonthlyData && (
                <MonthlyActivityChart
                  data={rollingMonthlyData}
                  onSelectMonth={(y, m) => goToLibrary({ year: y, month: m })}
                />
              )}
            </Box>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
              <Box sx={{ flex: 1 }}>
                <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                  Media breakdown
                </Typography>
                <MediaBreakdownChart
                  totalsByMediaType={data.totalsByMediaType}
                  mediaTypes={mediaTypes}
                />
              </Box>
              <Box sx={{ flex: 1 }}>
                <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                  Rating distribution
                </Typography>
                <RatingDistributionChart ratingDistribution={data.ratingDistribution} />
              </Box>
            </Stack>

            <Box>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Recent activity
              </Typography>
              <Stack spacing={1.5}>
                {data.recentEntries.map((entry) => (
                  <EntryCard
                    key={entry.id}
                    entry={entry}
                    mediaType={mediaTypeById.get(entry.mediaType)}
                    onOpen={() => navigate(entryDetailPath(entry.id))}
                  />
                ))}
              </Stack>
            </Box>
          </>
        )}
      </Stack>
    </Box>
  );
}
