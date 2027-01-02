import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePageSearchParams } from "@/hooks/usePageSearchParams";
import type { SessionsInFlight } from "@/hooks/useSessionsInFlight";
import { useAuth } from "@/lib/auth";
import { useBackDismiss } from "@/lib/backDismiss";
import { RESUME_PARAM } from "@/lib/resumeParam";
import { liftsWait, runsAreOff } from "@/lib/runPause";
import type { ClaimState } from "@/lib/scheduledRunCompletion";
import {
  resumableLift,
  resumableWorkout,
  type ResumableLift,
  type ResumableWorkout,
} from "@/lib/sessionsInFlight";
import type { EasierTodayRecommendation } from "./easierToday";
import type { SessionVariant } from "./expressSession";
import { nextPlanLiftIndex } from "@/lib/layOutWeek";
import { isLiftBesideCarried, withLegsBesideCarried } from "./carriedLifts";
import type { WeekRun } from "@/lib/weekRuns";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import { openLiftSession } from "./openLiftSession";
import { weekRolloverAnchor } from "./programMaintenance";
import type { ProgramExercise, ProgramState, WorkoutDay } from "./programTypes";
import {
  sessionDayContext,
  usualLiftBudget,
  type SessionDayContext,
} from "./sessionDay";
import {
  useEasierTodayRecommendation,
  useHardRunBefore,
} from "./useEasierTodayRecommendation";
import { loadContextFrom } from "./startingLoads";

export interface SessionGymOverride {
  dayIndex: number;
  profileId: string;
  day: WorkoutDay;
  equipment?: string;
}

/**
 * Starting a lift session, for Train and for a lift's own page (TrainWk1
 * call 2): which day's workout is open over the screen and as which
 * variant, the time chooser, Resume, and the links that start one
 * (`?start=1`, `easier=1`, `express=1`, `resume=1`, each with the day).
 *
 * One hook so the two screens start a session one way. Train mounts it on
 * both tabs: Home's Start opens the workout over whichever tab Train
 * opens on. `LiftSessionView` offers the starts and `LiftSessionOverlays`
 * draws the chooser and the workout.
 */
export interface LiftSession {
  /** The plan's next lift (the cursor), or -1 on a past week or before
   *  the plan has loaded. */
  todayIndex: number;
  /** The day whose workout is open, or null. */
  sessionDayIndex: number | null;
  sessionOpen: boolean;
  sessionVariant: SessionVariant;
  sessionBudgetMinutes: number;
  /** Non-destructive adapted day for a one-off gym/travel kit override. */
  sessionGymOverride?: SessionGymOverride | null;
  /** Opened from Resume: the workout carries on without asking again. */
  resumeOnOpen: boolean;
  /** The day the time chooser is open for, or null. */
  expressChooserDay: number | null;
  /** "Go easier today", for the chooser's day or else the cursor's. */
  easierRecommendation: EasierTodayRecommendation | null;
  hardRunBefore: (startedAt: number) => boolean;
  /** How the plan's days run (rests, the usual time, the plates). */
  sessionContext: SessionDayContext;
  /** The person's usual session time, which Start trims to, or null. */
  usualBudget: number | null;
  /** Every lift of the plan, in its day. */
  planLifts: ProgramExercise[];
  /** The workout under way on this phone that Resume would open: a
   *  programme day's, a saved routine's or an empty workout's. */
  workoutInFlight: ResumableWorkout | null;
  /** The programme day's, when that is what is under way. */
  resumable: ResumableLift | null;
  /** The run under way on this phone, and a way to read both again. */
  inFlight: SessionsInFlight & { refresh: () => void };
  /** Start, as Train's own Start does. */
  start: (dayIndex: number, variant?: SessionVariant) => void;
  /** "Go easier today": one set less per lift, lighter loads. */
  startEasier: (dayIndex: number) => void;
  /** Start today's session adapted for a different gym/travel profile. */
  startWithGymProfile?: (
    dayIndex: number,
    adaptedDay: WorkoutDay,
    profileId: string,
    equipment?: string
  ) => void;
  resume: (lift: ResumableLift) => void;
  /** "Short on time?": the chooser for `dayIndex`. */
  openChooser: (dayIndex: number) => void;
  closeChooser: () => void;
  /** The chooser's start: its day, as `variant`. */
  startChosen: (variant: SessionVariant) => void;
  /** The chooser's lighter day instead, in full. */
  swapToDay: (dayIndex: number) => void;
  closeSession: () => void;
}

/** How long a link that opens a day waits for the plan to reach this week. */
const WEEK_WAIT_MS = 3000;

