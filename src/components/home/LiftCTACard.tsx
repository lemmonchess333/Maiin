import { useMemo } from "react";
import { Check, ChevronRight, Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import { rememberLiftPhoto } from "@/lib/liftHeaderPhoto";
import { liftPhoto } from "@/lib/homePhotos";
import {
  cardSessionMinutes,
  type PricedExercise,
} from "@/features/program/expressSession";
import type { RestContext } from "@/features/program/restTime";
import type { ProgramExercise } from "@/features/program/programTypes";
import { liftCardTitle, liftDayLine, liftDayTitle } from "@/lib/liftDayLabel";
import {
  aboutMinutes,
  focusPhrase,
  liftHeroLine,
  type LastSetsOf,
} from "@/lib/homeHero";
import type { LiftUnit } from "@/lib/liftLoad";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatWeekday } from "@/utils/formatters";
import ResumeButton from "@/components/session/ResumeButton";
import EasierLink from "@/components/home/EasierLink";
import HeroActions from "@/components/home/HeroActions";
import HeroInProgress from "@/components/home/HeroInProgress";
import { inProgressMeta, standingWords } from "@/lib/sessionStanding";
import SessionHero from "@/components/home/SessionHero";
import ReadinessStrip from "@/components/home/ReadinessStrip";
import type { SessionInProgress } from "@/lib/sessionsInFlight";
import type { TodayReadiness } from "@/hooks/useTodayReadiness";

type LiftCardExercise = Partial<PricedExercise> &
  Partial<
    Pick<
      ProgramExercise,
      "weight" | "instanceId" | "repUnit" | "preDeloadWeight"
    >
  > & {
    name: string;
  };

/**
 * Today's lift, as Home's hero (DS4; `SessionHero` draws it).
 *
 * Two actions, two controls. Start begins the session: it deep-links to
 * the day with `start=1`, and Train starts it the way its own Start does.
 * Anywhere else on the hero opens the day in Train to look it over first.
 * A finished day has no Start; the hero says so and still opens the day.
 * A skipped lift is not today's: the week lays the next one on the day
 * (`layOutWeek`), and the day card keeps the skip with its Restore. A workout already under way offers Resume in
 * Start's place (`HeroInProgress`, and `ResumeButton` on the compact card).
 *
 * The photograph is the day's kind of session (`liftPhoto`), and the line
 * under the title is its lead lift as the plan asks for it today against
 * the last time it was done (`liftHeroLine`), the saved session Train's
 * row lists under it (`lastSetsOf`). No rationale: the reasons stay behind
 * "Why this session" on Train (DS4 call 5).
 *
 * Readiness (whole-app grill Q41) sits above Start on the hero when Home
 * passes it: the morning question, or a word and its fact, and on a
 * Steady or Go easy day a link to the easier session (`easierTarget`,
 * Train's own "Go easier today", started the way its Start is).
 */
