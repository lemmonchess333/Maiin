import { DURATION_BASE, DURATION_FAST, EASE_OUT } from "@/lib/motion";
import { firstHardBack } from "@/features/program/returnWeek";
import {
  isTimedLongRun,
  returnRunWhy,
  returnSpokenOf,
} from "@/lib/returnRunWhy";
import { liftDayNameIn } from "@/lib/liftDayLabel";
import { plannedIntervalPaceSPerKm, withPlannedRest } from "@/lib/intervalRest";
import RunAbout from "@/components/run/RunAbout";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import {
  formatDuration,
  formatShortWeekdayDayMonth,
  formatWeekday,
} from "@/utils/formatters";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import RunPurpose from "@/components/run/RunPurpose";
import LiftPurpose from "@/components/program/LiftPurpose";
import { nameWithOffer } from "@/lib/offeredTrial";
import { runSessionAbout, runSessionName } from "@/lib/runSessionAbout";
import { racePaceWorkFor } from "@/lib/racePace";
import {
  isRecoveryRunDay,
  runSessionPresentation,
  weekHoldsQuality,
} from "@/lib/runSessionExplainer";
import { Fragment, Suspense, useEffect, useRef, useState } from "react";
import { m } from "framer-motion";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import { X, Check, SlidersHorizontal, ChevronRight } from "lucide-react";
import { FoodIcon, LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { useNavigate } from "react-router-dom";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import { runModeWithPlan } from "@/features/program/programMaintenance";
import type { RollingSessionContext } from "@/features/program/rollingWeeksAhead";
import { resolveTrainingDayForDate } from "@/lib/trainingResolver";
import {
  manageLiftOn,
  planLiftOn,
  type LayoutDay,
  type LayoutLift,
  type SlidOut,
} from "@/lib/layOutWeek";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  getCompletionKind,
  type ClaimState,
} from "@/lib/scheduledRunCompletion";
import type { SavedRunDoc } from "@/lib/runClaims";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import FollowHeight from "@/components/ui/FollowHeight";
import { workoutTitle } from "@/hooks/useWorkouts";
import { distanceIn, distanceUnitLabel } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { runDoseLine, runMinutesLine } from "@/lib/runDose";
import {
  easyRunAdvice,
  prescriptivePaceTableFromFitness,
} from "@/lib/runPaces";
import { longRunPaceSPerKm } from "@/lib/sizingPace";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { lazyRetry } from "@/lib/lazyRetry";
import { Skeleton } from "@/components/LoadingSkeleton";
import HeatPanel from "@/components/run/HeatPanel";
import {
  coolestHourLine,
  heatLine,
  HEAT_PREVIEW_LINE,
} from "@/lib/heatAdjustment";
import { deviceTemperatureUnit } from "@/lib/temperature";
import { useHotDay } from "@/hooks/useHotDay";
import {
  isScheduledRunStartable,
  skippedRunLabel,
} from "@/lib/scheduledRunStatus";

/* Closed when Home first draws, and it brings the bottom sheet (vaul and
   Radix) with it: it loads once the card has drawn, as Home's
   DayActionSheet does. */
const ExtrasExpandSheet = lazyRetry(
  () => import("@/components/program/ExtrasExpandSheet")
);

/** Q5 P71 cap — DayPeekCard mirrors RunWeekStrip; up to 2 extras
 *  shown inline before an overflow "+N more" tap-through. */
const EXTRAS_VISIBLE_CAP = 2;

/**
 * One line of the day: a mark, words, and a chevron when it opens
 * something. Every row is the same size and starts at the same place,
 * whether it opens or not: rows of 12 and 14 px alternated here, on two
 * different steps.
 *
 * `to` is null for a row with no one place to go (a planned lift with
 * nothing saved, a slot with no run), and it is then plain text: a button
 * that does nothing is worse than no button.
 */