export function useLiftSession({
  programState,
  inFlight,
  linkedDay,
  viewingHistory,
  savedWorkouts = [],
  savedRuns = [],
  runClaims,
}: {
  programState: ProgramState | null;
  /** The saved lift sessions read for the screen (`useWorkouts`): a day a
   *  plan lift was done on is taken, as the week's layout takes it. */
  savedWorkouts?: ReadonlyArray<{ id: string; date: string }>;
  /** Same evidence as the calendar, without another query. */
  savedRuns?: readonly WeekRun[];
  /** Present only when Train knows which scheduled runs are still due. */
  runClaims?: Map<string, ClaimState>;
  /** The sessions under way on this phone (`useSessionsInFlight`), read
   *  again as a workout closes. */
  inFlight: SessionsInFlight & { refresh: () => void };
  /** The day the address names: Train's `?day=N`, or the page's own. A
   *  `start`, `easier`, `express` or `resume` link opens this day. */
  linkedDay: number | null;
  /** A past week is on screen. */
  viewingHistory: boolean;
}): LiftSession {
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = usePageSearchParams();

  // Today index: the session the week lays next, the one Home offers too
  // when a delayed leg day needs to give way to a run.
  const todayIndex = useMemo(() => {
    if (!programState || viewingHistory) return -1;
    return nextPlanLiftIndex(
      programState,
      profile ?? null,
      localDateString(new Date()),
      savedWorkouts,
      savedRuns
    );
  }, [programState, viewingHistory, profile, savedWorkouts, savedRuns]);

  const [sessionDayIndex, setSessionDayIndex] = useState<number | null>(null);
  // The week rollover waits while a session is open, so its finish lands on
  // the week it started in (`openLiftSession`).
  const sessionOpen = sessionDayIndex !== null;
  useEffect(() => (sessionOpen ? openLiftSession() : undefined), [sessionOpen]);
  // PROGRAM-FLEX-01: Express Session chooser target + chosen variant.
  // The chooser opens only when asked for; Start workout stays one tap.
  const [expressChooserDay, setExpressChooserDay] = useState<number | null>(
    null
  );
  const [sessionBudgetMinutes, setSessionBudgetMinutes] = useState<number>(60);
  const [sessionVariant, setSessionVariant] = useState<SessionVariant>("full");
  const [sessionGymOverride, setSessionGymOverride] =
    useState<SessionGymOverride | null>(null);
  // Opened from Resume: the workout carries on without asking again.
  const [resumeOnOpen, setResumeOnOpen] = useState(false);
  const resumeRequestRef = useRef(0);

  /* Back during a lift does what the session's own Close does: the
     session closes to Train, its draft waits to be resumed, and the
     session says it was kept as it goes. Without it, Back would leave the
     page. A sheet in the session registers after this one, so Back closes
     that first. */
  const refreshInFlight = inFlight.refresh;
  const closeSession = useCallback(() => {
    resumeRequestRef.current += 1;
    setSessionDayIndex(null);
    setSessionVariant("full");
    setSessionGymOverride(null);
    setResumeOnOpen(false);
    // What was kept (or finished) is read again for the day card's strip.
    refreshInFlight();
  }, [refreshInFlight]);
  useBackDismiss(sessionOpen, closeSession);

  const hardRunBefore = useHardRunBefore();
  /* The lift the week lays on today, where Sunday's long run is today too:
     its leg lifts open at half weight. */
  const besideLongRun =
    todayIndex >= 0 &&
    isLiftBesideCarried(
      programState,
      localDateString(new Date()),
      profile?.weekSchedule
    )
      ? todayIndex
      : undefined;
  const offeredIndex = expressChooserDay ?? todayIndex;
  const offeredDay = programState?.workouts[offeredIndex];
  const easierRecommendation = useEasierTodayRecommendation(
    offeredDay,
    programState?.raceWeek,
    runsAreOff(programState?.runPlan?.pause)
      ? undefined
      : programState?.runDays,
    runClaims,
    !!offeredDay &&
      besideLongRun === offeredIndex &&
      withLegsBesideCarried(offeredDay, programState?.settings) !== offeredDay
  );

  const planLifts = useMemo(
    () => programState?.workouts.flatMap((day) => day.exercises) ?? [],
    [programState?.workouts]
  );

  // The trim at Start retires with plans built to fit the time (Lift4 (5)):
  // only a plan from before then still trims to the person's usual time.
  const liftBudget = profile?.liftTimeBudgetMinutes;
  const usualBudget = usualLiftBudget(programState, liftBudget);
  const sessionContext: SessionDayContext = {
    ...sessionDayContext(programState, profile),
    ...(besideLongRun !== undefined && { besideLongRun }),
  };

  // A plan built to fit the person's time (Lift4 (5)) starts in full;
  // one built before that still trims to their usual time at Start.
  const start = useCallback(
    (day: number, variant?: SessionVariant) => {
      resumeRequestRef.current += 1;
      setSessionGymOverride(null);
      setSessionBudgetMinutes(usualBudget ?? 60);
      setSessionVariant(
        variant ?? (usualBudget === null ? "full" : "time_budget")
      );
      setSessionDayIndex(day);
    },
    [usualBudget]
  );
  const startEasier = useCallback((day: number) => {
    resumeRequestRef.current += 1;
    setSessionGymOverride(null);
    setSessionVariant("easier_today");
    setSessionDayIndex(day);
  }, []);
  const startWithGymProfile = useCallback(
    (
      dayIndex: number,
      adaptedDay: WorkoutDay,
      profileId: string,
      equipment?: string
    ) => {
      resumeRequestRef.current += 1;
      setExpressChooserDay(null);
      setSessionGymOverride({
        dayIndex,
        profileId,
        day: adaptedDay,
        equipment,
      });
      setSessionVariant("full");
      setSessionDayIndex(dayIndex);
    },
    []
  );

  /* Resume, from the In progress strip, opens the workout as it was
     started (its variant or gym-kit override) and carries on without
     asking "Resume Push A?" again. */
  const openResumedLift = useCallback(
    (lift: ResumableLift) => {
      const requestId = ++resumeRequestRef.current;
      if (lift.gymProfileId && programState) {
        const storedDay = programState.workouts[lift.dayIndex];
        if (storedDay) {
          const gymProfileId = lift.gymProfileId;
          void import("@/lib/gymProfiles").then(
            ({ getAllGymProfiles, adaptWorkoutDayForGymProfile }) => {
              if (resumeRequestRef.current !== requestId) return;
              const gymProfile = getAllGymProfiles(profile?.uid).find(
                (p) => p.id === gymProfileId
              );
              if (gymProfile) {
                const { adaptedDay } = adaptWorkoutDayForGymProfile(
                  storedDay,
                  gymProfile,
                  profile?.injuries ?? [],
                  profile?.experience,
                  {
                    primaryGoal: programState.primaryGoal,
                    loadContext: loadContextFrom(profile),
                    loadUnit: programState.settings?.loadUnit,
                    smallPlates: programState.settings?.smallPlates === true,
                    pullUps: profile?.pullUps,
                  }
                );
                setSessionGymOverride({
                  dayIndex: lift.dayIndex,
                  profileId: gymProfileId,
                  day: adaptedDay,
                  equipment: gymProfile.equipment,
                });
              } else {
                setSessionGymOverride(null);
              }
              setSessionBudgetMinutes(
                usualLiftBudget(programState, liftBudget) ?? 60
              );
              setSessionVariant("full");
              setResumeOnOpen(true);
              setSessionDayIndex(lift.dayIndex);
            }
          );
          return;
        }
      }
      setSessionGymOverride(null);
      setSessionBudgetMinutes(usualLiftBudget(programState, liftBudget) ?? 60);
      setSessionVariant(lift.variant);
      setResumeOnOpen(true);
      setSessionDayIndex(lift.dayIndex);
    },
    [programState, liftBudget, profile]
  );

  const startChosen = useCallback(
    (variant: SessionVariant) => {
      const idx = expressChooserDay;
      setExpressChooserDay(null);
      if (idx === null) return;
      setSessionGymOverride(null);
      setSessionBudgetMinutes(usualBudget ?? 60);
      setSessionVariant(variant);
      setSessionDayIndex(idx);
    },
    [expressChooserDay, usualBudget]
  );
  const swapToDay = useCallback((index: number) => {
    setExpressChooserDay(null);
    setSessionGymOverride(null);
    setSessionVariant("full");
    setSessionDayIndex(index);
  }, []);

  // D2: with an illness the lifts wait. A link that starts one, kept from
  // before it was said, only opens the day; one under way still resumes.
  const waits = liftsWait(programState?.runPlan?.pause);

  // The plan page's week reset opens a day's Express session (XB1 call 2).
  const expressRequested = searchParams.get("express") === "1";
  // Home's links, read below.
  const startRequested = searchParams.get("start") === "1";
  const resumeRequested = searchParams.get(RESUME_PARAM) === "1";
  /* A link names a day of this week. Train stays mounted behind Home, so on
     a Monday it can still hold last week's plan for a moment after Home has
     moved on, where that day is already done: Start then only opened Train.
     It waits for this week's, and goes on with the plan it has when that
     does not come (no signal). */
  const weekAnchor =
    programState && profile ? weekRolloverAnchor(programState, profile) : null;
  const linkWaits =
    (expressRequested || startRequested || resumeRequested) &&
    weekAnchor !== null &&
    weekAnchor.weekKey < localWeekKey();
  const [waitedEnough, setWaitedEnough] = useState(false);
  useEffect(() => {
    if (!linkWaits) return;
    const timer = setTimeout(() => setWaitedEnough(true), WEEK_WAIT_MS);
    return () => {
      clearTimeout(timer);
      setWaitedEnough(false);
    };
  }, [linkWaits]);
  const linkPlan = linkWaits && !waitedEnough ? null : programState;
  useEffect(() => {
    if (!expressRequested || !linkPlan) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("express");
        return next;
      },
      { replace: true }
    );
    if (waits) return;
    const day = linkedDay === null ? null : linkPlan.workouts[linkedDay];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-shot deep link, consumed above
    if (day && !day.completed && !day.skipped) setExpressChooserDay(linkedDay);
  }, [expressRequested, linkPlan, waits, linkedDay, setSearchParams]);

  // Home's Today card links here with `?day=N&start=1` (DS3): Start on Home
  // begins the session. Begin it the way the day's own Start does, once,
  // then drop `start` from the URL so a refresh or a back navigation lands
  // on the day instead of starting it again. A finished or skipped day just
  // opens. N is the day Home showed, which can differ from the rotation
  // cursor; starting a day off the cursor is already supported, it is what
  // the lighter-day swap does.
  /* Home's readiness link adds `easier=1` (whole-app grill Q40): the same
     start, as Train's own "Go easier today" (one set less per lift,
     lighter loads). It is offered there, never chosen for the person. */
  const easierRequested = searchParams.get("easier") === "1";
  useEffect(() => {
    if (!startRequested || !linkPlan) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("start");
        next.delete("easier");
        return next;
      },
      { replace: true }
    );
    if (viewingHistory || waits || linkedDay === null) return;
    const day = linkPlan.workouts[linkedDay];
    if (!day || day.completed || day.skipped) return;
    /* eslint-disable react-hooks/set-state-in-effect -- a one-shot reaction
       to the deep link, consumed above so it cannot repeat */
    setSessionGymOverride(null);
    if (easierRequested) {
      // Train's own Easier today, as its row starts it.
      setSessionVariant("easier_today");
    } else {
      const budget = usualLiftBudget(linkPlan, liftBudget);
      setSessionBudgetMinutes(budget ?? 60);
      setSessionVariant(budget === null ? "full" : "time_budget");
    }
    setSessionDayIndex(linkedDay);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [
    startRequested,
    easierRequested,
    linkPlan,
    waits,
    viewingHistory,
    linkedDay,
    liftBudget,
    setSearchParams,
  ]);

  /* Home links here with `?day=N&resume=1`, dropped once read like
     `start`; a workout that can no longer be resumed (finished on another
     phone, the week moved on) just opens its day. */
  const draftsInFlight = inFlight.drafts;
  useEffect(() => {
    if (!resumeRequested || !linkPlan) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(RESUME_PARAM);
        return next;
      },
      { replace: true }
    );
    if (viewingHistory || linkedDay === null) return;
    const lift = resumableLift(
      draftsInFlight,
      linkPlan,
      sessionDayContext(linkPlan, profile)
    );
    // A one-shot reaction to the deep link, consumed above so it cannot
    // repeat.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    if (lift?.dayIndex === linkedDay) openResumedLift(lift);
  }, [
    resumeRequested,
    linkPlan,
    viewingHistory,
    linkedDay,
    profile,
    draftsInFlight,
    openResumedLift,
    setSearchParams,
  ]);

  // The workout under way on this phone that Resume would open as it was,
  // a programme day's or a saved routine's.
  const workoutInFlight = programState
    ? resumableWorkout(
        inFlight.drafts,
        programState,
        sessionContext,
        inFlight.routines
      )
    : null;
  const resumable =
    workoutInFlight?.kind === "programme" ? workoutInFlight : null;

  return {
    todayIndex,
    sessionDayIndex,
    sessionOpen,
    sessionVariant,
    sessionBudgetMinutes,
    sessionGymOverride,
    resumeOnOpen,
    expressChooserDay,
    easierRecommendation,
    hardRunBefore,
    sessionContext,
    usualBudget,
    planLifts,
    workoutInFlight,
    resumable,
    inFlight,
    start,
    startEasier,
    startWithGymProfile,
    resume: openResumedLift,
    openChooser: setExpressChooserDay,
    closeChooser: () => setExpressChooserDay(null),
    startChosen,
    swapToDay,
    closeSession,
  };
}