export default function LiftCTACard({
  nextWorkout,
  navigate,
  muscleGroups,
  dayTarget,
  startTarget,
  isStartable = true,
  status,
  movedFrom = null,
  rest,
  dayLabel,
  inProgress = null,
  unit = "kg",
  smallPlates = false,
  isLightForLongRun = false,
  variant = "hero",
  readiness = null,
  offerEasier = false,
  lastSetsOf,
}: {
  nextWorkout: {
    completed?: boolean;
    dayName: string;
    dayType: string;
    exercises: LiftCardExercise[];
  };
  navigate: (p: string) => void;
  muscleGroups?: string;
  /** HOME-ACTION-01: where the exact Programme day this card represents
   *  opens (`?day=N`), and where Start goes; `todaySession` decides both
   *  (`liftTargets`), as it does for the first-week card. */
  dayTarget: string;
  startTarget: string;
  /** HOME-ACTION-01: false when the lift is already done (terminal). The
   *  card names its status and offers no Start. */
  isStartable?: boolean;
  status?: "none" | "planned" | "completed";
  /** The earlier day it was first on ("yyyy-MM-dd"), when it was not done
   *  then: lifts are done in order, so Wednesday can hold Monday's. */
  movedFrom?: string | null;
  /** How the session's timer will rest, so the minutes price it. */
  rest?: RestContext;
  /** The day as Train names it in its week ("Pull B", `liftDayNameIn`).
   *  Without it a generated day is named by its type alone. */
  dayLabel?: string;
  /** This workout is under way on this phone (`todaySession`). */
  inProgress?: SessionInProgress | null;
  /** The lifter's unit, for the line's loads. */
  unit?: LiftUnit;
  /** The plan's small plates, which the line's loads round to. */
  smallPlates?: boolean;
  /** The day's leg lifts are light (`TodayLift.isLightForLongRun`). */
  isLightForLongRun?: boolean;
  /** `compact`: the second session of a day with two, under the hero. */
  variant?: "hero" | "compact";
  /** Today's readiness, for the hero's planned day (`useTodayReadiness`),
   *  with where the easier session starts and what it changes. */
  readiness?: {
    today: TodayReadiness;
    /** Pro on the phone, before Health has been asked for sleep and
     *  heart: ask it. Null otherwise. */
    connectBody?: (() => Promise<void>) | null;
    easierTarget: string;
    easierSummary: string;
  } | null;
  /** The morning after a missed day: the easier session is offered under
   *  the name, in place of the line (`EasierLink`). */
  offerEasier?: boolean;
  /** Last time's counted sets for each lift, as Train's "Last:" line
   *  reads them (`lastSetsBySlot` over the saved workouts). */
  lastSetsOf: LastSetsOf;
}) {
  const state =
    status ??
    (nextWorkout.completed ? "completed" : isStartable ? "planned" : "none");
  const statusLabel = state === "completed" ? "Completed" : "Needs review";

  const count = nextWorkout.exercises.length;
  const { category } = liftDayTitle(nextWorkout.dayName);
  /* A generated day is titled as Train names it in its week ("Pull B").
     A custom name with a dash keeps its first half above the title. No
     "Today" or "Planned for today" claim: Home resolves a lift by weekday
     and Train by rotation (ADR-0002), and the date beside the hero is
     the kicker's (liftCardRegister.test.tsx). */
  const title = liftCardTitle(nextWorkout.dayName, dayLabel);
  const minutes = useMemo(
    () => cardSessionMinutes(nextWorkout.exercises, rest),
    [nextWorkout.exercises, rest]
  );
  /* The line is a prescription against last time, so only a day still to
     train has one, as on Train. Saving a session moves the day on (next
     time's load, and this session as "last time"), so a done day would
     read next session's target against the one just done. */
  const line = useMemo(
    () =>
      state === "planned"
        ? liftHeroLine(
            nextWorkout.exercises,
            unit,
            lastSetsOf,
            smallPlates,
            isLightForLongRun
          )
        : null,
    [
      state,
      nextWorkout.exercises,
      unit,
      lastSetsOf,
      smallPlates,
      isLightForLongRun,
    ]
  );
  const focus = muscleGroups ? focusPhrase(muscleGroups) : "";
  /* The day's muscles as words, then its minutes; with no muscles to
     name, the exercise count stands in. */
  const meta = [
    focus || `${count} ${count === 1 ? "exercise" : "exercises"}`,
    ...(state !== "completed" && minutes !== null
      ? [aboutMinutes(minutes)]
      : []),
    /* As the week's day card says it (`DayPeekCard`). Without it, a push day
       on Friday read as the plan having lost its place. */
    ...(state === "planned" && movedFrom
      ? [`moved from ${formatWeekday(parseLocalDate(movedFrom))}`]
      : []),
  ];

  const openLabel = `Open ${dayLabel ?? liftDayLine(nextWorkout.dayName)} in Train`;
  const openDay = function () {
    haptic();
    trackHomeEvent("home_card_tapped", {
      card: "today_workout",
      action: "details",
    });
    navigate(dayTarget);
  };
  const start = function () {
    haptic();
    trackHomeEvent("home_card_tapped", {
      card: "today_workout",
      action: "start",
    });
    if (variant === "hero") rememberLiftPhoto(nextWorkout.dayName);
    navigate(startTarget);
  };
  const startEasier =
    readiness &&
    function () {
      /* A plain "start": nothing variant- or reason-shaped enters
         analytics (easierToday.ts, Privacy). */
      trackHomeEvent("home_card_tapped", {
        card: "today_workout",
        action: "start",
      });
      if (variant === "hero") rememberLiftPhoto(nextWorkout.dayName);
      navigate(readiness.easierTarget);
    };
  const easierFirst =
    offerEasier &&
    !!startEasier &&
    state === "planned" &&
    !inProgress &&
    variant === "hero";

  const resume = function () {
    trackHomeEvent("home_card_tapped", {
      card: "today_workout",
      action: "resume",
    });
    if (inProgress) navigate(inProgress.resumeTarget);
  };
  /* The hero says where the workout stands in place of what to know
     before it starts: its muscles, its minutes and last time's weight. */
  const underWay =
    state === "planned" && variant === "hero" ? inProgress : null;
  /* The compact card says it in its own three lines (RunCTACard says why). */
  const secondUnderWay =
    state === "planned" && variant === "compact" && inProgress
      ? standingWords(inProgress)
      : null;

  const action = underWay ? (
    <HeroInProgress session={underWay} unit={unit} onResume={resume} />
  ) : state === "planned" && inProgress ? (
    <ResumeButton session={inProgress} tinted onResume={resume} />
  ) : state === "planned" ? (
    variant === "hero" ? (
      <div className="space-y-3">
        {easierFirst && (
          <EasierLink
            summary={readiness?.easierSummary}
            onEasier={startEasier}
          />
        )}
        {readiness && (
          <ReadinessStrip
            readiness={readiness.today.readiness}
            feel={readiness.today.feel}
            onFeel={readiness.today.setFeel}
            easierSummary={readiness.easierSummary}
            onConnectBody={readiness.connectBody ?? null}
            onEasier={easierFirst ? null : startEasier}
          />
        )}
        {/* The screen's one full-width filled button is neutral (DS4,
              DESIGN_GUIDE §14i): the lifting colour stays on the data. */}
        <HeroActions openLabel={openLabel} onOpen={openDay}>
          <Button
            variant="neutral"
            className="pointer-events-auto w-full min-w-0 text-base"
            onClick={start}
          >
            <Play className="size-4 fill-current" aria-hidden="true" />
            Start workout
          </Button>
        </HeroActions>
      </div>
    ) : (
      /* The compact card under the hero keeps the screen to one filled
           button (DESIGN_GUIDE §14m rule 21): purple, but tinted. */
      <Button
        variant="lifting-tinted"
        aria-label="Start workout"
        className="pointer-events-auto shrink-0"
        onClick={start}
      >
        <Play className="size-4 fill-current" aria-hidden="true" />
        Start
      </Button>
    )
  ) : (
    // HOME-ACTION-01: a completed lift is not launchable —
    // say what happened. The hero behind still opens the day. Padding in px,
    // as on the run's card.
    <p className="pointer-events-none inline-flex min-h-11 items-center gap-[6px] rounded-full bg-muted px-[16px] text-sm font-semibold text-foreground chip-edge dark:border-transparent">
      {state === "completed" && (
        <Check className="size-4 shrink-0" aria-hidden="true" />
      )}
      <span>{statusLabel}</span>
      {state === "completed" && (
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      )}
    </p>
  );

  return (
    <SessionHero
      sport="lift"
      variant={variant}
      category={underWay ? null : category}
      title={title}
      meta={
        underWay
          ? inProgressMeta(underWay)
          : secondUnderWay
            ? secondUnderWay.facts
            : meta
      }
      kicker={secondUnderWay?.state}
      photo={liftPhoto({
        dayType: nextWorkout.dayType,
        title,
        muscleGroups,
      })}
      line={underWay || easierFirst ? null : line}
      action={action}
      preview={{
        label: openLabel,
        onOpen: openDay,
        hasButton: state === "planned" && !inProgress && variant === "hero",
      }}
    />
  );
}
