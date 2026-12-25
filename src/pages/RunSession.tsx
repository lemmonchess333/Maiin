import {
  CalendarDays,
  Check,
  ChevronRight,
  Play,
  Repeat,
  SkipForward,
  Sunrise,
  Wind,
} from "lucide-react";
import {
  HeroMeta,
  HeroTitle,
  PhotoHeroFrame,
} from "@/components/home/SessionHero";
import RunShapeBars from "@/components/home/RunShapeBars";
import { Button } from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import { runHeroTitle } from "@/lib/homeHero";
import { runPhoto } from "@/lib/homePhotos";
import { plannedIntervalPaceSPerKm, withPlannedRest } from "@/lib/intervalRest";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { ScheduledRunDay } from "@/features/program/runScheduler";
import { BackButton } from "@/components/ui/BackButton";
import { useEffect, useMemo, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import PageShell from "@/components/ui/PageShell";
import ProgramOfflineBanner from "@/components/program/ProgramOfflineBanner";
import DayActionContent from "@/components/program/DayActionContent";
import { ProgramSkeleton } from "@/components/LoadingSkeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { useProgramEngine } from "@/features/program/useProgramEngine";
import { useRollingSessionContexts } from "@/features/program/useRollingSessionContexts";
import { useBackOnce } from "@/hooks/useBackOnce";
import { useClaimMapForProgram } from "@/hooks/useClaimMapForProgram";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useAuth } from "@/lib/auth";
import {
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { resolveTrainingDayForDate } from "@/lib/trainingResolver";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";

/** A local date, as `YYYY-MM-DD`, that names a real day: "2026-13-45"
 *  has the shape and would read as a day in February. */
function isDateKey(raw: string | undefined): raw is string {
  return (
    !!raw &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw) &&
    localDateString(parseLocalDate(raw)) === raw
  );
}

/** Train's Run tab on this run's day: where Back lands when the page was
 *  opened from outside the app. */
function trainFor(dateKey: string): string {
  return `/program?tab=run&rday=${dateKey}`;
}

/**
 * A run's own page (`/program/run/:date`, TrainWk1 call 2): what the
 * day's sheet held for it, as a page. The run and how it should feel, why
 * it is in the week, change it for this day, mark it done, skip it, move
 * it, restore a skipped one. Train's run card opens it from its ⋯; an
 * action that lands goes back there, once, as the sheet closed.
 *
 * It reads the engine Train holds (`useProgramEngine`), so it opens with
 * the plan on screen and a change made here is the one Train shows.
 */
export default function RunSession() {
  const { date } = useParams();
  if (!isDateKey(date)) {
    return <Navigate to="/program?tab=run" replace />;
  }
  // A new date is a new page: its move picker starts closed.
  return <RunSessionPage key={date} dateKey={date} />;
}

function RunSessionPage({ dateKey }: { dateKey: string }) {
  const {
    programState,
    loading,
    recentLayoff,
    recentRuns,
    overrideRunDay,
    markManualComplete,
    skipRunDay,
    skipWorkoutDay,
    restoreRunDay,
    restoreWorkoutDay,
    moveRunDay,
  } = useProgramEngine();
  const { profile } = useAuth();
  const todayKey = useLocalDateKey();
  const { claimMap, unclaimedByDate } = useClaimMapForProgram(programState);
  // A plan with no race date's weeks: the run's reason in the plan's terms
  // (Run24 (3)), as Train's card gives it.
  const rollingContexts = useRollingSessionContexts({
    profile,
    programState,
    recentLayoff,
    recentRuns,
    today: todayKey,
  });
  const dayLabel = useMemo(
    () => formatShortWeekdayDayMonth(parseLocalDate(dateKey)),
    [dateKey]
  );
  const back = useBackOnce(trainFor(dateKey));
  // A page opens at its top: nothing resets the scroll between pages.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  /* Whether the day held a run when the page opened. A day with none goes
     to Train's Run tab on that day, as a lift's page does for a day not in
     the plan. Read once: a run moved off this day by the page's own Move
     leaves through `back`, not through a redirect. */
  const [openedEmpty, setOpenedEmpty] = useState<boolean | null>(null);
  if (openedEmpty === null && programState) {
    setOpenedEmpty(
      resolveTrainingDayForDate({
        dateKey,
        profile,
        programState,
        currentWeekKey: localWeekKey(new Date()),
        claimMap,
      }).run.runDay === null
    );
  }

  if (loading) return <ProgramSkeleton />;
  if (!programState) {
    return (
      <ErrorState
        title="Couldn’t load your programme"
        description="Something went wrong fetching your training plan. Check your connection and try again."
        retry={{ label: "Retry", onClick: () => window.location.reload() }}
      />
    );
  }
  if (openedEmpty) return <Navigate to={trainFor(dateKey)} replace />;

  return (
    <PageShell
      /* The day's header below names the page, as the sheet's did: an h1
         for a reader landing here. */
      title={`Manage ${dayLabel}`}
      titleHidden
      banner={<ProgramOfflineBanner />}
      eyebrow={
        <BackButton
          to={trainFor(dateKey)}
          onClick={(e) => {
            e.preventDefault();
            back();
          }}
          label="Train"
          quiet
        />
      }
    >
      <div className="space-y-4">
        <SessionPrototype
          dateKey={dateKey}
          isToday={dateKey === todayKey}
          runDay={programState.runDays?.find((d) => d.date === dateKey) ?? null}
          intervalPace={plannedIntervalPaceSPerKm(profile?.runFitness)}
        />
        {false && (
          <DayActionContent
            dateKey={dateKey}
            scope="run"
            profile={profile}
            programState={programState}
            claimMap={claimMap}
            unclaimedByDate={unclaimedByDate}
            overrideRunDay={overrideRunDay}
            markManualComplete={markManualComplete}
            skipRunDay={skipRunDay}
            skipWorkoutDay={skipWorkoutDay}
            restoreRunDay={restoreRunDay}
            restoreWorkoutDay={restoreWorkoutDay}
            moveRunDay={moveRunDay}
            rollingContexts={rollingContexts}
            onClose={back}
          />
        )}
      </div>
    </PageShell>
  );
}