function PeekRow({
  to,
  label,
  icon,
  children,
}: {
  to: string | null;
  label: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  const navigate = useNavigate();
  const words = (
    <span className="min-w-0 break-words text-foreground">{children}</span>
  );
  if (!to)
    return (
      <div className="flex min-h-11 items-center gap-2 text-sm">
        {icon}
        {words}
      </div>
    );
  return (
    <button
      type="button"
      onClick={(e) => {
        // The whole card is itself a tap target (expand/collapse): without
        // this the row's navigation and the card's toggle both fire.
        e.stopPropagation();
        navigate(to);
      }}
      aria-label={label}
      className="flex min-h-11 w-full items-center gap-2 rounded-md text-left text-sm active:scale-[0.98] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {icon}
      {words}
      <ChevronRight
        className="ml-auto size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    </button>
  );
}

/** A row's mark: filled in its colour for what the day holds, and a grey
 *  outline for what left it. */
const LIFT_MARK = <LiftIcon filled className="size-4 shrink-0 text-lifting" />;
const RUN_MARK = <RunIcon filled className="size-4 shrink-0 text-running" />;
const GONE_LIFT_MARK = (
  <LiftIcon className="size-4 shrink-0 text-muted-foreground" />
);
/** What sits under a row lines up with its words: the mark and the gap. */
const UNDER_ROW = "pl-6";
/** The day's order: done first, then what is still to do, then what left
 *  the day, then the food. */
const DONE = 0;
const AHEAD = 1;
const GONE = 2;

/* Opening and closing, so the strong ease-out at a section's base step
   (`Collapse`); it opened on framer's default curve. */
const PEEK_MOTION = { duration: DURATION_BASE, ease: EASE_OUT } as const;
const PEEK_OPEN = { opacity: 1, height: "auto" } as const;
/** Clear of the tab bar below and the week strip above, which is where the
 *  other days are. */
const REVEAL_CLEAR =
  "scroll-mb-[calc(var(--tab-bar-height)+var(--safe-bottom)+16px)] scroll-mt-40";
/** Another day's words come in quickly: the card is already there. */
const DAY_FADE = { duration: DURATION_FAST, ease: EASE_OUT } as const;

export default function DayPeekCard({
  dateKey,
  todayKey,
  day = null,
  profile,
  programState,
  claimMap,
  extras,
  workouts,
  dailyTotals,
  sessionsLoading = false,
  rollingContexts = null,
  onClose,
  onManage,
}: {
  dateKey: string;
  /** Today, "yyyy-MM-dd": Home's day key, so the card and the strip agree
   *  on which day is today. */
  todayKey: string;
  /** The day as the week lays it out (`layOutWeek`), the layout the strip
   *  and today's card read: the lift it holds, and where a passed lift
   *  day's lift went. Absent reads as a day with no lift. */
  day?: LayoutDay | null;
  /** P1-4 / PR-0c: profile + programState replace the previous
   *  `schedule` + `runDays` props. The peek calls the shared
   *  training resolver which enforces date/weekKey-aware runDay
   *  matching — so tapping next Monday on the strip can no longer
   *  inherit this Monday's runDay status (the old
   *  `runDays.find(r => r.dayIndex === dow)` bug). */
  profile: UserProfile | null;
  programState: ProgramState | null;
  /** PR-J Q3 chunk B3c — derived completion source of truth.
   *  Forwarded to the resolver so the "Run completed" copy and
   *  Check icon track manual / saved-run-claim / legacy
   *  completions uniformly. Wired via `useClaimMapForProgram` in Home. */
  claimMap: Map<string, ClaimState>;
  /** PR-J Q5 chunk B3g — unclaimed saved runs for this date.
   *  Rendered as tap-through rows so a logged extra run shows on
   *  the Home day peek alongside the planned slot. Wired via
   *  `useClaimMapForProgram(programState).unclaimedByDate.get(dateKey)` in Home. */
  extras: SavedRunDoc[];
  /** The day's workouts or runs are still being read. A day with nothing
   *  found yet then shows a placeholder, not "No activity logged": on a
   *  cold start a returning person who tapped a day before the reads
   *  landed was told they had done nothing. */
  sessionsLoading?: boolean;
  /** A plan with no race date's weeks, by their Mondays
   *  (`useRollingSessionContexts`, Run24 (3)): a run's reason in the plan's
   *  terms. Home passes them; without them such a run has no reason. */
  rollingContexts?: ReadonlyMap<string, RollingSessionContext> | null;
  workouts: {
    /** Firestore doc id — the /workout/:id destination for the lift row.
     *  Optional because callers historically passed a projection; a row
     *  without one simply isn't tappable. */
    id?: string;
    /** Session identity, used to label a day's rows when it holds more than
     *  one saved workout. Titled through the shared `workoutTitle`. */
    notes?: string;
    exercises?: { sets?: { weightKg?: number; reps?: number }[] }[];
    durationMinutes?: number;
  }[];
  dailyTotals: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    mealCount: number;
  };
  onClose: () => void;
  /** PR-1: opens DayActionSheet for this date. Only rendered as a
   *  secondary CTA when there's actionable training for the day
   *  (matched lift or runDay). Home remains glance-first — the
   *  inline rows above stay summary copy, not buttons. */
  onManage?: (dateKey: string) => void;
}) {
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const motionSafe = useMotionSafe();
  const peek = useRef<HTMLDivElement>(null);
  const [prevDateKey, setPrevDateKey] = useState(dateKey);
  const [peekDirection, setPeekDirection] = useState<-1 | 0 | 1>(0);
  if (dateKey !== prevDateKey) {
    setPeekDirection(dateKey > prevDateKey ? 1 : -1);
    setPrevDateKey(dateKey);
  }
  /* The card opens under the week strip, which on Home is low enough that
     it opened behind the tab bar: a tap on a day looked like nothing
     happened. Once it has its height it comes into view, moving the page
     no further than it must (the margin is `REVEAL_CLEAR`). */
  useEffect(() => {
    const still = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const timer = window.setTimeout(
      () =>
        peek.current?.scrollIntoView?.({
          block: "nearest",
          behavior: still ? "auto" : "smooth",
        }),
      DURATION_BASE * 1000 + 20
    );
    return () => window.clearTimeout(timer);
  }, [dateKey]);
  /** The tapped day's column in the week strip, Monday first. */
  const weekdayIndex = (parseLocalDate(dateKey).getDay() + 6) % 7;
  // Q5 P71 — overflow expand-sheet state. Mirrors RunWeekStrip's
  // local handling (the parent doesn't need to know about overflow).
  const [extrasSheetOpen, setExtrasSheetOpen] = useState(false);
  const resolved = resolveTrainingDayForDate({
    dateKey,
    profile,
    programState,
    currentWeekKey: localWeekKey(parseLocalDate(todayKey)),
    claimMap,
    todayKey,
  });
  /* Today's run still to do, on a hot or extreme day: the heat line, and
     that the run can be adjusted for heat as it starts (heatAdjustment.ts).
     The weather is read only for that run, and only once location is
     allowed (`useHotDay`). */
  const todayRunAhead =
    dateKey === todayKey &&
    resolved.run.runDay !== null &&
    !resolved.run.isCompleted &&
    resolved.run.status !== "none" &&
    isScheduledRunStartable(resolved.run.status);
  const heat = useHotDay(todayRunAhead);
  const heatLineToday = heatLine(heat.weather);
  /* And today's coolest hour still ahead, where one is meaningfully
     cooler (Run26 (5)). */
  const coolestToday =
    heat.coolest && heat.weather
      ? coolestHourLine(
          heat.coolest,
          heat.weather.temperature,
          deviceTemperatureUnit()
        )
      : null;
  /* The lift is the one the week lays on the day (`layOutWeek`): today's
     is the one the today card offers, and a later day's the one the
     plan's order reaches there, so the strip, the peek and the card name
     one session. A passed lift day whose lift moved on says where it went
     (`slidOut`), and a lift day before a race says it rests. */
  const planLift = day ? planLiftOn(day) : null;
  const dayLift = {
    workout: planLift?.workout ?? null,
    index: planLift?.index ?? null,
    status: !planLift
      ? ("none" as const)
      : planLift.state === "done"
        ? ("completed" as const)
        : ("planned" as const),
    movedFrom: planLift?.movedFrom ?? null,
  };
  const slidOut = day && !planLift ? day.slidOut : [];
  /* A day before today says what happened, not how to do it (owner's
     recording, 29 November 2026): its run's dose, feel and "Why this run"
     and its lift's reason are for a session ahead, and a session it held
     that was not done says "Not done", as Your plan does. */
  const pastDay = dateKey < todayKey;
  const skippedHere = day?.skippedHere ?? [];
  const restsForRace = !!day && day.rest === "race";
  const dayLabel = formatShortWeekdayDayMonth(parseLocalDate(dateKey));
  /* The badge names what is actually on the day, not its weekday's type
     in the usual layout (`profile.weekSchedule`): a deload week can drop
     the run while Tuesday is still typed "both", and a lift moves to the
     next lift day when its own passes, so the type alone would promise
     sessions the card does not hold.
     RUNS come from the resolved plan, LIFTS from the week laid out:
     runs are date-pinned, so `runDays` is the only thing that knows
     whether this date has one, and a lift is on the day the week puts it
     (TrainWk1 call 1), or was, when it moved on from a lift day. */
  const scheduledRun = resolved.run.runDay !== null;
  /* What was done counts as much as what was planned, so a day whose lift
     moved on and that held a run says "Run day", as the strip above fills
     it. A lift that left the day names it only when nothing else is on it:
     "Rest day" over "Pull A · Not done" would be two stories. */
  const runOnDay = scheduledRun || extras.length > 0;
  const liftHere =
    workouts.length > 0 ||
    (!!day && day.sessions.some((s) => s.sport === "lift"));
  const liftLeft =
    !!day && (skippedHere.length > 0 || (day.liftDay && slidOut.length > 0));
  const liftOnDay = liftHere || (liftLeft && !runOnDay);
  const shownType: "lift" | "run" | "both" | "rest" = runOnDay
    ? liftOnDay
      ? "both"
      : "run"
    : liftOnDay
      ? "lift"
      : "rest";
  const typeLabel =
    shownType === "lift"
      ? "Lift day"
      : shownType === "run"
        ? "Run day"
        : shownType === "both"
          ? "Lift + Run day"
          : "Rest day";
  // typeColor stays inline (the sport branches are JS hexes), but the rest
  // branch is the theme-aware secondary token now. DS1b left it on the fixed
  // #8E8E93 because its "match to --muted-foreground isn't guaranteed" — the
  // 2026-08-22 owner-decided consolidation RESOLVED that by defining the
  // muted-text identity as --muted-foreground, so the equality is the
  // decision, not an assumption.
  const typeColor =
    shownType === "lift"
      ? "hsl(var(--lifting-strong))"
      : shownType === "run"
        ? "hsl(var(--running-strong))"
        : "hsl(var(--muted-foreground))";
  const typeBg =
    shownType === "lift"
      ? "hsl(var(--lifting) / 0.12)"
      : shownType === "run"
        ? "hsl(var(--running) / 0.12)"
        : "hsl(var(--muted-foreground) / 0.10)";
  let tonnage = 0;
  let totalMinutes = 0;
  workouts.forEach(function (w) {
    totalMinutes += w.durationMinutes || 0;
    (w.exercises || []).forEach(function (ex) {
      (ex.sets || []).forEach(function (s) {
        tonnage += (s.weightKg || 0) * (s.reps || 0);
      });
    });
  });
  const hasW = workouts.length > 0;
  /** More than one saved session on this date — each gets its own named row
   *  instead of the ambiguous "N sessions" collapse. */
  const multiSession = workouts.length > 1;
  const hasM = dailyTotals.mealCount > 0;
  /* Today drops the ?date= param so the diary opens on its own default
     — matching how Food.tsx's own arrows write the URL (it deletes the
     param for today rather than pinning it). A future date gets no
     link: `/food` clamps an out-of-range `?date=` back to today, so it
     would look like a broken jump. Past days need no floor (Food.tsx's
     90-day FOOD_TAP_BACK_DAYS): this card is only given days of the
     current week. Give it one if it ever reaches further back. */
  const diaryHref =
    dateKey > todayKey
      ? null
      : dateKey === todayKey
        ? "/food"
        : `/food?date=${dateKey}`;
  // Cal-A: surface the PLANNED session by name so tapping a day tells
  // you WHICH lift / run it is (not a generic "Lift + Run day"). Lift
  // name from the scheduled WorkoutDay; run name from its template
  // (honouring a per-day override).
  const plannedLiftName = dayLift.workout
    ? liftDayNameIn(
        (programState?.workouts ?? []).map((w) => w.dayName),
        dayLift.index ?? -1,
        dayLift.workout.dayName
      )
    : null;
  const runTemplateId =
    resolved.run.runDay?.userOverride || resolved.run.runDay?.templateId;
  const runTemplate = RUN_TEMPLATES.find((t) => t.id === runTemplateId);
  // Run21 (2): a long run that finishes at race pace says so, by the
  // launch's own gate.
  const runRacePace = racePaceWorkFor(
    runTemplate,
    profile,
    programState?.runPlan
  );
  const runName = nameWithOffer(
    runSessionName(runTemplate, runRacePace, unit),
    resolved.run.isCompleted ? null : resolved.run.runDay
  );
  const runAbout = runTemplate
    ? runSessionAbout(
        withPlannedRest(
          runTemplate,
          plannedIntervalPaceSPerKm(profile?.runFitness)
        ),
        {
          racePace: runRacePace,
          timedForNow: isTimedLongRun(resolved.run.runDay),
          easyAdvice: easyRunAdvice(
            prescriptivePaceTableFromFitness(profile?.runFitness)
          ),
        }
      )
    : null;
  // Read through the programme as well as the profile: a plan with no
  // race date keeps the profile on free running (Run24 (3)).
  const runPurpose =
    runTemplate && runModeWithPlan(profile, programState) !== "freeform"
      ? runSessionPresentation({
          type: runTemplate.type,
          templateId: runTemplate.id,
          currentWeek: programState?.runPlan?.currentWeek,
          totalWeeks: programState?.runPlan?.totalWeeks,
          shortBase: programState?.runPlan?.shortBase,
          distance:
            programState?.runPlan?.raceGoal?.distance ??
            profile?.raceGoal?.distance,
          weekHasQuality: weekHoldsQuality(
            programState?.runDays,
            resolved.run.runDay?.weekKey
          ),
          racePace: runRacePace?.kind,
          inRecovery: isRecoveryRunDay(
            programState?.runPlan,
            resolved.run.runDay?.date
          ),
          rolling: resolved.run.runDay?.weekKey
            ? rollingContexts?.get(resolved.run.runDay.weekKey)
            : null,
          returning:
            resolved.run.runDay &&
            returnRunWhy(
              resolved.run.runDay,
              programState?.runDays,
              returnSpokenOf(programState?.runPlan),
              unit,
              runRacePace?.kind !== "tempo" &&
                firstHardBack(programState, resolved.run.runDay)
            ),
        }).purpose
      : null;
  // Q5 P69: extras on the Home peek surface. Cap-at-2 (P71)
  // mirrors the RunWeekStrip pattern; overflow taps through to
  // /history. Counts toward the activity-section gate so a
  // rest-day-with-extras doesn't fall through to "No activity
  // logged."
  const visibleExtras = extras.slice(0, EXTRAS_VISIBLE_CAP);
  const overflowCount = Math.max(0, extras.length - EXTRAS_VISIBLE_CAP);
  /* The day's rows, in the order they matter: what was done, what is still
     to do, what left the day, then the food. The plan came first here, so a
     day's one run sat last, under a lift that had moved to Friday. */
  const rows: { key: string; rank: number; node: React.ReactNode }[] = [];
  if (multiSession)
    /* Several sessions on one day get one row each, named, going to its own
       workout: one "2 sessions" line had no single place to go. */
    workouts.forEach((w, i) => {
      rows.push({
        key: `lift-${w.id ?? i}`,
        rank: DONE,
        node: (
          <PeekRow
            to={w.id ? `/workout/${w.id}` : null}
            label={`Open ${workoutTitle(w)} details`}
            icon={LIFT_MARK}
          >
            {workoutTitle(w)}
            {(w.durationMinutes ?? 0) > 0 && (
              <Note>{formatDuration((w.durationMinutes ?? 0) * 60)}</Note>
            )}
          </PeekRow>
        ),
      });
    });
  else if (plannedLiftName || hasW)
    rows.push({
      key: "lift",
      rank: hasW || dayLift.status === "completed" ? DONE : AHEAD,
      node: (
        <>
          <PeekRow
            to={
              workouts.length === 1 && workouts[0].id
                ? `/workout/${workouts[0].id}`
                : null
            }
            label={`Open ${plannedLiftName ?? "workout"} details`}
            icon={LIFT_MARK}
          >
            {/* The lift's own name, with its minutes and volume once done.
                A saved session off the plan is named by itself. */}
            {plannedLiftName ?? workoutTitle(workouts[0])}
            {dayLift.status === "completed" && <DoneMark />}
            {dayLift.status === "planned" && dayLift.movedFrom && (
              <Note>
                moved from {formatWeekday(parseLocalDate(dayLift.movedFrom))}
              </Note>
            )}
            {hasW && totalMinutes > 0 && (
              <Note>{formatDuration(totalMinutes * 60)}</Note>
            )}
            {/* The whole figure, grouped: one session's volume runs to a few
                thousand, and "6.7k kg" asks the reader to expand the k
                before the unit. */}
            {hasW && tonnage > 0 && (
              <Note>{`${Math.round(liftVolumeIn(tonnage, liftUnit)).toLocaleString()} ${liftUnitLabel(liftUnit)}`}</Note>
            )}
          </PeekRow>
          {/* The planned lift's reason. Outside the row: it can be a button,
              and a disclosure cannot sit inside one. */}
          {plannedLiftName && !pastDay && (
            <LiftPurpose
              programme={programState}
              day={dayLift.workout}
              date={dateKey}
              experience={profile?.experience}
              className={UNDER_ROW}
            />
          )}
        </>
      ),
    });
  /* A run row only for a slot on this date (PR-0c): none rather than a
     "Run scheduled" line inherited from another week. */
  if (resolved.run.runDay) {
    const runDayId = resolved.run.runDay.id;
    const done = resolved.run.isCompleted;
    const claimedRunId =
      done && runDayId
        ? (claimMap.get(runDayId)?.claimedSavedRunId ?? null)
        : null;
    const isManual =
      done && !!runDayId && getCompletionKind(runDayId, claimMap) === "manual";
    const left = done
      ? null
      : resolved.run.status === "skipped"
        ? skippedRunLabel(resolved.run.runDay).toLowerCase()
        : resolved.run.status === "race_no_show"
          ? "race day passed"
          : pastDay
            ? "Not done"
            : null;
    rows.push({
      key: "run",
      rank: done ? DONE : left ? GONE : AHEAD,
      node: (
        <>
          <PeekRow
            to={claimedRunId ? `/run/${claimedRunId}` : null}
            label={`Open ${runName} details`}
            icon={
              left ? (
                <RunIcon className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                RUN_MARK
              )
            }
          >
            {/* The run's own name leads; where it stands follows. A run
                ticked off by hand says so and has a fainter tick (Q2). */}
            {runName}
            {isManual && <Note>manual</Note>}
            {left && <Note>{left}</Note>}
            {done && <DoneMark faint={isManual} />}
          </PeekRow>
          {runTemplate && !pastDay && (
            <div className={cn(UNDER_ROW, "space-y-1")}>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <span className="font-mono tabular-nums">
                  {runTemplate.config.targetDistanceKm
                    ? runDoseLine(
                        runTemplate,
                        longRunPaceSPerKm(profile, programState?.runPlan),
                        undefined,
                        unit
                      )
                    : `${
                        runMinutesLine(
                          runTemplate,
                          null,
                          plannedIntervalPaceSPerKm(profile?.runFitness)
                        ) ?? `${runTemplate.estimatedDuration} min`
                      } total`}
                </span>
                {/* Run21 (2): the session's one feel line. */}
                {" · "}
                {runAbout?.feel}
              </p>
              <RunPurpose>
                <RunAbout about={runAbout} why={runPurpose} />
              </RunPurpose>
              {todayRunAhead && heat.level !== "none" && heatLineToday && (
                <HeatPanel
                  level={heat.level}
                  line={heatLineToday}
                  coolest={coolestToday}
                  note={HEAT_PREVIEW_LINE}
                />
              )}
            </div>
          )}
        </>
      ),
    });
  }
  /* Runs off the plan. Done is done: in full colour, first with the rest of
     what was done, and called extra after its name. */
  visibleExtras.forEach((extra) =>
    rows.push({
      key: `extra-${extra.id}`,
      rank: DONE,
      node: <ExtraRunRow extra={extra} />,
    })
  );
  if (overflowCount > 0)
    rows.push({
      key: "extras-more",
      rank: DONE,
      node: (
        <button
          type="button"
          onClick={() => setExtrasSheetOpen(true)}
          aria-label={`${overflowCount} more extra ${overflowCount === 1 ? "run" : "runs"} logged for this date, open all`}
          className={cn(
            UNDER_ROW,
            "flex min-h-11 w-full items-center rounded-md text-left text-sm font-semibold text-foreground active:scale-[0.98] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          )}
        >
          +{overflowCount} more extra {overflowCount === 1 ? "run" : "runs"}
        </button>
      ),
    });
  /* A passed lift day's lift that moved on: where it went, so the day is
     never read as a lift missed (TrainWk1). One skipped from this day stays
     here, skipped, and the Manage sheet restores it. */
  slidOut.forEach((gone) =>
    rows.push({
      key: `gone-${gone.lift.index ?? gone.to}`,
      rank: GONE,
      node: (
        <LiftNoteRow
          name={liftName(programState, gone.lift)}
          note={whereItWent(gone, todayKey, pastDay)}
        />
      ),
    })
  );
  skippedHere.forEach((lift) =>
    rows.push({
      key: `skipped-${lift.index}`,
      rank: GONE,
      node: <LiftNoteRow name={liftName(programState, lift)} note="skipped" />,
    })
  );
  if (restsForRace)
    rows.push({
      key: "race-rest",
      rank: GONE,
      node: <LiftNoteRow note="Rest before your race" />,
    });
  if (hasM)
    rows.push({
      key: "food",
      rank: GONE + 1,
      node: (
        <PeekRow
          to={diaryHref}
          label={`Open the food diary for ${dayLabel}`}
          icon={<FoodIcon filled className="size-4 shrink-0 text-nutrition" />}
        >
          {/* The food diary's row, so its grams are the food surface's,
              unspaced ("140g"), as Home's Food card writes them. */}
          <span className="font-mono tabular-nums">
            {dailyTotals.calories.toLocaleString()} {CALORIE_UNIT} {"·"}{" "}
            {Math.round(dailyTotals.protein)}g protein
          </span>
        </PeekRow>
      ),
    });
  rows.sort((x, y) => x.rank - y.rank);
  return (
    <m.div
      ref={peek}
      className={REVEAL_CLEAR}
      initial={motionSafe({ opacity: 0, height: 0 })}
      animate={PEEK_OPEN}
      exit={motionSafe({ opacity: 0, height: 0 })}
      transition={PEEK_MOTION}
      /* Clipped only while it opens or closes, as `Collapse` is: clipped
         still, it cut the card's own shadow off, and the card read flatter
         than the cards round it (the owner's recording, 1 December 2026). */
      onAnimationStart={() => {
        if (peek.current) peek.current.style.overflow = "hidden";
      }}
      onAnimationComplete={(definition) => {
        if (definition === PEEK_OPEN && peek.current)
          peek.current.style.overflow = "";
      }}
    >
      {/*
        Padding, hierarchy and a tie back to the strip.

        This card was `py-1.5` — 6px — where every other card in the app
        uses 12-16px, and its three tiers of information (the date, the
        day-type pill, the session rows) were all `text-xs`, so nothing
        told the eye what to read first. Reported simply as "it looks
        bad", which it did: squeezed against its own edges and flat.

        `py-3` matches the documented compact-card padding, and the date
        steps up to `text-sm` so there is one clear heading above the
        rows. The caret is the other half: the card appears below a week
        strip you just tapped, and nothing connected the two — it read as
        an unrelated box that showed up. Pointing at the row it came from
        makes the relationship obvious without a word of copy.
      */}
      {/* As wide as the week card above it: inset 4 pt a side, it was the
          one card on Home out of line with the rest. The caret stands under
          the day tapped, in the week strip's own columns (the card's 16 pt
          padding, seven columns 6 pt apart), and slides to the next one;
          it stood at the middle whichever day was tapped. */}
      <div className="pt-1">
        <div aria-hidden="true" className="relative h-1">
          <div
            className="absolute bottom-0 left-4 transition-transform duration-250 ease-move motion-reduce:transition-none"
            style={{
              width: "calc((100% - 2rem - 36px) / 7)",
              transform: `translateX(calc(${String(weekdayIndex)} * (100% + 6px)))`,
            }}
          >
            <div className="mx-auto size-2.5 rotate-45 rounded-[2px] bg-card -mb-1.5" />
          </div>
        </div>
        {/* Another day's card follows its height over DURATION_BASE, so the
            cards below move with it instead of jumping, and its words glide
            in subtly from the direction of the tapped day (`FollowHeight`). */}
        <FollowHeight>
          <m.div
            key={dateKey}
            initial={
              peekDirection === 0
                ? false
                : motionSafe({ opacity: 0, x: peekDirection * 10 })
            }
            animate={{ opacity: 1, x: 0 }}
            transition={DAY_FADE}
            className="relative rounded-2xl bg-card p-4 space-y-1 surface-flat"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {dayLabel}
                </span>
                <span
                  className="text-xs font-medium px-2 py-0.5 rounded-full"
                  /* The bg comes from the pair, never `typeColor + "18"` —
                   the rest branch is a var() string and hex-alpha concat
                   onto it is invalid CSS (the pill silently loses its
                   tint). Caught in self-review before the frame did. */
                  style={{ backgroundColor: typeBg, color: typeColor }}
                >
                  {typeLabel}
                </span>
              </div>
              <IconButton
                onClick={onClose}
                aria-label="Close day details"
                size="md"
                className="-my-2 -mr-3 text-muted-foreground"
                icon={<X />}
              />
            </div>
            {rows.length > 0 ? (
              <div>
                {rows.map((row) => (
                  <Fragment key={row.key}>{row.node}</Fragment>
                ))}
              </div>
            ) : sessionsLoading ? (
              <Skeleton className="h-4 w-32" />
            ) : (
              <p className="py-2 text-sm text-muted-foreground">
                {pastDay ? "Nothing logged" : "Nothing planned"}
              </p>
            )}
            {/* PR-1: secondary "Manage" CTA. Only rendered when the
              day has a matched lift or runDay AND a parent supplied
              onManage. Home remains glance-first: this is the only
              affordance that exposes day-level actions; the summary
              rows above stay informational.

              Sits BELOW the sessions, not between them and the heading.
              Above, it put a verb where the eye expects the day's
              content — you read "Wed 12 Aug / Manage day / Legs — Squat
              Focus" — and it claimed a full 44px row while rendering as
              the smallest text on the card. Content first, action last
              is both the conventional card order and the one that stops
              a 44px touch target reading as an accident. */}
            {onManage &&
              (resolved.run.runDay !== null ||
                manageLiftOn(day).workout !== null) && (
                <div className="pt-2 border-t border-border/40">
                  <Button
                    variant="ghost"
                    fullWidth
                    leftIcon={<SlidersHorizontal className="size-4" />}
                    onClick={() => onManage(dateKey)}
                    className="-mb-2 text-sm font-semibold text-foreground px-2 rounded-lg"
                  >
                    Manage day
                  </Button>
                </div>
              )}
          </m.div>
        </FollowHeight>
      </div>
      <Suspense fallback={null}>
        <ExtrasExpandSheet
          open={extrasSheetOpen}
          onClose={() => setExtrasSheetOpen(false)}
          dateKey={dateKey}
          extras={extras}
        />
      </Suspense>
    </m.div>
  );
}

/** A lift's name as Train names it in its week ("Pull B"). */
function liftName(programState: ProgramState | null, lift: LayoutLift): string {
  return lift.workout
    ? liftDayNameIn(
        (programState?.workouts ?? []).map((w) => w.dayName),
        lift.index ?? -1,
        lift.workout.dayName
      )
    : "Lift";
}

/** Where a passed lift day's lift went: to a later day, still to do this
 *  week, or skipped. On a day before today a lift still to do was not
 *  done there, and says so as Your plan does: "Not done". */
function whereItWent(
  gone: SlidOut,
  todayKey: string,
  pastDay: boolean
): string {
  return gone.to === "skipped"
    ? "skipped"
    : gone.to === "still-to-do"
      ? pastDay
        ? "Not done"
        : "still to do"
      : gone.to === todayKey
        ? "moved to today"
        : `moved to ${formatWeekday(parseLocalDate(gone.to))}`;
}

/** What follows a row's name, in grey: " · moved to Friday". The dot holds
 *  to the word before it, so a line never starts with one. */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-muted-foreground">
      {"\u00a0· "}
      {children}
    </span>
  );
}