/* PROTOTYPE: the session itself, then what can be done with it. */
const mins = (s: number) =>
  s % 60 === 30 ? `${Math.floor(s / 60)}½ min` : `${Math.round(s / 60)} min`;
function SessionPrototype({
  dateKey,
  isToday,
  runDay,
  intervalPace,
}: {
  dateKey: string;
  isToday: boolean;
  runDay: ScheduledRunDay | null;
  intervalPace: number | null;
}) {
  const raw = RUN_TEMPLATES.find(
    (t) => t.id === (runDay?.userOverride || runDay?.templateId)
  );
  if (!raw) return null;
  const t = withPlannedRest(raw, intervalPace);
  const iv = t.config.intervals;
  const row = (Icon: typeof Wind, name: string, how: string, end: string) => (
    <div className="flex items-center gap-3 px-1 py-3">
      <Icon
        className="size-[22px] shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold text-foreground">{name}</p>
        <p className="text-sm text-muted-foreground">{how}</p>
      </div>
      <p className="text-base text-muted-foreground tabular-nums">{end}</p>
    </div>
  );
  const act = (Icon: typeof Wind, name: string, end?: string) => (
    <button
      type="button"
      className="row-divider flex min-h-[52px] w-full items-center gap-3 px-4 text-left [--row-start:3.25rem]"
    >
      <Icon
        className="size-5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <span className="flex-1 text-base text-foreground">{name}</span>
      {end && <span className="text-base text-muted-foreground">{end}</span>}
      <ChevronRight
        className="size-4 text-muted-foreground"
        aria-hidden="true"
      />
    </button>
  );
  return (
    <>
      <PhotoHeroFrame card brief photo={runPhoto(t.type, dateKey)}>
        <HeroMeta
          sport="run"
          items={[
            isToday ? "Today" : "Planned",
            "about 55 min",
            "4:28–4:34 /km",
          ]}
        />
        <div className="flex items-end justify-between gap-2.5">
          <HeroTitle title={runHeroTitle(t, t.name)} shared />
          {iv && <RunShapeBars repeats={iv.reps} />}
        </div>
        <div className="pointer-events-auto mt-4">
          <Button variant="neutral" fullWidth className="text-base">
            <Play className="size-4 fill-current" aria-hidden="true" />
            Start run
          </Button>
        </div>
      </PhotoHeroFrame>
      {iv && (
        <section className="pt-2">
          <SectionHeading>Session plan</SectionHeading>
          <div className="mt-1">
            {row(Sunrise, "Warm-up", "Easy jog", mins(iv.warmupDuration ?? 0))}
            <div className="rounded-2xl bg-card surface-flat p-4">
              <div className="flex items-center justify-between">
                <p className="text-base font-semibold text-running-strong">
                  Repeat {iv.reps} times
                </p>
                <Repeat
                  className="size-5 text-muted-foreground"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-sm text-muted-foreground">Hard</p>
                  <p className="text-h3 font-bold text-foreground">1 km</p>
                  <p className="text-sm text-muted-foreground">4:28–4:34 /km</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Easy jog</p>
                  <p className="text-h3 font-bold text-foreground">
                    {mins(iv.restDuration)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Get your breath back
                  </p>
                </div>
              </div>
              <div
                className="mt-4 flex h-[34px] items-end gap-[4px]"
                aria-hidden="true"
              >
                {Array.from({ length: iv.reps * 2 - 1 }, (_, i) => (
                  <span
                    key={i}
                    className={
                      i % 2 === 0
                        ? "h-full flex-[2] rounded-[4px] bg-running"
                        : "h-[34%] flex-1 rounded-[4px] bg-running/45"
                    }
                  />
                ))}
              </div>
            </div>
            {row(
              Wind,
              "Cool-down",
              "Walk or jog",
              mins(iv.cooldownDuration ?? 0)
            )}
          </div>
        </section>
      )}
      <section className="pt-1">
        <SectionHeading>This run</SectionHeading>
        <div className="mt-2 overflow-hidden rounded-2xl bg-card surface-flat">
          {act(CalendarDays, "Move to another day")}
          {act(Repeat, "Swap for another run")}
          {act(Check, "Count Thursday’s run for this")}
          {act(SkipForward, "Skip this run")}
        </div>
      </section>
    </>
  );
}