function DoneMark({ faint = false }: { faint?: boolean }) {
  return (
    <Check
      className={cn(
        "ml-1 inline size-3.5 align-[-2px] text-success",
        faint && "opacity-50"
      )}
      aria-label="Done"
      role="img"
    />
  );
}

/** A line about a lift the day does not hold to do: one that moved on,
 *  one skipped from it, or a day that rests before a race. */
function LiftNoteRow({ name, note }: { name?: string; note: string }) {
  return (
    <PeekRow to={null} label="" icon={GONE_LIFT_MARK}>
      {name ? (
        <>
          {name}
          <Note>{note}</Note>
        </>
      ) : (
        <span className="text-muted-foreground">{note}</span>
      )}
    </PeekRow>
  );
}

/** A run off the plan: "5 km easy run · extra". A run with no usable
 *  distance is named by its type alone. */
function ExtraRunRow({ extra }: { extra: SavedRunDoc }) {
  const unit = useDistanceUnit();
  const dist =
    typeof extra.distance === "number" && extra.distance > 0
      ? distanceIn(extra.distance, unit)
      : null;
  const distanceText =
    dist === null
      ? null
      : `${Number.isInteger(dist) ? dist : dist.toFixed(1)} ${distanceUnitLabel(unit)}`;
  const type =
    typeof extra.type === "string" && extra.type !== "run" ? extra.type : "";
  // "Intervals" and "race" are nouns already: "3 km intervals", not
  // "3 km intervals run".
  const noun = type === "intervals" || type === "race" ? type : `${type} run`;
  const words = `${distanceText ?? ""} ${noun.trim()}`.trim();
  const name = words.charAt(0).toUpperCase() + words.slice(1);
  return (
    <PeekRow
      to={`/run/${extra.id}`}
      label={`Extra run: ${distanceText ?? "Run"} ${type || "run"}, tap to open`}
      icon={RUN_MARK}
    >
      {name}
      <Note>extra</Note>
    </PeekRow>
  );
}
