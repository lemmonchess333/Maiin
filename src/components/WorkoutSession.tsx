import { DURATION_BASE, EASE_DRAWER } from "@/lib/motion";
import {
  keptSwapStarts,
  rebasedPrescription,
  sessionExercise,
  sessionPrescription,
  toSessionProgression,
  type SessionPrescription,
} from "@/features/program/sessionCompletion";
import type { CompletedSessionData } from "@/features/program/useProgram";
import {
  weekRolledOnSinceKept,
  type ProgrammeCompletionContext,
} from "@/lib/workoutCompletion";
import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
  Suspense,
  type ReactNode,
} from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import {
  liftFinishAtOpen,
  liftFinishTransition,
  liftFinishView,
  type LiftFinish,
  type LiftFinishEvent,
} from "@/lib/liftFinish";
import { minutesToLastSet } from "@/lib/liftLength";
import { holdSessionsInFlight } from "@/lib/sessionsInFlightHold";
import { formatDayMonthYear, formatClock } from "@/utils/formatters";
import {
  showsRpeByDefault,
  toExperience,
} from "@/features/program/experienceModel";
import type {
  ProgramExercise,
  ProgramState,
} from "@/features/program/programTypes";
import { cn } from "@/lib/utils";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { liftDayLine } from "@/lib/liftDayLabel";
import { haptic } from "@/lib/haptic";
import {
  ArrowRight,
  RotateCcw,
  Check,
  X,
  Trophy,
  Info,
  Disc,
  Timer,
  Trash2,
  Plus,
  MoreHorizontal,
  ChevronDown,
  Pin,
  PinOff,
  Volume2,
  VolumeX,
  Watch,
} from "lucide-react";
import type { Exercise } from "@/lib/exercises";
import { useCustomExercises } from "@/lib/customExercises";
import { readAllPinnedCues, writePinnedCue } from "@/lib/exercisePinnedNotes";
import { exerciseAddedToday } from "@/features/program/sessionAdd";
import { addedLiftWeightFromSets } from "@/features/program/carriedLoads";
import { accountStartMs, startDayKey } from "@/lib/startDay";
import AnniversaryGate from "@/components/workout/AnniversaryGate";
import {
  cursorAfterRemoval,
  isAddedToday,
  removedFromSession,
  withoutPlace,
} from "@/features/program/sessionRemove";
import { generateInstanceId } from "@/features/program/programTypes";
import { workoutSourceForScope } from "@/features/program/emptyWorkout";
import { isLighterForTheDay } from "@/features/program/fullLoad";
import {
  leaveSuperset,
  nextInSuperset,
  supersetAt,
  supersetWith,
  supersetWithNext,
  supersetNumbers,
} from "@/features/program/superset";

import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  FIELD_EDGE,
  optionTile,
  SECONDARY_ON_CARD_EDGE,
} from "@/components/ui/buttonClasses";
import { Card } from "@/components/ui/Card";
import SectionLabel from "@/components/ui/SectionLabel";
import ExerciseRowSummary from "@/components/program/ExerciseRowSummary";
import LoweredLine from "@/components/program/LoweredLine";
import StretchedLine from "@/components/program/StretchedLine";
import StepOfferLine from "@/components/program/StepOfferLine";
import {
  stepFor,
  type StepLimits,
  type WeekStepOffer,
} from "@/features/program/bodyweightSteps";
import CoachVoiceSheet from "@/components/run/CoachVoiceSheet";
import EditSetSheet from "@/components/workout/EditSetSheet";
import RestAnnouncer, {
  type RestAnnouncerHandle,
} from "@/components/workout/RestAnnouncer";
import SetTypeChip from "@/components/workout/SetTypeChip";
import { sessionRecords } from "@/features/program/sessionRecords";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { m, AnimatePresence } from "framer-motion";
import { fetchSavedWorkouts } from "@/lib/savedWorkouts";
import {
  lastSetsByExercise,
  lastSetsBySlot,
  type LastSet,
} from "@/features/program/lastSets";
import {
  startingSetRows,
  type StartFrom,
} from "@/features/program/setStartValues";
import { swappedForToday } from "@/features/program/sessionSwap";
import {
  answerSwaps,
  finishSwaps,
  type SwapQuestion,
} from "@/features/program/swapRuns";
import { followedWeight } from "@/features/program/sessionSets";
import { loadContextFrom } from "@/features/program/startingLoads";
import type { SwapToKeep } from "@/components/workout/KeepSwapSheet";
import type { LoadedBar } from "@/components/workout/PlateCalculatorSheet";
import {
  buildInitialSetLogs,
  toCompletionSetLogs,
} from "@/features/program/warmupRamp";
import { formatRepTarget } from "@/features/program/repTarget";
import { isSetEligibleForStrengthPr } from "@/features/program/sessionSetPolicy";
import { auth, db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { DEFAULT_REST_SECONDS } from "@/features/program/programTypes";
import {
  restSecondsFor,
  WARMUP_REST_SECONDS,
  warmupRestSecondsFor,
} from "@/features/program/restTime";
import {
  readExerciseRestOverrides,
  writeExerciseRestOverride,
  type ExerciseRestOverrides,
} from "@/lib/exerciseRestOverrides";
import { useStreaks } from "@/features/streaks/useStreaks";
import { toast } from "@/lib/toast";
import { track as trackLifecycleEvent } from "@/lib/lifecycleAnalytics";
import {
  beginCompletionWindow,
  flushCompletionSurfaces,
} from "@/lib/completionSurfaceCounter";
import {
  checkSetPR,
  exerciseBest,
  liveSetPRPreview,
  type SetPR,
  recordSetBest,
  checkVolumePR,
  exerciseSessionVolume,
  type PRMap,
  type RepBucket,
  type VolumeBestMap,
  getRepBucket,
} from "@/lib/prTracking";
import {
  commitLiftRecords,
  loadLiftRecords,
  markLiftRecordsStale,
  type LiftRecords,
} from "@/lib/liftRecordsStore";
import {
  effortCueFor,
  RPE_OPTIONS,
  rpeReserveWords,
} from "@/features/program/effortCue";
import {
  needsLoad,
  validateSet,
  type SetValidationWarn,
} from "@/lib/setValidation";
import Tooltip from "@/components/ui/Tooltip";
import { getExerciseById, isBodyweightExerciseId } from "@/lib/exercises";
import {
  clampExerciseIndex,
  isExerciseDone,
  isSetOutstanding,
  nextIncompleteSet,
} from "@/features/program/sessionCursor";
import {
  SET_TYPE_COPY,
  SET_TYPE_ORDER,
  asSetType,
  countedSets,
  restsBefore,
  setBadge,
  setCounts,
  setName,
  setOrdinal,
  type SetType,
} from "@/features/program/setLabels";
import { platesInKit, type PlateBreakdown } from "@/lib/plateMath";
import { joinFacts } from "@/utils/formatters";
import {
  useWorkoutDraft,
  computeDraftIdentity,
  createWorkoutCompletionId,
  draftLayout,
  removeWorkoutDraft,
} from "@/hooks/useWorkoutDraft";
import { logger } from "@/lib/logger";
import { useLatestCallback } from "@/hooks/useLatestCallback";
import { useScrollEdges } from "@/hooks/useScrollEdges";
import WorkoutHeaderPhoto from "@/components/workout/WorkoutHeaderPhoto";
import WorkoutProgress from "@/components/workout/WorkoutProgress";
import { restEnd, type LiftRest } from "@/lib/liftRest";
import {
  adjustRest,
  restartRestClock,
  toggleRest,
} from "@/features/program/liftRestActions";
import SupersetRounds from "@/components/workout/SupersetRounds";
import WorkoutRestTimer from "@/components/workout/WorkoutRestTimer";
import WorkoutCoachOffer from "@/components/workout/WorkoutCoachOffer";
import { useWorkoutCoach } from "@/hooks/useWorkoutCoach";
import { cuedSetAt, liftSampleCue } from "@/features/program/liftCues";
import { unlockRestAudio } from "@/lib/restAudio";
import SetCheck from "@/components/workout/SetCheck";
import SetWeightInput from "@/components/workout/SetWeightInput";
import { sessionLeadArt } from "@/lib/formArtCutouts";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useScreenOverApp } from "@/hooks/useScreenOverApp";
import NewBestMoment, {
  type NewBest,
} from "@/components/workout/NewBestMoment";
import LivePRPreviewPill from "@/components/workout/LivePRPreviewPill";
import { elapsedSecondsSince } from "@/hooks/useElapsedSeconds";
import { BottomSheet } from "@/components/ui/BottomSheet";
import ExerciseFormSheet from "@/components/program/ExerciseFormSheet";
import { IconButton } from "@/components/ui/IconButton";
import InlineNumerals from "@/components/ui/InlineNumerals";
import type { SessionShareAction } from "@/lib/sessionPost";
import {
  liftSessionDay,
  liftWorkoutId,
  type LiftCompletionReceipt,
} from "@/lib/liftCompletion";
import {
  earlierSessions,
  isFirstOfSport,
  isFirstSession,
  type EarlierSessions,
} from "@/lib/firstSession";
import type { LiftMomentFacts, PostMoment } from "@/lib/postMoments";
import { keepReward, rewardIn, type LastReward } from "@/lib/lastReward";
import { sessionLeadIndex } from "@/lib/formArtCutouts";
import GuideHint from "@/components/guide/GuideHint";
import { firstSetBody } from "@/lib/firstGuide";
import { nothingToLoad } from "@/lib/homeHero";
import { liftUnitLabel, loadIn, loadToKg, type LiftUnit } from "@/lib/liftLoad";
import { sessionWork, workFigure } from "@/lib/liftFigures";
import {
  formatTargetLoad,
  kitLoadIn,
  loadGridFor,
  targetLoadKg,
} from "@/features/program/loadSteps";
import { nextSetLoad } from "@/features/program/setLoad";
import ResumeWorkoutSheet, {
  OtherWorkoutSheet,
} from "@/components/workout/ResumeWorkoutSheet";
import { otherUnfinished, unfinishedWorkout } from "@/lib/unfinishedWorkout";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { returningToLift } from "@/lib/liftActivityLink";
import { useLiftLiveActivity } from "@/hooks/useLiftLiveActivity";
import { useWatchLiftCompanion } from "@/hooks/useWatchLiftCompanion";
import { liftArtFor } from "@/lib/liveActivityArt";
import RevealBoundary from "@/components/RevealBoundary";
const NO_RELOAD = { reloadOnChunkError: false } as const;

/** The one "Workout kept" toast, which opening a workout clears. */
const WORKOUT_KEPT_TOAST = "workout-kept";
// What a tap in a workout opens, each in its own chunk: the workout
// screen's has no room to spare. They were fetched on the first tap, so the
// first menu, plate sheet and exercise list each opened a beat late, and in
// a gym with no signal not at all. `openingChunks` are fetched once the
// workout is on screen.
const loadExerciseMenu = () => import("@/components/workout/ExerciseMenuSheet");
const loadPlateCalculator = () =>
  import("@/components/workout/PlateCalculatorSheet");
const loadExercisePicker = () => import("@/components/program/ExercisePicker");
const loadHoldTimer = () => import("@/components/workout/IsometricHoldTimer");
const loadRestSheet = () => import("@/components/workout/ExerciseRestSheet");
const openingChunks = [
  loadExerciseMenu,
  loadPlateCalculator,
  loadExercisePicker,
  loadHoldTimer,
  loadRestSheet,
];
const ExerciseMenuSheet = lazyRetry(loadExerciseMenu, NO_RELOAD);
const PlateCalculatorSheet = lazyRetry(loadPlateCalculator, NO_RELOAD);
const ExercisePicker = lazyRetry(loadExercisePicker, NO_RELOAD);
const IsometricHoldTimer = lazyRetry(loadHoldTimer, NO_RELOAD);
const ExerciseRestSheet = lazyRetry(loadRestSheet, NO_RELOAD);
// The screen of a session with no exercises yet, which most never show.
const EmptySessionScreen = lazyRetry(
  () => import("@/components/workout/EmptySessionScreen"),
  NO_RELOAD
);
// The finish screen, and Finish's question about today's swaps, load
// beside the workout screen rather than in it. Both are fetched as soon as
// this module is, before any session opens, so they are here at Finish,
// offline too.
const loadCompleteScreen = () =>
  import("@/components/workout/SessionCompleteScreen");
const loadKeepSwapSheet = () => import("@/components/workout/KeepSwapSheet");
void loadCompleteScreen().catch(() => {});
void loadKeepSwapSheet().catch(() => {});
const SessionCompleteScreen = lazyRetry(loadCompleteScreen, NO_RELOAD);
const KeepSwapSheet = lazyRetry(loadKeepSwapSheet, NO_RELOAD);

/** The set logged last, which Undo takes back. */
interface LastCompleted {
  exIdx: number;
  setIdx: number;
  pr?: {
    exName: string;
    bucket: RepBucket;
    // Previous PR value for this exercise+bucket, captured at
    // completeSet time. `null` means there was no prior PR.
    previousPR: { weight: number; reps: number; date: string } | null;
    previousResult: SetPR | undefined;
    previousFired: RepBucket[];
  };
  /** When it was logged: Undo's time runs from it. */
  at: number;
}

const loggedNow = (set: Omit<LastCompleted, "at">): LastCompleted => ({
  ...set,
  at: Date.now(),
});

interface WorkoutDay {
  dayName: string;
  dayType: string;
  exercises: ProgramExercise[];
  completed: boolean;
}

/** An exercise's rows, by its slot, or its place when it has none. */
const rowKey = (ex: { instanceId?: string }, index: number) =>
  ex.instanceId ?? `#${index}`;

/** "Set 2" → "set 2", for the middle of a sentence. */

const lowerFirst = (text: string) =>
  text.charAt(0).toLowerCase() + text.slice(1);

/** Last session's set as the Previous column shows it, in the lifter's
 *  unit: "60 × 8", and on a bodyweight lift "+10 × 8" for load added
 *  (Pgm8 L6, as Train's "+10 kg") or "BW × 12" for none. */
function previousLabel(
  prev: { weight: number; reps: number } | undefined,
  timed: boolean,
  bodyweight: boolean,
  unit: LiftUnit,
  exerciseId: string | undefined
): string | null {
  if (!prev) return null;
  if (timed) return `${prev.reps} s`;
  if (prev.weight > 0)
    return `${bodyweight ? "+" : ""}${kitLoadIn(prev.weight, unit, exerciseId)} × ${prev.reps}`;
  return bodyweight ? `BW × ${prev.reps}` : null;
}

/** How much of an exercise's sets are done, 0 to 1, warm-ups included: the
 *  bar answers every set logged, from the first one (owner's layout, 25
 *  December 2026, DESIGN_DECISIONS §14au). The "0/14 sets" above it counts
 *  the working sets. */
function setsShare(sets: { completed: boolean }[]): number {
  return sets.length > 0
    ? sets.filter((set) => set.completed).length / sets.length
    : 0;
}

/** A set without its effort, so a correction that clears it leaves no
 *  `rpe: undefined` for the saved workout to carry. */
function withoutEffort<T extends { rpe?: number }>(set: T): Omit<T, "rpe"> {
  const { rpe: _cleared, ...rest } = set;
  return rest;
}

/** "5 + 1.25 kg a side", "Just the bar", and what the plates cannot make. */
function platesLine(load: PlateBreakdown, unit: LiftUnit): string {
  const label = liftUnitLabel(unit);
  const side = load.perSide
    .flatMap(({ plate, count }) => Array<number>(count).fill(plate))
    .join(" + ");
  return joinFacts([
    side ? `${side} ${label} a side` : "Just the bar",
    load.remainder > 0 ? `${load.remainder} ${label} short` : null,
  ]);
}

/** The load on the target line: " · 60 kg", " · Bodyweight", or a
 *  bodyweight lift's load added, which the plan follows, as
 *  " · Bodyweight + 10 kg" (Pgm8 L6). */
function targetLoad(
  exercise: Pick<ProgramExercise, "exerciseId" | "weight">,
  unit: LiftUnit,
  smallPlates = false
): string {
  const bodyweight =
    getExerciseById(exercise.exerciseId)?.equipment === "Bodyweight";
  if (exercise.weight > 0)
    return ` · ${bodyweight ? "Bodyweight + " : ""}${formatTargetLoad(exercise.weight, unit, exercise.exerciseId, smallPlates)}`;
  return bodyweight ? " · Bodyweight" : "";
}

/** What a set's weight is checked against before it logs (Lift16): today's
 *  plan, or a heavier weight already said yes to for this lift today, so
 *  the second set at a confirmed weight doesn't ask again. */
function weightToCheckAgainst(
  exercise: { exerciseId?: string; weight: number },
  sets: readonly { completed: boolean; confirmedWeight?: number }[],
  unit: LiftUnit = "kg",
  smallPlates = false
): number {
  return Math.max(
    targetLoadKg(exercise.weight, unit, exercise.exerciseId, smallPlates),
    ...sets.map((set) => (set.completed ? (set.confirmedWeight ?? 0) : 0))
  );
}

/** The newest saved workouts a session reads to start its rows from last
 *  time. A read short of it holds every session, and the best-lift map is
 *  built from it rather than read again (`loadLiftRecords`). */
const RECENT_WORKOUTS = 50;

/** How long the non-blocking top-bar PR notice stays before returning to
 *  the session progress figures. Full PR cards wait for the finish screen. */
const NEW_BEST_MOMENT_MS = 3500;

interface SetLog {
  reps: number;
  weight: number;
  completed: boolean;
  type: SetType;
  rpe?: number;
  /** A weight the person said yes to when it was far past today's plan
   *  or their best (Lift16): the set counts at it, and isn't asked about
   *  again. */
  confirmedWeight?: number;
  /** 0 was typed for the reps: a set tried and not done (H5), where an
   *  emptied field is a count still to enter. */
  noReps?: boolean;
  /** When it was ticked, in seconds on the session's clock, which leaves
   *  out the time a workout was closed (`minutesToLastSet`). */
  doneAtS?: number;
}

interface Props {
  day: WorkoutDay;
  dayIndex: number;
  /** The day as Train names it in its week ("Pull B", `liftDayNameIn`).
   *  `day.dayName` stays the stored name, which the draft and the save
   *  key on; without this the screen names the day without its week. */
  dayLabel?: string;
  planContext?: { next: string };
  /** LIFT-01 draft-identity scope: `"programme"` (default) for
   *  scheduled programme days, `"routine:<id>"` for saved-routine
   *  sessions so each routine gets its own draft isolation. */
  draftScope?: string;
  /** LIFT-01 draft-identity epoch: the programme `weekNumber` for
   *  programme days (invalidates a stale draft across week
   *  advancement). Defaults to 0 for scopes without an epoch. */
  draftEpoch?: string | number;
  /** PROGRAM-FLEX-01 / PROGRAM-ADAPT-01: present when the caller
   *  handed a reduced COPY of `day` (Express time budget, or Easier
   *  today). Threaded into the completion write and acknowledged on
   *  the complete screen. */
  sessionVariant?: "express45" | "express30" | "easier_today" | "time_budget";
  /** Backlog #4: true during a step-back (deload) week — the effort cue
   *  under the set counter switches to the step-back line. */
  deloadWeek?: boolean;
  /** The session length the plan is built for
   *  (`programState.sessionMinutes`): a 30-minute plan rests less. */
  sessionMinutes?: number;
  /** Whether the plan uses fractional small plates (1.25 kg / 2.5 lb barbell steps). */
  smallPlates?: boolean;
  /** How the plan steps a lift, for what a kept swap would start at. */
  plan?: Pick<ProgramState, "settings" | "currentPhase">;
  progressionBaseline?: ProgramExercise[];
  /** Every lift of the plan, each in its slot: a lift starts from the last
   *  session that ran its slot (`lastSetsBySlot`). Train passes it; a saved
   *  routine's lifts start from their exercise's last session. */
  planLifts?: readonly { exerciseId: string; instanceId?: string }[];
  programmeContext?: ProgrammeCompletionContext;
  /** Saves the session (`completeLift`) and hands back its receipt. */
  onCompleteDay: (
    dayIndex: number,
    sessionData: CompletedSessionData
  ) => Promise<LiftCompletionReceipt>;
  onClose: () => void;
  /** Open the exact saved record returned by the completion writer. */
  onViewWorkout?: (workoutId: string) => void;
  /** Open the food log for a recovery meal (`recoveryFoodPath`), offered
   *  once the session is saved, as after a run (App1 Q30). */
  onLogFood?: () => void;
  /** The account has never finished a workout: the guide's first-set hint
   *  may point at the first row (FV1). Train knows this; a saved routine
   *  doesn't pass it. */
  firstWorkout?: boolean;
  /** Whether a long or hard run finished in the 24 hours before a start
   *  (`useHardRunBefore`); the finish records it. Train passes it. */
  hardRunBefore?: (startedAt: number) => boolean;
  /** The steps the plan's days offer this week (H5, `weekStepOffers`). */
  weekOffers?: readonly WeekStepOffer[];
  /** Opened from a Resume tap (the In progress strip): a draft found for
   *  this session carries on without asking "Resume workout?" again. */
  resumeDraft?: boolean;
  /** Opens another workout left unfinished, at its own address. Without it
   *  the session does not ask about one. */
  onResumeOther?: (target: string) => void;
  /** Optional prefilled exercises (e.g. Repeat workout from WorkoutDetail)
   *  used only when no draft exists yet, keeping the caller's draft identity
   *  stable so resuming from SessionsInFlight continues the session cleanly. */
  initialExercises?: ProgramExercise[];
  initialDayName?: string;
  /** Optional host-specific post-save slot (e.g. routine template sync). */
  completionExtras?: ReactNode;
  /** Active gym profile equipment override (when overriding profile?.equipment for this session). */
  equipmentOverride?: string;
}

export default function WorkoutSession({
  day: incomingDay,
  dayIndex,
  dayLabel,
  planContext,
  draftScope,
  draftEpoch,
  sessionVariant,
  deloadWeek = false,
  sessionMinutes,
  smallPlates = false,
  plan,
  progressionBaseline,
  planLifts,
  programmeContext,
  onCompleteDay,
  onClose,
  onViewWorkout,
  onLogFood,
  firstWorkout = false,
  hardRunBefore,
  weekOffers,
  resumeDraft = false,
  onResumeOther,
  initialExercises,
  initialDayName,
  completionExtras,
  equipmentOverride,
}: Props) {
  const { user, profile } = useAuth();
  useCustomExercises(user?.uid);
  // Loads are stored in kg; the lifter reads and types them in this unit.
  const liftUnit = useLiftUnit();
  // Which steps of a push-up or a pull-up this person can do (H5).
  const stepLimits: StepLimits = {
    equipment: equipmentOverride ?? profile?.equipment,
    pullUpBar: profile?.pullUpBar,
    injuries: profile?.injuries,
    experience: profile?.experience,
  };
  const [initialDay] = useState(incomingDay);
  const { streakWithDay } = useStreaks();
  // LIFT-01: bind the draft to this exact session — scope + epoch +
  // day metadata + executable exercise layout. setLogs/exerciseNotes
  // are positional over day.exercises, so a draft from a different
  // layout must never be offered for resume here.
  const draftIdentity = useMemo(
    () =>
      computeDraftIdentity({
        scope: draftScope ?? "programme",
        epoch: draftEpoch ?? 0,
        dayIndex,
        dayName: initialDay.dayName,
        layout: draftLayout(initialDay.exercises),
      }),
    [draftScope, draftEpoch, dayIndex, initialDay.dayName, initialDay.exercises]
  );
  const {
    load: loadDraft,
    save: saveDraft,
    clear: clearDraft,
  } = useWorkoutDraft(user?.uid, dayIndex, draftIdentity);
  // Captured once on mount — stable across renders via the stable hook callbacks.
  const initialDraft = useMemo(() => loadDraft(), [loadDraft]);
  const hasRecoveryDraft = useRef(initialDraft !== null);
  const hasEnteredValues = useRef(false);
  // One completion id per session (packet 15). Resumed from the draft when
  // present so a retry/resume targets the SAME workout doc; persisted into
  // every draft save below. Never regenerated per Finish click.
  const [initialCompletionId] = useState(
    () => initialDraft?.completionId ?? createWorkoutCompletionId()
  );
  const completionIdRef = useRef(initialCompletionId);
  // Packet 18 program-command receipt key — session-stable, never regenerated
  // per Finish. Defaults to the completion id for a fresh session.
  const completionCommandIdRef = useRef(
    initialDraft?.completionCommandId ?? initialCompletionId
  );
  /* A session kept on this phone whose week rolled on untrained since
     (audit H14) lands on the plan's week as it now is, each lift judged
     against the plan's copy of it now. A finish waiting on the server
     keeps the week it was finished in (C9). */
  const [rolledOnSinceKept] = useState(
    () =>
      initialDraft !== null &&
      !initialDraft.completionPending &&
      weekRolledOnSinceKept(initialDraft.programmeContext, programmeContext)
  );
  const [prescription, setPrescription] = useState<SessionPrescription>(() => {
    if (!initialDraft?.prescription) {
      const seedDay =
        initialExercises || initialDayName
          ? {
              ...initialDay,
              dayName: initialDayName ?? initialDay.dayName,
              exercises: initialExercises ?? initialDay.exercises,
            }
          : initialDay;
      const base = sessionPrescription(
        seedDay,
        initialCompletionId,
        progressionBaseline,
        equipmentOverride ?? profile?.equipment
      );
      return initialDayName ? { ...base, dayName: initialDayName } : base;
    }
    return rolledOnSinceKept
      ? rebasedPrescription(
          initialDraft.prescription,
          progressionBaseline,
          initialCompletionId
        )
      : initialDraft.prescription;
  });
  /* Where in the plan the session lands: the draft's place, or Train's
     when the week rolled on from under it. Start fresh takes Train's. */
  const [sessionProgrammeContext, setSessionProgrammeContext] = useState(
    rolledOnSinceKept
      ? programmeContext
      : (initialDraft?.programmeContext ?? programmeContext)
  );
  const day = useMemo(
    () => ({ ...initialDay, exercises: prescription.exercises }),
    [initialDay, prescription]
  );
  /* The session's name as it is shown: an empty workout's as the lifter
     named it on the finish screen (Mob2 call 11), else the day's. The
     draft and the save still key on the day's stored name. */
  const sessionName = prescription.dayName ?? day.dayName;
  const source = workoutSourceForScope(draftScope);
  const [originalStartedAt, setOriginalStartedAt] = useState(
    () => initialDraft?.startedAt ?? Date.now()
  );
  /** The day the workout is saved under (Lift3: the day it started), and
   *  so the day its records are dated: dated as each set was logged, a
   *  best set at 00:05 in a session begun at 23:40 sat on a day the
   *  workout is not. */
  const sessionDay = liftSessionDay(originalStartedAt);
  /* Whether the account had a session before this one, for the post's
     "First session on Tropos" (Soc15): read once as the session opens, two
     documents a kind, long before Finish. Null until known. */
  const earlierSessionRef = useRef<EarlierSessions | null>(null);
  const firstSessionUid = user?.uid;
  useEffect(() => {
    if (!firstSessionUid) return;
    let current = true;
    void earlierSessions(firstSessionUid, {
      workoutId: liftWorkoutId(source, completionIdRef.current),
    }).then((earlier) => {
      if (current) earlierSessionRef.current = earlier;
    });
    return () => {
      current = false;
    };
  }, [firstSessionUid, source]);
  const [showResumePrompt, setShowResumePrompt] = useState(
    initialDraft !== null && !initialDraft.completionPending && !resumeDraft
  );
  /* Another workout with sets done, asked about before this one starts. */
  const [other, setOther] = useState(() =>
    initialDraft || resumeDraft || !onResumeOther
      ? null
      : otherUnfinished(user?.uid, draftIdentity)
  );
  const resumeCursor = initialDraft
    ? nextIncompleteSet(initialDraft.setLogs, initialDraft.currentExIndex)
    : null;
  const [currentExIndex, setCurrentExIndex] = useState(
    resumeCursor?.exerciseIndex ?? initialDraft?.currentExIndex ?? 0
  );
  const [currentSetIndex, setCurrentSetIndex] = useState(
    resumeCursor?.setIndex ?? 0
  );
  /* The rows still to start from what they did last time
     (`startingSetRows`), by their exercise's slot: the session's own at
     first (a resumed draft's rows already have theirs), and any exercise
     added, or set out again by Start fresh, before last time is read.
     Started when it is (`history`, below), from the session as it is
     then. */
  const rowsToStart = useRef(
    new Set<string>(
      initialDraft?.setLogs
        ? []
        : prescription.exercises.map((ex, i) => rowKey(ex, i))
    )
  );
  /* Exercises added before last time was read: their first weight was a
     first guess, and follows what they were last lifted at once it is. */
  const weightsToFollow = useRef(new Set<string>());
  const [setLogs, setSetLogs] = useState<SetLog[][]>(() => {
    if (initialDraft?.setLogs) return initialDraft.setLogs as SetLog[][];
    // Backlog #12: pre-fill a warm-up ramp on the first loaded exercise per
    // body part (N7's scoping rule). They're ordinary rows carrying the
    // existing `warmup` type (N11), so every volume/PR/calorie path that
    // already filters on that type excludes them for free.
    return buildInitialSetLogs(day.exercises, liftUnit, smallPlates);
  });
  /* The rows a skipped exercise set aside (Lift4 (11)), by its place in the
     session: out of the counts and the cursor's way until "Don't skip"
     brings them back. */
  const [skippedRows, setSkippedRows] = useState<Record<number, SetLog[]>>(
    () => initialDraft?.skippedRows ?? {}
  );
  /* The exercise whose menu is open, the one being swapped, and Finish's
     question about today's swaps. */
  const [setHelpRequest, setSetHelpRequest] = useState(0);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [swapFor, setSwapFor] = useState<number | null>(null);
  /* "Add exercise" (Mob1 call 1): the picker, open to add to today. */
  const [adding, setAdding] = useState(false);
  /* An added exercise with sets done, whose removal is being asked
     about (Mob2 call 11). Kept as the question closes, so its words hold
     while it animates out. */
  const [removing, setRemoving] = useState<{
    index: number;
    name: string;
    sets: number;
    open: boolean;
  } | null>(null);
  const closeRemoving = () =>
    setRemoving((asked) => asked && { ...asked, open: false });
  const [keepQuestion, setKeepQuestion] = useState<{
    open: boolean;
    /** The question on screen and the session it was asked of. */
    asked: {
      prescription: SessionPrescription;
      question: SwapQuestion;
    } | null;
    swaps: SwapToKeep[];
    /** Which question this is: the next one opens as the last closes. */
    id: number;
  }>({ open: false, asked: null, swaps: [], id: 0 });
  /** The saved sessions the swaps are counted over (`swapRuns.ts`), newest
   *  first; null until they are read. */
  const savedSessionsRef = useRef<Awaited<
    ReturnType<typeof fetchSavedWorkouts>
  > | null>(null);
  /** Last time's counted sets by exercise id, on any day, so a
   *  swapped-in exercise starts from its own. */
  const lastSetsById = useRef(new Map<string, StartFrom[]>());
  /** The same last sessions as `LastSet`s, for an added exercise's first
   *  weight (`addedLiftWeight`, as Train's Add reads them). */
  const lastSetsByExerciseRef = useRef<ReadonlyMap<string, readonly LastSet[]>>(
    new Map()
  );
  /** Last time, once it has been read: each lift's sets in its own slot
   *  (or its exercise's, `lastSetsBySlot`). Null until then. */
  const [history, setHistory] = useState<{
    lastOf: (ex: ProgramExercise) => StartFrom[] | undefined;
  } | null>(null);
  /** Bumped when rows are queued to start once `history` is in hand. */
  const [rowsQueued, setRowsQueued] = useState(0);
  // Earned complexity (experienceModel.ts): RPE is a genuinely useful tool
  // for someone who can calibrate it and noise-plus-jargon for someone who
  // cannot, so an advanced lifter opens the session with it on and everyone
  // else opts in. This was `useState(false)` with no gate at all, against a
  // presentation policy that lists RPE under "experience-gated".
  const [showRPE, setShowRPE] = useState(() =>
    showsRpeByDefault(toExperience(profile?.experience))
  );
  // D-LIFT-14: form guide reachable mid-workout (no more exit → History → Form).
  const [showFormGuide, setShowFormGuide] = useState(false);
  const [exerciseNotes, setExerciseNotes] = useState<Record<number, string>>(
    initialDraft?.exerciseNotes ?? {}
  );
  const [previousNotes, setPreviousNotes] = useState<
    Record<number, { text: string; date: string }>
  >({});
  /* Last session's sets per exercise, for the Previous column: the saved
     sets are the ones that counted (warm-ups are never saved), so the
     n-th of them is the n-th counted set today. */
  const [previousSets, setPreviousSets] = useState<
    Record<number, { weight: number; reps: number }[]>
  >({});
  const notesInputRef = useRef<HTMLInputElement>(null);
  /* Finishing and saving, as one state (`liftFinish.ts`, App1 Q20). The
     ref is the same value for the handlers that must see a change before
     the next render; `sendFinish` is the one place either is written, so
     they cannot disagree. */
  const [finish, setFinish] = useState<LiftFinish>(() =>
    liftFinishAtOpen(initialDraft?.completionPending ?? false)
  );
  const finishRef = useRef(finish);
  const sendFinish = useCallback((event: LiftFinishEvent): LiftFinish => {
    const next = liftFinishTransition(finishRef.current, event);
    if (next !== finishRef.current) {
      finishRef.current = next;
      setFinish(next);
    }
    return next;
  }, []);
  /* What the screen draws, read from that one state. */
  const {
    finishScreen: sessionComplete,
    completing,
    saved,
    saveStatus,
    locked: completionPending,
    workoutId: savedWorkoutId,
  } = liftFinishView(finish);
  /* The set whose type sheet is open: tapping a set's badge opens it, as
     tapping the set number does in Hevy and MacroFactor. */
  const [typeSheet, setTypeSheet] = useState<number | null>(null);
  // Exercise-rail scroller: `tabsRef` drives both the active-pill
  // scrollIntoView and the overflow-aware edge fades (atStart/atEnd) below.
  const {
    ref: tabsRef,
    atStart: railAtStart,
    atEnd: railAtEnd,
    measure: measureRail,
  } = useScrollEdges<HTMLDivElement>();
  // Resuming continues the saved training time; a closed-app gap is excluded.
  const [sessionStartedAt, setSessionStartedAt] = useState(() =>
    initialDraft
      ? initialDraft.completionPending && initialDraft.startedAt !== undefined
        ? initialDraft.startedAt
        : Date.now() - initialDraft.elapsedSeconds * 1000
      : Date.now()
  );

  // Auto-scroll exercise tabs when active exercise changes
  useEffect(() => {
    const container = tabsRef.current;
    const activeBtn = container?.children[currentExIndex] as
      HTMLElement | undefined;
    activeBtn?.scrollIntoView?.({
      block: "nearest",
      inline: "center",
    });
    const t = setTimeout(measureRail, 350);
    return () => clearTimeout(t);
  }, [currentExIndex, measureRail, tabsRef]);

  // Multi-rep-range PR tracking
  const [prMap, setPrMap] = useState<PRMap>({});
  const recordBaseline = useRef<PRMap>({});
  /** The map as loaded: what this session's records are committed over. */
  const loadedRecordsRef = useRef<LiftRecords | null>(null);
  const volumeBaseline = useRef<VolumeBestMap>({});
  const [correctedSet, setCorrectedSet] = useState<{
    exIdx: number;
    setIdx: number;
  } | null>(null);
  useEffect(() => {
    if (!correctedSet) return;
    const timeout = setTimeout(() => setCorrectedSet(null), 1400);
    return () => clearTimeout(timeout);
  }, [correctedSet]);
  const [editingSet, setEditingSet] = useState<{
    exerciseKey: string;
    exIdx: number;
    setIdx: number;
  } | null>(null);
  // Backlog #2 (three-axis PR): best single-session volume per exercise.
  // Loaded with the PR map; persisted undo-safe from final setLogs.
  const [volumeBest, setVolumeBest] = useState<VolumeBestMap>({});
  const firedVolumePRs = useRef<Set<string>>(new Set());
  const [showPlates, setShowPlates] = useState(false);
  /* The plates each lift was last loaded with, where the plate sheet did it:
     nothing else says which plates made a weight. By the lift, so a swap
     starts unknown, and only while the workout is open. */
  const [loadedBars, setLoadedBars] = useState<Record<string, LoadedBar>>({});
  const [sessionCounts, setSessionCounts] = useState<Record<string, number>>(
    {}
  );
  const [firedPRs, setFiredPRs] = useState<Map<string, RepBucket[]>>(new Map());
  const [prResults, setPrResults] = useState<Map<string, SetPR>>(new Map());
  // History may arrive after a resumed set, or after a new set was logged.
  // Rebuild from the session as it is then, never just the loaded baseline.
  const currentRecordInputs = useRef({
    exercises: day.exercises,
    logs: setLogs,
    date: sessionDay,
  });
  useEffect(() => {
    currentRecordInputs.current = {
      exercises: day.exercises,
      logs: setLogs,
      date: sessionDay,
    };
  }, [day.exercises, setLogs, sessionDay]);

  /* Last time's sessions, read once for this session. The effect below
     runs again whenever the exercise list changes (a swap, an added or
     removed exercise) and derives from the same read: reading again
     fetched the 50 newest workouts on every one of those. A read that
     failed is forgotten, so the next change tries again. */
  const recentWorkoutsRef = useRef<{
    uid: string;
    read: ReturnType<typeof fetchSavedWorkouts>;
  } | null>(null);

  // Pre-fill weights/reps from most recent previous session + build PR map
  useEffect(() => {
    // An empty workout reads last time too: what it adds starts from there.
    if (!user?.uid) return;
    const uid = user.uid;

    const fetchPreviousWeights = async () => {
      // The 50 newest workouts, including one finished on this phone that
      // has not synced yet: it is the last session even offline.
      if (recentWorkoutsRef.current?.uid !== uid) {
        const read = fetchSavedWorkouts(uid, { latest: RECENT_WORKOUTS });
        recentWorkoutsRef.current = { uid, read };
        read.catch(() => {
          if (recentWorkoutsRef.current?.read === read)
            recentWorkoutsRef.current = null;
        });
      }
      const recent = await recentWorkoutsRef.current.read;

      const notes: Record<number, { text: string; date: string }> = {};

      recent.forEach((data) => {
        if (data.completionId === completionIdRef.current) return;
        day.exercises.forEach((exercise, index) => {
          if (notes[index]) return;
          const text = data.exercises
            .find(
              (entry) =>
                (entry.exerciseId && exercise.exerciseId
                  ? entry.exerciseId === exercise.exerciseId
                  : entry.exerciseName === exercise.name) && entry.notes?.trim()
            )
            ?.notes?.trim();
          if (text) notes[index] = { text, date: data.date };
        });
      });
      setPreviousNotes(notes);
      const done = recent.filter(
        (data) => data.completionId !== completionIdRef.current
      );
      savedSessionsRef.current = done;
      const asRows = (sets: readonly LastSet[]) =>
        sets.map(({ weightKg, ...set }) => ({ ...set, weight: weightKg }));
      const byExercise = lastSetsByExercise(done);
      lastSetsByExerciseRef.current = byExercise;
      lastSetsById.current = new Map(
        [...byExercise].map(([id, sets]) => [id, asRows(sets)])
      );
      // Last time's counted sets, as Train's "Last:" line lists them: the
      // Previous column and where each row starts both read these.
      const lastOf = planLifts
        ? lastSetsBySlot(done, planLifts)
        : (ex: { exerciseId: string }) => byExercise.get(ex.exerciseId);
      const lastSets = day.exercises.map((ex) => {
        const sets = lastOf(ex);
        return sets && asRows(sets);
      });
      setPreviousSets(
        Object.fromEntries(
          lastSets.flatMap((sets, i) => (sets ? [[i, sets]] : []))
        )
      );

      // Each row starts from what that set did last time (Lift4,
      // `startingSetRows`), once: the effect below starts the rows still
      // waiting, from the session as it is by then.
      setHistory({
        lastOf: (ex) => {
          const sets = lastOf(ex);
          return sets && asRows(sets);
        },
      });

      // The best-lift map, as stored or rebuilt from history
      // (liftRecordsStore.ts). If it cannot be read, this session celebrates
      // no bests and marks the map stale on finish. Read once: the list
      // changing under the session (a swap, an added exercise) read it
      // again, and the bests already set this session went with it.
      if (loadedRecordsRef.current) return;
      try {
        const records = await loadLiftRecords(uid, {
          workouts: recent,
          latest: RECENT_WORKOUTS,
        });
        loadedRecordsRef.current = records;
        recordBaseline.current = records.map;
        setSessionCounts(records.sessionCounts);
        volumeBaseline.current = records.volumeBest;
        const current = currentRecordInputs.current;
        const rebuilt = sessionRecords(
          records.map,
          records.volumeBest,
          records.sessionCounts,
          current.exercises,
          current.logs,
          current.date
        );
        setPrMap(rebuilt.map);
        setPrResults(rebuilt.results);
        setFiredPRs(rebuilt.fired);
        setVolumeBest(rebuilt.volumeBest);
      } catch (error) {
        logger.warn("[WorkoutSession] best-lift map unavailable", error);
      }
    };

    fetchPreviousWeights();
  }, [user?.uid, day.exercises, planLifts]);

  /* The rows waiting to start, started once last time is read: from the
     session as it is now, so an exercise added while the read was out
     starts from its own last sets too, at the first weight an added
     exercise takes (`addedLiftWeightFromSets`). A row with a set done, or
     a resumed draft's, holds what is there. */
  useEffect(() => {
    if (!history || rowsToStart.current.size === 0) return;
    const waiting = new Set(rowsToStart.current);
    rowsToStart.current.clear();
    const exercises = prescription.exercises;
    const untouched = (i: number) =>
      !(setLogs[i] ?? []).some((set) => set.completed);
    const followed = exercises.map((ex, i) => {
      const key = rowKey(ex, i);
      if (!waiting.has(key) || !weightsToFollow.current.has(key)) return ex;
      weightsToFollow.current.delete(key);
      if (!untouched(i)) return ex;
      // As an exercise added once last time was read starts
      // (`addedLiftWeight`), so the two Adds give one weight.
      const weight = addedLiftWeightFromSets(
        ex,
        lastSetsByExerciseRef.current,
        liftUnit
      );
      return weight !== null ? { ...ex, weight } : ex;
    });
    const rebuilt = buildInitialSetLogs(followed, liftUnit, smallPlates);
    const byKey = new Map(followed.map((ex, i) => [rowKey(ex, i), ex]));
    if (followed.some((ex, i) => ex !== exercises[i]))
      setPrescription((current) => ({
        ...current,
        exercises: current.exercises.map(
          (ex, i) => byKey.get(rowKey(ex, i)) ?? ex
        ),
      }));
    setSetLogs((logs) =>
      logs.map((rows, i) => {
        const ex = followed[i];
        if (!ex || !waiting.has(rowKey(ex, i))) return rows;
        if (rows.some((set) => set.completed)) return rows;
        const base: SetLog[] = ex !== exercises[i] ? rebuilt[i] : rows;
        return startingSetRows(base, ex, history.lastOf(ex));
      })
    );
    // The session as it is when last time arrives is all this reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, rowsQueued]);

  // Save on meaningful edits. Read elapsed time at the save itself, so a
  // draft stays accurate even when the phone has suspended display ticks.
  const DRAFT_DEBOUNCE_MS = 350;
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDraftWriteRef = useRef<(() => void) | null>(null);
  const lastImmediateDraftSigRef = useRef<string | null>(null);

  const cancelPendingDraft = useCallback(() => {
    if (draftTimerRef.current !== null) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    pendingDraftWriteRef.current = null;
  }, []);

  const flushPendingDraft = useCallback(() => {
    if (draftTimerRef.current !== null) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    const pending = pendingDraftWriteRef.current;
    pendingDraftWriteRef.current = null;
    if (pending && !liftFinishView(finishRef.current).locked) {
      pending();
    }
  }, []);

  // Rest timer: the rest fixed in Settings → Lift plan, or the
  // plan's suggestion by role and reps, shorter in a plan built for 30
  // minutes (`restSecondsFor`, Lift4 (5)). Restored from the draft when
  // returning mid-rest so leaving a workout does not wipe the countdown.
  const fixedRest =
    typeof profile?.defaultRestSeconds === "number"
      ? profile.defaultRestSeconds
      : undefined;
  const [rest, setRest] = useState<
    | (LiftRest & {
        id: number;
        expandOnStart?: boolean;
      })
    | null
  >(() => {
    if (
      !initialDraft?.restTarget ||
      initialDraft.restTarget <= 0 ||
      typeof initialDraft.restStartedAt !== "number"
    )
      return null;
    const {
      restStartedAt: startedAt,
      restTarget: target,
      restPausedAt: pausedAt,
    } = initialDraft;
    const returning =
      resumeDraft && returningToLift(user?.uid, initialDraft.completionId);
    if (
      typeof pausedAt === "number" &&
      pausedAt >= startedAt &&
      pausedAt < startedAt + target * 1000
    ) {
      return { id: 1, startedAt, target, pausedAt, expandOnStart: returning };
    }
    if (Date.now() - startedAt < target * 1000 + 60_000)
      return {
        id: 1,
        startedAt,
        target,
        expandOnStart: returning && Date.now() < startedAt + target * 1000,
      };
    return null;
  });
  const isResting = rest !== null;
  const restSequence = useRef(rest ? 1 : 0);
  const [lastCompleted, setLastCompleted] = useState<LastCompleted | null>(
    () => {
      const saved = initialDraft?.restSavedSet;
      return rest && saved && setLogs[saved.exIdx]?.[saved.setIdx]?.completed
        ? saved
        : null;
    }
  );

  /** A saved correction and each superset turn must make it to the same
   * recovery record as an ordinary set before advancing the editor. */
  const persistLogs = useCallback(
    (logs: SetLog[][], clock = rest, cursor = currentExIndex) => {
      const stored = saveDraft({
        dayIndex,
        dayName: day.dayName,
        ...(dayLabel ? { dayLabel } : {}),
        setLogs: logs,
        exerciseNotes,
        elapsedSeconds: elapsedSecondsSince(sessionStartedAt),
        currentExIndex: cursor,
        completionId: completionIdRef.current,
        completionCommandId: completionCommandIdRef.current,
        startedAt: originalStartedAt,
        prescription,
        skippedRows,
        programmeContext: sessionProgrammeContext,
        ...(clock
          ? {
              restStartedAt: clock.startedAt,
              restTarget: clock.target,
              ...(clock.pausedAt === undefined
                ? {}
                : { restPausedAt: clock.pausedAt }),
              ...(lastCompleted
                ? {
                    restSavedSet: {
                      exIdx: lastCompleted.exIdx,
                      setIdx: lastCompleted.setIdx,
                      at: lastCompleted.at,
                    },
                  }
                : {}),
            }
          : {}),
      });
      if (stored) hasRecoveryDraft.current = true;
      return stored;
    },
    [
      rest,
      currentExIndex,
      saveDraft,
      dayIndex,
      day.dayName,
      dayLabel,
      exerciseNotes,
      sessionStartedAt,
      originalStartedAt,
      prescription,
      skippedRows,
      sessionProgrammeContext,
      lastCompleted,
    ]
  );

  useEffect(() => {
    const hasProgress = setLogs.some((exSets) =>
      exSets.some((s) => s.completed)
    );
    // Once a draft exists, Undo must also persist zero completed sets.
    // Keep the entered values, notes and session choices with that reversal.
    // Entered values and notes count before the first completed set too.
    // A session changed from how it was set out (an exercise added, a
    // superset, a swap) is kept before any set is done: an empty workout
    // with its exercises added is a workout to come back to.
    const reshaped =
      prescription.exercises.length !== initialDay.exercises.length ||
      (prescription.supersets?.length ?? 0) > 0 ||
      (prescription.swaps?.length ?? 0) > 0;
    const completedSig = setLogs
      .map(
        (exSets) =>
          `${exSets.length}:${exSets.map((s) => (s.completed ? "1" : "0")).join("")}`
      )
      .join("|");
    const immediateSig = `${completedSig}::${currentExIndex}::${Object.keys(skippedRows).join(",")}::${prescription.exercises.length}::${prescription.supersets?.length ?? 0}::${prescription.swaps?.length ?? 0}::${rest?.startedAt ?? ""}:${rest?.target ?? ""}:${rest?.pausedAt ?? ""}`;

    if (
      !hasProgress &&
      !reshaped &&
      !hasRecoveryDraft.current &&
      !hasEnteredValues.current
    ) {
      lastImmediateDraftSigRef.current = immediateSig;
      cancelPendingDraft();
      return;
    }
    if (liftFinishView(finishRef.current).locked) {
      cancelPendingDraft();
      return;
    }

    const persistNow = () => {
      persistLogs(setLogs);
    };

    if (lastImmediateDraftSigRef.current !== immediateSig) {
      lastImmediateDraftSigRef.current = immediateSig;
      cancelPendingDraft();
      persistNow();
      return;
    }

    // Typing weights, reps, or notes inside the current exercise debounces
    // localStorage writes while guaranteeing a synchronous flush on hide/unmount.
    pendingDraftWriteRef.current = persistNow;
    if (draftTimerRef.current !== null) clearTimeout(draftTimerRef.current);
    draftTimerRef.current = setTimeout(() => {
      draftTimerRef.current = null;
      pendingDraftWriteRef.current = null;
      if (!liftFinishView(finishRef.current).locked) persistNow();
    }, DRAFT_DEBOUNCE_MS);
  }, [
    setLogs,
    skippedRows,
    currentExIndex,
    prescription,
    initialDay.exercises.length,
    cancelPendingDraft,
    rest,
    persistLogs,
  ]);

  // One after another, and past the rise, whose frames they would share. A
  // plain wait, as iOS's WebKit has no requestIdleCallback. A chunk that
  // fails is fetched again by the tap.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      for (const load of openingChunks) {
        if (cancelled) return;
        await load().catch(() => {});
      }
    }, 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Flush any debounced keystroke draft before backgrounding or unmount (and
  // before the leave-toast effect below inspects hasRecoveryDraft).
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushPendingDraft();
    };
    const onPageHide = () => flushPendingDraft();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      flushPendingDraft();
    };
  }, [flushPendingDraft]);

  /* Leaving keeps a workout that has a draft, and Home and Train offer it
     back with Resume, so every way out says so, once, and a close does not
     read as a discard: Close, the device's Back (Train closes the session
     over it; a routine's page is left), and anything else that takes the
     screen away. The screen going is the one moment they all share, so it
     is said here and nowhere else. Nothing is said for a workout finished
     or waiting for the server, for one started afresh with nothing done
     since, or once its account has signed out. */
  const sessionUid = user?.uid;
  const onScreen = useRef(false);
  useEffect(() => {
    onScreen.current = true;
    // Resume opens the workout again within the toast's few seconds, and
    // the toast then sits over the Log button: the workout it spoke of is
    // back on screen, so it has said what it had to.
    toast.dismiss(WORKOUT_KEPT_TOAST);
    return () => {
      onScreen.current = false;
      // Development runs each cleanup once at mount and sets the effect up
      // again at once, so the screen has gone only if nothing set it up by
      // the time this runs.
      queueMicrotask(() => {
        if (onScreen.current) return;
        if (
          !hasRecoveryDraft.current ||
          liftFinishView(finishRef.current).locked
        )
          return;
        if (!sessionUid || auth.currentUser?.uid !== sessionUid) return;
        // A programme day's and a routine's alike: both are offered back.
        toast.message("Workout kept", {
          id: WORKOUT_KEPT_TOAST,
          description: "Resume it from Home or Train.",
        });
      });
    };
  }, [sessionUid]);

  // Home and Train, under this screen, read the draft again as it closes.
  useEffect(() => holdSessionsInFlight(), []);

  const reduceMotion = useReducedMotion();
  /* The session's own screen, once drawn: the app under it is out of
     reach (the tab bar, Train, the page's scroll) while it is up. The
     empty workout and the finish are drawn by screens of their own, so a
     box that takes no room holds each. */
  const [screenEl, setScreenEl] = useState<HTMLDivElement | null>(null);
  useScreenOverApp(screenEl);
  // D-LIFT-16: the Settings → "Auto-start rest timer" toggle existed but was
  // never read here — the same dead-setting class PR E fixed for
  // defaultRestSeconds. Default ON (unset/legacy profiles keep today's
  // behaviour); when OFF, completing a set doesn't lock the user into a rest
  // and the manual "Start rest" affordance below the grid takes over.
  const autoRest = profile?.autoRestTimer !== false;

  // B0: one `session_started` per opening of the session surface. No
  // `offPlan` here — a lift day has no planned date to be off (ADR-0002
  // pins lifts as split-ordered), so the field is absent rather than
  // guessed. A resumed draft still counts: the user opened a session.
  useEffect(() => {
    trackLifecycleEvent("session_started", { kind: "lift" });
    // Flush on unmount rather than on a Done handler: abandoning the
    // completion screen is a real exit, and a window left open would keep
    // counting unrelated toasts into the next session's total.
    return () => {
      const surfaces = flushCompletionSurfaces();
      if (surfaces !== null) {
        trackLifecycleEvent("completion_surfaces", { count: surfaces });
      }
    };
  }, []);

  /* Lift16: a set far past today's plan or the best for its reps waits
     for a yes. Kept after the question closes so the dialog's words
     hold while it animates out. */
  const [jumpQuestion, setJumpQuestion] = useState<{
    exIdx: number;
    setIdx: number;
    warn: SetValidationWarn;
  } | null>(null);
  const [askingJump, setAskingJump] = useState(false);
  /* What the saved session's post says happened: the finish screen's
     reward or summary is picked from it (DS4 call 3). */
  const [finishMoments, setFinishMoments] = useState<PostMoment[] | null>(null);
  /* The first workout on an account that has run before: a first on the
     finish screen, though its post claims none. */
  const [finishFirstOfSport, setFinishFirstOfSport] = useState(false);
  const [shareAction, setShareAction] = useState<
    SessionShareAction | undefined
  >();
  const [sessionDurationMinutes, setSessionDurationMinutes] = useState(
    initialDraft?.completionPending
      ? Math.max(1, initialDraft.elapsedSeconds) / 60
      : 0
  );
  /* A workout finished long after its last ticked set: its length as the
     clock has it, and to that set. The finish screen offers the second. */
  const [leftOpen, setLeftOpen] = useState<{
    minutes: number;
    toLastSet: number;
  } | null>(null);
  useEffect(() => {
    if (!initialDraft?.completionPending || !user?.uid || !navigator.onLine)
      return;
    let cancelled = false;
    const uid = user.uid;
    // A server acknowledgement may have arrived while this view was closed.
    // Only a server read can discharge the recovery record after a restart.
    void (async () => {
      try {
        const { doc, getDocFromServer } = await import("firebase/firestore");
        const source = workoutSourceForScope(draftScope);
        const snapshot = await getDocFromServer(
          doc(
            db,
            "users",
            uid,
            "workouts",
            `${source}-${initialDraft.completionId}`
          )
        );
        if (
          cancelled ||
          auth.currentUser?.uid !== uid ||
          !snapshot.exists() ||
          snapshot.data().completionId !== initialDraft.completionId
        )
          return;
        clearDraft(initialDraft.completionId);
        sendFinish({ type: "acknowledged", workoutId: snapshot.id });
      } catch {
        // A missing server acknowledgement never removes the recovery copy.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialDraft, user?.uid, draftScope, clearDraft, sendFinish]);

  /**
   * End the session — stamp its duration, THEN show the complete screen.
   *
   * These two were separate statements and only the auto-complete-on-last-set
   * path performed both; the green "Finish workout" button flipped
   * `sessionComplete` alone, so duration kept its `useState(0)` initial and
   * the completion screen read "0m". That 0 does not stay cosmetic: it is
   * sent in the save payload, where `useProgram` substitutes a fabricated
   * `completedSetCount * 3`, which then feeds the calorie estimate and every
   * figure read from the session's minutes. One entry point makes the pair
   * un-droppable.
   */
  const completeSession = useCallback(
    (logs: SetLog[][]) => {
      // Opened before the completion screen renders, so everything the finish
      // puts on screen from here on is inside the window.
      beginCompletionWindow();
      // A measured short session must stay positive: the writer reserves
      // zero for sessions without a clock and estimates their duration.
      const minutes = Math.max(1, (Date.now() - sessionStartedAt) / 1000) / 60;
      setSessionDurationMinutes(minutes);
      const toLastSet = minutesToLastSet(logs, minutes);
      setLeftOpen(toLastSet === null ? null : { minutes, toLastSet });
      sendFinish({ type: "finish" });
    },
    [sessionStartedAt, sendFinish]
  );

  /* DS3's new-best moment: a set that beat the lifter's best is said on
     the spot, in gold, above the bottom bar, for a few seconds. Undoing
     or correcting that set takes it away with the record it announced;
     the finish screen still lists every best the session kept. */
  const [newBest, setNewBest] = useState<NewBest | null>(null);
  const newBestTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearNewBest = useCallback(() => {
    if (newBestTimeoutRef.current) clearTimeout(newBestTimeoutRef.current);
    setNewBest(null);
  }, []);
  const showNewBest = (moment: NewBest) => {
    if (newBestTimeoutRef.current) clearTimeout(newBestTimeoutRef.current);
    setNewBest(moment);
    newBestTimeoutRef.current = setTimeout(
      () => setNewBest(null),
      NEW_BEST_MOMENT_MS
    );
  };
  const dismissNewBest = (setKey: string) => {
    if (newBest?.setKey !== setKey) return;
    clearNewBest();
  };

  // The cursor can outrun the list: `currentExIndex` is component state while
  // `day.exercises` is a prop that can shrink under an open session (a
  // re-trimmed express/easier plan, a removed slot, a snapshot from another
  // device). Reading past the end yields an undefined exercise, which renders
  // as a nameless "Set 1 of 0" and then throws on the first
  // `currentExercise.name` — the 09:16 pair of screenshots on 2026-08-04.
  const safeExIndex = clampExerciseIndex(currentExIndex, day.exercises.length);
  // Pull the cursor back while rendering (React's adjust-state-in-render
  // pattern), so no committed frame holds an index past the end.
  if (safeExIndex !== currentExIndex) setCurrentExIndex(safeExIndex);

  // Track forward vs backward exercise stepping for a subtle directional
  // @starting-style slide (matches Onboarding's 16 px horizontal step).
  const [exSlide, setExSlide] = useState<{
    index: number;
    dir: -1 | 0 | 1;
  }>({ index: safeExIndex, dir: 0 });
  if (exSlide.index !== safeExIndex) {
    setExSlide({
      index: safeExIndex,
      dir: safeExIndex > exSlide.index ? 1 : -1,
    });
  }
  const exEnters = cn(
    exSlide.dir !== 0 &&
      "motion-safe:transition-[opacity,transform] motion-safe:duration-200 motion-safe:ease-out motion-safe:starting:opacity-0",
    exSlide.dir > 0 && "motion-safe:starting:[transform:translateX(16px)]",
    exSlide.dir < 0 && "motion-safe:starting:[transform:translateX(-16px)]"
  );

  const currentExercise = day.exercises[safeExIndex];
  /* "Superset with Push-Ups" under the exercise's name, in one. */
  const supersetLine = supersetWith(
    day.exercises,
    prescription.supersets,
    safeExIndex
  );

  // Plates belong to a barbell only: the per-side hint and the plate
  // calculator both read this, so a cable or dumbbell lift offers neither.
  const isBarbell = currentExercise
    ? getExerciseById(currentExercise.exerciseId)?.equipment === "Barbell"
    : false;
  // The plates for the set in hand, whatever kind it is. During warm-ups
  // this used to show the working weight's plates, so a bare bar said
  // "25 + 10 + 2.5 + 1.25 kg a side".
  const plateWeightKg = setLogs[safeExIndex]?.[currentSetIndex]?.weight ?? 0;
  const plateLoad = useMemo(() => {
    if (!currentExercise || plateWeightKg <= 0 || !isBarbell) return null;
    return platesInKit(plateWeightKg, liftUnit, { smallPlates });
  }, [currentExercise, plateWeightKg, isBarbell, liftUnit, smallPlates]);

  const currentSets = setLogs[currentExIndex] ?? [];
  const barKey = currentExercise?.exerciseId || currentExercise?.name || "";
  /* Known only if the set just done was done at that load: a weight changed
     by hand since is other plates. */
  const lastDone = currentSets
    .slice(0, currentSetIndex)
    .filter((set) => set.completed)
    .at(-1);
  const lastBar =
    lastDone &&
    Math.abs((loadedBars[barKey]?.weightKg ?? -1) - lastDone.weight) < 0.01
      ? loadedBars[barKey]
      : undefined;
  // Warm-ups are optional, so the session's progress counts the sets that
  // count, as the saved workout does.
  const countedInSession = countedSets(setLogs.flat());
  const totalSetsCompleted = countedInSession.filter((s) => s.completed).length;
  const totalSetsTotal = countedInSession.length;
  // The header's kg lifted: the finish screen's sum of the same sets.
  const { volumeKg: workKg, reps: workReps } = sessionWork(
    setLogs,
    day.exercises
  );
  const sessionWorkFigure = workFigure(workKg, workReps, liftUnit);
  // Finishing early: once a working set is done, while sets remain.
  const finishEarlyOffered =
    nextIncompleteSet(setLogs) !== null &&
    setLogs.some((sets) =>
      sets.some((set) => set.completed && set.type !== "warmup")
    );

  /* The set a rest leads to, named in the rest band (DS4): the cursor's
     set, which ticking a set has already moved on, to the next exercise
     once this one is done or round a superset. A warm-up passed over is
     not it. */
  const cursorSet = (() => {
    const at = isSetOutstanding(currentSets, currentSetIndex)
      ? { exerciseIndex: safeExIndex, setIndex: currentSetIndex }
      : nextIncompleteSet(setLogs, safeExIndex);
    const exercise = at ? day.exercises[at.exerciseIndex] : undefined;
    const sets = at ? setLogs[at.exerciseIndex] : undefined;
    const set = at && sets ? sets[at.setIndex] : undefined;
    if (!at || !exercise || !sets || !set) return undefined;
    return {
      exercise,
      exerciseIndex: at.exerciseIndex,
      sets,
      set,
      setIndex: at.setIndex,
    };
  })();
  const [listScrolled, setListScrolled] = useState(false);
  const [expandedWarmups, setExpandedWarmups] = useState<
    Record<number, boolean>
  >({});

  const group = supersetAt(day.exercises, prescription.supersets, safeExIndex);
  const groupNumber = group
    ? supersetNumbers(day.exercises, prescription.supersets)[safeExIndex]
    : undefined;
  const round =
    group &&
    cursorSet &&
    cursorSet.exerciseIndex === safeExIndex &&
    cursorSet.set.type !== "warmup"
      ? setOrdinal(cursorSet.sets, cursorSet.setIndex)
      : 0;
  const groupRounds = group
    ? Math.max(...group.map((i) => countedSets(setLogs[i] ?? []).length))
    : 0;
  const roundLabel = round ? `Round ${round} of ${groupRounds}` : undefined;
  const savedRow =
    lastCompleted && setLogs[lastCompleted.exIdx]?.[lastCompleted.setIdx];
  const savedExercise = lastCompleted && day.exercises[lastCompleted.exIdx];
  const savedSet =
    savedRow?.completed && savedExercise && lastCompleted
      ? {
          name: setName(setLogs[lastCompleted.exIdx], lastCompleted.setIdx),
          load: nextSetLoad(savedRow, savedExercise, liftUnit),
          exercise: savedExercise.name,
        }
      : undefined;
  const restNext = cursorSet
    ? {
        exerciseId: cursorSet.exercise.exerciseId,
        name: setName(cursorSet.sets, cursorSet.setIndex),
        round:
          roundLabel ??
          `${setName(cursorSet.sets, cursorSet.setIndex)} of ${setCounts(cursorSet.sets, cursorSet.setIndex).total}`,
        load: nextSetLoad(cursorSet.set, cursorSet.exercise, liftUnit),
        exerciseName: cursorSet.exercise.name,
        sameExercise:
          cursorSet.exercise.exerciseId === currentExercise?.exerciseId,
      }
    : undefined;

  /* The coach says the same set, once they are switched on. */
  const coach = useWorkoutCoach({
    next: sessionComplete
      ? null
      : cuedSetAt(day.exercises, setLogs, cursorSet, liftUnit),
    resting: isResting && !sessionComplete,
    finished: sessionComplete,
  });

  /* The lift's Live Activity (Wid2 call 2): the session's drawing and the
     set the cursor is on, from the first set to the finish, which takes
     it away at once. A rest reaches it from the rest band. */
  const leadArt = useMemo(
    () => liftArtFor(sessionLeadArt(day.exercises)?.cutout.src),
    [day.exercises]
  );
  const cursorTotal = cursorSet
    ? setCounts(cursorSet.sets, cursorSet.setIndex).total
    : 0;
  const cursorOrdinal = cursorSet
    ? setOrdinal(cursorSet.sets, cursorSet.setIndex)
    : 0;
  useLiftLiveActivity(
    sessionComplete || day.exercises.length === 0
      ? null
      : {
          name: dayLabel ?? liftDayLine(sessionName),
          art: leadArt,
          nextArt: cursorSet
            ? liftArtFor(sessionLeadArt([cursorSet.exercise])?.cutout.src)
            : null,
          set:
            cursorSet && restNext
              ? {
                  exerciseName: cursorSet.exercise.name,
                  setLabel: roundLabel ?? `${restNext.name} of ${cursorTotal}`,
                  load: restNext.load,
                  fact: round
                    ? `${round}/${groupRounds}`
                    : `${cursorOrdinal}/${cursorTotal}`,
                }
              : null,
          setsDone: totalSetsCompleted,
        },
    user?.uid,
    initialCompletionId
  );

  /* The exercise after this one that still has sets left (DS3 "Up next"):
     session order from the next exercise, wrapping, so one skipped earlier
     still comes round. Undefined once only this exercise has sets left. */
  const upNext = (() => {
    if (setLogs.length === 0) return undefined;
    const next = nextIncompleteSet(setLogs, (safeExIndex + 1) % setLogs.length);
    return next && next.exerciseIndex !== safeExIndex
      ? day.exercises[next.exerciseIndex]
      : undefined;
  })();

  /* haptic comes from `@/lib/haptic` which routes through
     Capacitor's Haptics plugin in the iOS/Android shell. The
     prior inline `navigator.vibrate(pattern)` was a no-op on iOS
     Safari — the Vibrate API has never shipped there. */

  const [restOverridesByUid, setRestOverridesByUid] = useState<
    Record<string, ExerciseRestOverrides>
  >({});
  const [restSheetOpen, setRestSheetOpen] = useState(false);
  const restOverrideUid = user?.uid ?? "__anon__";
  const restOverrides = useMemo(
    () =>
      restOverridesByUid[restOverrideUid] ??
      readExerciseRestOverrides(user?.uid),
    [restOverridesByUid, restOverrideUid, user?.uid]
  );
  const updateExerciseRest = useCallback(
    (exerciseId: string, seconds: number | null) => {
      const next = writeExerciseRestOverride(user?.uid, exerciseId, seconds);
      setRestOverridesByUid((prev) => ({ ...prev, [restOverrideUid]: next }));
    },
    [user?.uid, restOverrideUid]
  );

  // Permanent per-exercise setup cues (seat height, pin number, grip width),
  // separated from one-off session notes so machine settings stay pinned.
  const [pinnedCuesByUid, setPinnedCuesByUid] = useState<
    Record<string, Record<string, string>>
  >({});
  const pinnedCues = useMemo(
    () => pinnedCuesByUid[restOverrideUid] ?? readAllPinnedCues(user?.uid),
    [pinnedCuesByUid, restOverrideUid, user?.uid]
  );
  const savePinnedCue = useCallback(
    (exerciseId: string, cue: string) => {
      const next = writePinnedCue(user?.uid, exerciseId, cue);
      setPinnedCuesByUid((prev) => ({ ...prev, [restOverrideUid]: next }));
    },
    [user?.uid, restOverrideUid]
  );

  /* A warm-up is briefly rested (`WARMUP_REST_SECONDS`), as the plan's
     session length counts it; a working set gets the per-exercise override
     when set, otherwise the lift's planned rest. */
  const coachOn = coach.on;
  const startRest = useCallback(
    (
      exercise: ProgramExercise | undefined,
      afterWarmup = false,
      startedAt = Date.now(),
      expandOnStart = false
    ) => {
      if (!coachOn) unlockRestAudio();
      const customSeconds = exercise
        ? restOverrides[exercise.exerciseId]
        : undefined;
      const workingTarget = exercise
        ? customSeconds && customSeconds > 0
          ? customSeconds
          : restSecondsFor(exercise, { fixedRest, sessionMinutes })
        : fixedRest && fixedRest > 0
          ? fixedRest
          : DEFAULT_REST_SECONDS;
      const target =
        exercise && afterWarmup
          ? customSeconds && customSeconds > 0
            ? Math.min(WARMUP_REST_SECONDS, customSeconds)
            : warmupRestSecondsFor(exercise, { fixedRest, sessionMinutes })
          : workingTarget;
      setRest({
        id: ++restSequence.current,
        startedAt,
        expandOnStart,
        target,
      });
    },
    [coachOn, fixedRest, sessionMinutes, restOverrides]
  );

  const stopRest = useCallback(() => setRest(null), []);
  const restartRest = useCallback((target: number) => {
    const startedAt = Date.now();
    // Keep the same saved set and the open dial, but reset the shared deadline.
    setRest((prev) => prev && restartRestClock(prev, target, startedAt));
  }, []);
  const toggleRestPause = useCallback(() => {
    const now = Date.now();
    setRest((prev) => prev && toggleRest(prev, now));
  }, []);
  const extendRest = useCallback((deltaSeconds: number) => {
    const now = Date.now();
    setRest((prev) => prev && adjustRest(prev, deltaSeconds, now));
  }, []);

  /* What the rest timer says to a screen reader (`RestAnnouncer`). */
  const announcer = useRef<RestAnnouncerHandle>(null);
  const announceRest = useCallback(
    (words: string) => announcer.current?.say(words),
    []
  );

  /* The set being logged stays on screen. Ticking a set moves the current
     one down the table while the compact rest timer docks over the list's
     foot, so the list keeps the dock's height as scroll padding and room
     for it at its end. The dock pulls itself up by its own height so
     nothing above it shifts when a rest arrives or leaves, and the list's
     height is its limit at large text sizes.

     Written as the properties themselves, not as variables: every set row
     inherits a variable, so writing one worked out the style of the whole
     table again, on opening and with each set logged. */
  const contentRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const placedOnce = useRef(false);
  const shownExercise = useRef(currentExIndex);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const dockObserver = useRef<ResizeObserver | null>(null);
  const observedListRef = useRef<HTMLElement | null>(null);
  const dockCacheRef = useRef({
    dockH: -1,
    listH: -1,
    scrollTop: -1,
    clientH: -1,
    scrollH: -1,
  });
  const writeDock = useCallback(() => {
    const list = contentRef.current;
    const dock = dockRef.current;
    if (!list || !dock) return;
    /* Nothing docked and nothing made room for: the classes are right as
       they are, and measuring would lay the workout out as it opens. */
    if (!dock.firstElementChild && !list.style.paddingBottom) return;
    const natural = dock.offsetHeight;
    const listH = list.offsetHeight;
    const scrollTop = list.scrollTop;
    const clientH = list.clientHeight;
    const scrollH = list.scrollHeight;
    const cached = dockCacheRef.current;
    if (
      cached.dockH === natural &&
      cached.listH === listH &&
      cached.scrollTop === scrollTop &&
      cached.clientH === clientH &&
      cached.scrollH === scrollH
    ) {
      return;
    }
    const set = (
      el: HTMLElement,
      name: "paddingBottom" | "scrollPaddingBottom" | "marginTop" | "maxHeight",
      px: number
    ): boolean => {
      const value = `${Math.round(px)}px`;
      if (el.style[name] === value) return false;
      el.style[name] = value;
      return true;
    };
    const lift = (px: number) => {
      const listChanged = set(list, "scrollPaddingBottom", px);
      return set(dock, "marginTop", -px) || listChanged;
    };
    const dockHChanged = lift(natural);
    const settledListH = dockHChanged ? list.offsetHeight : listH;
    const roomChanged = set(dock, "maxHeight", settledListH);
    const height = dockHChanged || roomChanged ? dock.offsetHeight : natural;
    if (height !== natural) lift(height);
    const finalScrollH =
      dockHChanged || height !== natural ? list.scrollHeight : scrollH;
    const room = parseFloat(list.style.paddingBottom) || 0;
    const roomInView = scrollTop + clientH - (finalScrollH - room);
    set(list, "paddingBottom", Math.max(height + 16, roomInView));
    cached.dockH = height;
    cached.listH = settledListH;
    cached.scrollTop = scrollTop;
    cached.clientH = clientH;
    cached.scrollH = finalScrollH;
  }, []);
  const releaseRoom = useCallback(() => {
    const list = contentRef.current;
    if (!list) return;
    const room = parseFloat(list.style.paddingBottom) || 0;
    const dockH = parseFloat(list.style.scrollPaddingBottom) || 0;
    if (room > dockH + 16) writeDock();
  }, [writeDock]);
  const setDock = useCallback(
    (node: HTMLDivElement | null) => {
      dockObserver.current?.disconnect();
      dockObserver.current = null;
      observedListRef.current = null;
      dockCacheRef.current = {
        dockH: -1,
        listH: -1,
        scrollTop: -1,
        clientH: -1,
        scrollH: -1,
      };
      dockRef.current = node;
      if (node && typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(() => {
          requestAnimationFrame(writeDock);
        });
        observer.observe(node);
        dockObserver.current = observer;
      }
    },
    [writeDock]
  );
  useLayoutEffect(() => {
    const list = contentRef.current;
    if (list && dockObserver.current && observedListRef.current !== list) {
      dockObserver.current.observe(list);
      observedListRef.current = list;
    }
    writeDock();
  });
  useLayoutEffect(() => {
    const row = contentRef.current?.querySelector<HTMLElement>(
      `[data-set-row="${currentSetIndex}"]`
    );
    if (!row) return;
    if (shownExercise.current !== currentExIndex) {
      shownExercise.current = currentExIndex;
      headerRef.current?.scrollIntoView?.({
        block: "start",
        behavior: "instant",
      });
    }
    row.scrollIntoView?.(
      placedOnce.current
        ? { block: "nearest" }
        : { block: "nearest", behavior: "instant" }
    );
    placedOnce.current = true;
  }, [currentExIndex, currentSetIndex, isResting]);

  /* A set's type can change after it is done, as in Hevy: a set logged as
     working and meant as a warm-up is corrected here rather than by undoing
     it. A done set has fed this session's bests, so they are worked out
     again from the corrected sets, as an edited set's are. */
  const changeSetType = (exIdx: number, setIdx: number, type: SetType) => {
    const set = setLogs[exIdx]?.[setIdx];
    if (!set || set.type === type) return;
    if (set.completed && liftFinishView(finishRef.current).locked) return;
    hasEnteredValues.current = true;
    const next = setLogs.map((sets, ei) =>
      sets.map((entry, si) =>
        ei === exIdx && si === setIdx ? { ...entry, type } : entry
      )
    );
    setSetLogs(next);
    if (set.completed) {
      refreshRecords(next);
      dismissNewBest(`${exIdx}:${setIdx}`);
      setLastCompleted(null);
    }
  };

  const updateSetRPE = (
    exIdx: number,
    setIdx: number,
    rpe: number | undefined
  ) => {
    hasEnteredValues.current = true;
    setSetLogs((prev) => {
      const updated = prev.map((sets) => sets.map((s) => ({ ...s })));
      if (rpe === undefined) delete updated[exIdx][setIdx].rpe;
      else updated[exIdx][setIdx].rpe = rpe;
      return updated;
    });
  };

  const addSet = (exIdx: number) => {
    hasEnteredValues.current = true;
    setSetLogs((prev) => {
      const updated = prev.map((sets) => sets.map((s) => ({ ...s })));
      const lastSet = updated[exIdx][updated[exIdx].length - 1];
      updated[exIdx].push({
        reps: lastSet?.reps ?? day.exercises[exIdx].reps,
        weight: lastSet?.weight ?? day.exercises[exIdx].weight,
        completed: false,
        type: "working",
      });
      return updated;
    });
    // On a set already done, as when the workout or the exercise is opened
    // again once finished, the cursor moves on to the one to do: Log is for
    // the cursor's set, so left there it stayed off.
    const sets = setLogs[exIdx] ?? [];
    if (!isSetOutstanding(sets, currentSetIndex)) {
      const open = sets.findIndex((_, i) => isSetOutstanding(sets, i));
      setCurrentSetIndex(open >= 0 ? open : sets.length);
    }
  };

  /* "Add set" had no inverse. A mis-tap left an uncompleted set that the
     session then counted as outstanding work, so finishing the sets the
     programme actually prescribed still routed the lifter through "Finish
     early" — a warning about their own accidental tap.

     Removal is deliberately narrow. Only the LAST set of an exercise
     qualifies: taking one from the middle renumbers every set after it and
     moves the completion cursor under the lifter. Only an EXTRA qualifies —
     a working set beyond the prescribed count — because removing a
     prescribed set is a change to the prescription, not a correction. And
     only an UNCOMPLETED one: a completed set has already fed PR tracking,
     progression and volume, and reversing those is the accumulator problem
     ADR-0012 handles for deletion, not something to fold in here. */
  const extraSetIndex = (exIdx: number): number | null => {
    const sets = setLogs[exIdx];
    if (!sets || sets.length === 0) return null;
    const planned = day.exercises[exIdx]?.sets ?? 0;
    const working = sets.filter((set) => set.type === "working").length;
    if (working <= planned) return null;
    const last = sets.length - 1;
    if (sets[last].completed || sets[last].type !== "working") return null;
    return last;
  };

  const removeSet = (exIdx: number, setIdx: number) => {
    hasEnteredValues.current = true;
    setSetLogs((prev) => {
      const updated = prev.map((sets) => sets.map((s) => ({ ...s })));
      updated[exIdx].splice(setIdx, 1);
      return updated;
    });
    setCurrentSetIndex((idx) => Math.min(idx, Math.max(0, setIdx - 1)));
  };

  /** The toast that said why a set wasn't logged, while it can be up. */
  const refusalToast = useRef<string | number | undefined>(undefined);
  const updateSetLog = (
    exIdx: number,
    setIdx: number,
    field: "reps" | "weight",
    value: number,
    /** The field's text, for a 0 typed rather than left empty. */
    typed?: string
  ) => {
    // History may still be loading when someone starts typing. From this
    // edit onward the exercise belongs to them, just as a completed set
    // does; a late history read must not replace the numbers they entered.
    hasEnteredValues.current = true;
    clearNewBest();
    // What it asked for is being typed.
    if (typed?.trim() && refusalToast.current !== undefined) {
      toast.dismiss(refusalToast.current);
      refusalToast.current = undefined;
    }
    const exercise = day.exercises[exIdx];
    if (exercise) {
      const key = rowKey(exercise, exIdx);
      rowsToStart.current.delete(key);
      weightsToFollow.current.delete(key);
    }
    setSetLogs((prev) => {
      const updated = prev.map((sets) => sets.map((s) => ({ ...s })));
      const set = updated[exIdx][setIdx];
      set[field] = value;
      if (field === "reps") {
        if (typed?.trim() && value === 0) set.noReps = true;
        else delete set.noReps;
      }
      return updated;
    });
  };

  // Row checkmarks, the primary CTA, and the Watch lifting companion share
  // validation, PRs, undo and progression, including out-of-order sets.
  const completeSet = async (
    setIdx = currentSetIndex,
    confirmed = false,
    override?: {
      exIdx?: number;
      weightKg?: number;
      reps?: number;
    }
  ): Promise<"logged" | "needs_confirm" | "rejected"> => {
    const targetExIdx = override?.exIdx ?? currentExIndex;
    const targetExercise = day.exercises[targetExIdx];
    const targetSets = setLogs[targetExIdx] ?? [];
    const rawSet = targetSets[setIdx];
    if (!targetExercise || !rawSet) return "rejected";
    /* A set already marked complete is done. Completing it again re-ran
       the last-set path below — the volume-PR check and `onLogExercise`,
       which mints a fresh commandId per call, so the server's receipt
       dedupe never saw it as a retry — and progressed the exercise twice.
       Reachable from the exercise pills: returning to a finished exercise
       lands the cursor on set 1. Undo (handleUndo) is how a set reopens. */
    if (rawSet.completed) return "rejected";

    const set = {
      ...rawSet,
      weight: override?.weightKg ?? rawSet.weight,
      reps: override?.reps ?? rawSet.reps,
    };

    // PR E (audit P0 #4): central validator gates PR detection and
    // confetti. Pre-PR-E `checkSetPR` ran directly on unvalidated
    // input — negative weight, decimal reps, or a fat-fingered
    // 200kg over a 100kg PR all became permanent state.
    //
    // The validator decides:
    //   - block  → toast the message and bail; the set stays
    //              incomplete so the user can fix the value.
    //   - warn   → ask first (Lift16): more than twice today's plan,
    //              or 25% past the best for these reps. A set it
    //              completes moves the plan, which follows the load
    //              lifted, so a typo can't just skip the PR. A yes
    //              completes it and it counts like any other set.
    //   - ok     → proceed.
    const exName = targetExercise.name;
    const repBucket = getRepBucket(set.reps || 0);
    const currentBucketPR = prMap[exName]?.[repBucket];
    const emptied =
      set.reps === 0 && override?.reps === undefined && !rawSet.noReps;
    const validation = validateSet({
      reps: emptied ? null : set.reps,
      weight: set.weight,
      // The catalog says what the lift is: a bodyweight lift completes
      // at 0 kg, and a barbell, dumbbell, machine, cable or kettlebell
      // lift asks for a weight first.
      isBodyweight: isBodyweightExerciseId(targetExercise.exerciseId),
      equipment: getExerciseById(targetExercise.exerciseId)?.equipment,
      timed: targetExercise.repUnit === "seconds",
      currentBestForBucket: currentBucketPR?.weight,
      plannedWeight: weightToCheckAgainst(
        targetExercise,
        targetSets,
        liftUnit,
        smallPlates
      ),
      unit: liftUnit,
    });

    if (!validation.ok) {
      haptic("error");
      refusalToast.current = toast.error(validation.message);
      return "rejected";
    }
    if (validation.warn && !confirmed && set.confirmedWeight !== set.weight) {
      if (override?.weightKg !== undefined || override?.reps !== undefined) {
        setSetLogs((prev) => {
          const updated = prev.map((sets) => sets.map((s) => ({ ...s })));
          if (updated[targetExIdx]?.[setIdx]) {
            updated[targetExIdx][setIdx].weight = set.weight;
            updated[targetExIdx][setIdx].reps = set.reps;
          }
          return updated;
        });
      }
      haptic("warning");
      setJumpQuestion({
        exIdx: targetExIdx,
        setIdx,
        warn: validation.warn,
      });
      setAskingJump(true);
      return "needs_confirm";
    }

    const logged = loggedNow({ exIdx: targetExIdx, setIdx });
    const updatedLogs = setLogs.map((sets, exIndex) =>
      sets.map((st, index) =>
        exIndex === targetExIdx && index === setIdx
          ? {
              ...st,
              weight: set.weight,
              reps: set.reps,
              completed: true,
              doneAtS: elapsedSecondsSince(sessionStartedAt),
              ...(validation.warn ? { confirmedWeight: set.weight } : {}),
            }
          : st
      )
    );
    const members = supersetAt(
      day.exercises,
      prescription.supersets,
      targetExIdx
    );
    const next = nextIncompleteSet(updatedLogs, targetExIdx);
    /* A drop set runs straight on from the set above it, with no rest
       between them. In a superset too: the turn stays on the exercise for
       it, as it does for a warm-up, and then passes on. */
    const dropFollows =
      next?.exerciseIndex === targetExIdx &&
      !restsBefore(updatedLogs[targetExIdx][next.setIndex]);
    const turn = !members
      ? null
      : dropFollows
        ? { ...next, rest: false }
        : nextInSuperset(
            updatedLogs,
            members,
            targetExIdx,
            set.type === "warmup"
          );
    if (members && user?.uid) {
      if (
        auth.currentUser?.uid !== user.uid ||
        !persistLogs(updatedLogs, null, turn?.exerciseIndex ?? targetExIdx)
      ) {
        haptic("error");
        toast.error(
          "Couldn’t save this set on your phone. Try logging it again."
        );
        return "rejected";
      }
      cancelPendingDraft();
    }
    setSetLogs(updatedLogs);
    haptic("setLogged");

    // A lift tried and not done has a step below it to know about (H5),
    // said once: the line covers the rest timer.
    if (
      set.reps === 0 &&
      set.type !== "warmup" &&
      !targetSets.some((other) => other.completed && other.reps === 0)
    ) {
      const easier = stepFor(
        targetExercise.exerciseId,
        "easier",
        stepLimits,
        day.exercises.map((ex) => ex.exerciseId)
      );
      const name = easier && getExerciseById(easier)?.name;
      if (name) toast.message(`Logged. ${name} is one step easier.`);
    }

    // PR detection: a set past the validator's warn reaches here only
    // once the person has said its weight is right.
    let prContext: NonNullable<typeof lastCompleted>["pr"] | undefined;
    let earnedNewBest = false;
    if (isSetEligibleForStrengthPr(set.type, targetExercise.repUnit)) {
      const prResult = checkSetPR(
        exName,
        set.weight,
        set.reps,
        prMap,
        sessionCounts,
        3
      );
      const prBucket = getRepBucket(set.reps);
      const nextMap = recordSetBest(prMap, exName, {
        weight: set.weight,
        reps: set.reps,
        date: sessionDay,
      });
      if (nextMap !== prMap || prResult) {
        prContext = {
          exName,
          bucket: prBucket,
          previousPR: prMap[exName]?.[prBucket] ?? null,
          previousResult: prResults.get(`${exName}:${prBucket}`),
          previousFired: firedPRs.get(exName) ?? [],
        };
        setPrMap(nextMap);
        if (prResult) {
          const bestBeforeSession = exerciseBest(
            recordBaseline.current,
            exName
          );
          setPrResults((previous) =>
            new Map(previous).set(`${exName}:${prBucket}`, {
              ...prResult,
              setKey: `${targetExIdx}:${setIdx}`,
              bestBeforeSession,
            })
          );
          if (prResult.kind === "best") {
            earnedNewBest = true;
            setFiredPRs((previous) =>
              new Map(previous).set(exName, [
                ...new Set([...(previous.get(exName) ?? []), prBucket]),
              ])
            );
            haptic("newBest");
            showNewBest({
              setKey: `${targetExIdx}:${setIdx}`,
              exerciseId: targetExercise.exerciseId,
              exerciseName: exName,
              result: prResult,
            });
          }
        }
      }
    }
    if (!earnedNewBest) {
      clearNewBest();
    }

    // Track for undo. PR E: includes the prContext when this set
    // produced a PR, so handleUndo can revert prMap + firedPRs in
    // addition to setLogs.
    setLastCompleted({ ...logged, pr: prContext });

    const isLastSet = isExerciseDone(updatedLogs[targetExIdx]);
    /* In a superset (Mob1 call 2) the next set is the next exercise's in
       the group, A1 → B1 → A2 → B2, and the rest waits for the end of the
       round: it runs after the group's last exercise, before its first
       comes round again. A warm-up keeps to its exercise until its ramp
       is done. Once the group has nothing left, the session moves on as
       it does from any exercise. */
    coach.logged({
      best: earnedNewBest,
      done: cuedSetAt(
        day.exercises,
        updatedLogs,
        { exerciseIndex: targetExIdx, setIndex: setIdx },
        liftUnit
      ),
      then: cuedSetAt(day.exercises, updatedLogs, turn ?? next, liftUnit),
    });
    const takeTurn = (to: NonNullable<typeof turn>) => {
      setCurrentExIndex(to.exerciseIndex);
      setCurrentSetIndex(to.setIndex);
      if (!to.rest) {
        stopRest();
      } else if (autoRest) {
        const afterWarmup = set.type === "warmup";
        let restExercise = day.exercises[targetExIdx];
        let longestSec = -1;
        for (const memberIdx of members ?? [targetExIdx]) {
          const candidate = day.exercises[memberIdx];
          if (!candidate) continue;
          const custom = restOverrides[candidate.exerciseId];
          const sec = afterWarmup
            ? custom && custom > 0
              ? Math.min(WARMUP_REST_SECONDS, custom)
              : warmupRestSecondsFor(candidate, { fixedRest, sessionMinutes })
            : custom && custom > 0
              ? custom
              : restSecondsFor(candidate, { fixedRest, sessionMinutes });
          if (sec > longestSec) {
            longestSec = sec;
            restExercise = candidate;
          }
        }
        startRest(restExercise, afterWarmup, logged.at, !afterWarmup);
      }
    };

    if (isLastSet) {
      // Backlog #2 — session-volume PR (three-axis PR, Green/B1): most
      // total work for this exercise in one session. Quietly visible per
      // the presentation policy: one toast, no mechanism talk.
      if (
        isSetEligibleForStrengthPr(set.type, targetExercise.repUnit) &&
        !firedVolumePRs.current.has(exName)
      ) {
        const sessionVolume = exerciseSessionVolume(
          targetSets
            .map((st, i) => (i === setIdx ? { ...set, completed: true } : st))
            .filter((st) => st.completed && st.type !== "warmup")
            .map((st) => ({ weightKg: st.weight, reps: st.reps }))
        );
        if (checkVolumePR(exName, sessionVolume, volumeBest, sessionCounts)) {
          firedVolumePRs.current.add(exName);
          setVolumeBest((prev) => ({
            ...prev,
            [exName]: {
              volume: sessionVolume,
              date: sessionDay,
            },
          }));
        }
      }

      // Log exercise performance from the last set that is ELIGIBLE to drive
      // progression — not simply the last set. (RPE drives autoregulation in
      // applyProgression, D-LIFT-6.)
      //
      // D3: this used to pass `set` unconditionally, so a lifter who finished
      // an exercise with a drop set or a back-off set logged
      // `actualWeight < exercise.weight`, which `applyProgression` then scored
      // as a failure — every single session. Three sessions of that and the
      // backoff cut the load 5%, indefinitely (now that the plan follows the
      // load lifted, it would drop to the drop set's load instead). The
      // volume-PR check twenty lines above was already type-aware; the
      // progression call was not.
      //
      // Falling back to the last eligible WORKING set is the right answer
      // rather than skipping: the drop set is bonus volume after the top-end
      // effort, and the top-end effort is exactly what progression should read.
      // If nothing is eligible (an exercise logged as warm-ups only, or a lone
      // drop set) we skip entirely — there is no working-set evidence, and
      // inventing some would be worse than waiting for the next session.
      if (turn) {
        takeTurn(turn);
      } else if (!next) {
        completeSession(updatedLogs);
      } else {
        setCurrentExIndex(next.exerciseIndex);
        setCurrentSetIndex(next.setIndex);
        if (autoRest)
          startRest(
            day.exercises[targetExIdx],
            set.type === "warmup",
            logged.at
          );
      }
    } else if (turn) {
      takeTurn(turn);
    } else {
      // Move to next set, start rest timer (unless auto-start is off)
      if (next && next.exerciseIndex !== currentExIndex) {
        setCurrentExIndex(next.exerciseIndex);
      }
      setCurrentSetIndex(next?.setIndex ?? 0);
      // Stopped, not only left unstarted: a set logged from the Watch can
      // land while the rest before it still runs.
      if (dropFollows) stopRest();
      else if (autoRest)
        startRest(day.exercises[targetExIdx], set.type === "warmup", logged.at);
    }
    return "logged";
  };

  /* Apple Watch lifting companion (pure WatchConnectivity, zero HealthKit):
     mirrors the live cursor set and rest countdown to the Watch and accepts
     validated log_set / skip_rest / extend_rest wrist commands. */
  const defaultWatchStep =
    liftUnit === "lbs" ? (smallPlates ? 2.5 : 5) : smallPlates ? 1.25 : 2.5;
  const watchWeightStep = (() => {
    if (!cursorSet) return defaultWatchStep;
    const grid = loadGridFor(
      cursorSet.exercise.exerciseId,
      smallPlates,
      liftUnit
    );
    const currentKg = Math.max(0, cursorSet.set.weight);
    const nextKg = grid.above(currentKg);
    const stepDisplay = loadIn(nextKg - currentKg, liftUnit);
    const maxStep = liftUnit === "lbs" ? 10 : 5;
    return stepDisplay > 0 && stepDisplay <= maxStep
      ? stepDisplay
      : defaultWatchStep;
  })();

  const { connected: watchConnected } = useWatchLiftCompanion({
    uid: user?.uid ?? null,
    state:
      sessionComplete || day.exercises.length === 0
        ? null
        : {
            workoutName: dayLabel ?? liftDayLine(sessionName),
            exerciseIndex: cursorSet?.exerciseIndex ?? safeExIndex,
            exerciseName: cursorSet?.exercise.name ?? "",
            setIndex: cursorSet?.setIndex ?? 0,
            setNumber: Math.max(1, cursorOrdinal),
            totalSets: Math.max(1, cursorTotal),
            weightDisplay: cursorSet
              ? loadIn(cursorSet.set.weight, liftUnit)
              : 0,
            weightUnit: liftUnitLabel(liftUnit),
            weightStep: watchWeightStep,
            reps: cursorSet?.set.reps ?? 0,
            isBodyweight: cursorSet
              ? isBodyweightExerciseId(cursorSet.exercise.exerciseId)
              : false,
            isTimed: cursorSet?.exercise.repUnit === "seconds",
            restEndsAtMs:
              rest && rest.pausedAt === undefined ? restEnd(rest) : null,
            allDone: !cursorSet,
            setsDone: totalSetsCompleted,
          },
    onLogSet: async ({ exerciseIndex, setIndex, weightDisplay, reps }) =>
      completeSet(setIndex, false, {
        exIdx: exerciseIndex,
        weightKg:
          weightDisplay !== undefined
            ? loadToKg(weightDisplay, liftUnit)
            : undefined,
        reps,
      }),
    onSkipRest: stopRest,
    onExtendRest: extendRest,
  });

  /* Supersets (Mob1 call 2), from an exercise's menu: with the exercise
     after it, or out of its group again. */
  const regroup = (index: number, withNext: boolean) =>
    setPrescription((current) => ({
      ...current,
      supersets: (withNext ? supersetWithNext : leaveSuperset)(
        current.exercises,
        current.supersets,
        index
      ),
    }));

  const refreshRecords = (
    logs: SetLog[][],
    exercises = day.exercises,
    date = sessionDay
  ) => {
    const next = sessionRecords(
      recordBaseline.current,
      volumeBaseline.current,
      sessionCounts,
      exercises,
      logs,
      date
    );
    setPrMap(next.map);
    setPrResults(next.results);
    setFiredPRs(next.fired);
    setVolumeBest(next.volumeBest);
    const rebuiltVolumeFired = new Set<string>();
    for (const [name, entry] of Object.entries(next.volumeBest)) {
      const baseVol = volumeBaseline.current[name]?.volume ?? 0;
      if (entry.volume > baseVol) rebuiltVolumeFired.add(name);
    }
    firedVolumePRs.current = rebuiltVolumeFired;
  };

  /** The finish screen's "Started" (Mob2 call 12): the session began
   *  earlier than it was opened, for a lift recorded late. It is dated by
   *  the stated start, as by any start (Lift3): the workout, the plan's
   *  records of it, the run before it and this session's bests. The clock
   *  stays the clock: the workout's length is still the time it ran. */
  const changeStart = (at: number) => {
    setOriginalStartedAt(at);
    refreshRecords(setLogs, day.exercises, liftSessionDay(at));
  };

  /** Saves an edited set, or hands back the question to ask first when
   *  the new weight is far past the plan or the best (Lift16). */
  const saveSetCorrection = async (
    values: { weight: number; reps: number; rpe?: number },
    confirmed: boolean
  ): Promise<SetValidationWarn | undefined> => {
    if (!editingSet || liftFinishView(finishRef.current).locked)
      throw new Error("This workout is already being saved.");
    const correctionUid = user?.uid;
    const { exIdx, setIdx } = editingSet;
    const exercise = day.exercises[exIdx];
    const set = setLogs[exIdx]?.[setIdx];
    if (
      !exercise ||
      !set?.completed ||
      editingSet.exerciseKey !== rowKey(exercise, exIdx)
    )
      throw new Error("This set is no longer available to edit.");
    const best =
      recordBaseline.current[exercise.name]?.[getRepBucket(values.reps)];
    const validation = validateSet({
      ...values,
      isBodyweight: isBodyweightExerciseId(exercise.exerciseId),
      equipment: getExerciseById(exercise.exerciseId)?.equipment,
      timed: exercise.repUnit === "seconds",
      currentBestForBucket: best?.weight,
      plannedWeight: weightToCheckAgainst(
        exercise,
        setLogs[exIdx] ?? [],
        liftUnit,
        smallPlates
      ),
      unit: liftUnit,
    });
    if (!validation.ok) throw new Error(validation.message);
    if (validation.warn && !confirmed && set.confirmedWeight !== values.weight)
      return validation.warn;
    const next = setLogs.map((sets, ei) =>
      sets.map((entry, si) =>
        ei === exIdx && si === setIdx
          ? {
              ...withoutEffort(entry),
              ...values,
              ...(validation.warn ? { confirmedWeight: values.weight } : {}),
            }
          : entry
      )
    );
    if (correctionUid && auth.currentUser?.uid !== correctionUid)
      throw new Error("Your account changed. Reopen your workout to continue.");
    if (correctionUid && !persistLogs(next))
      throw new Error(
        "Couldn’t save this correction on your phone. Try again."
      );
    cancelPendingDraft();
    setSetLogs(next);
    refreshRecords(next);
    dismissNewBest(`${exIdx}:${setIdx}`);
    setCorrectedSet({ exIdx, setIdx });
    toast.success("Set updated");
    return undefined;
  };

  /* Undo is there for 4 seconds, or for as long as the rest is on screen:
     leaving part way through it, Undo widened Log under the thumb about to
     press it. A rest that has reached zero stays until the next set or a
     skip, and its clock still offers Undo and its saved row still opens
     Edit, so neither goes at zero. */
  const undoSince = lastCompleted?.at;
  const resting = rest !== null;
  useEffect(() => {
    if (undoSince === undefined || resting) return;
    const timer = setTimeout(
      () => setLastCompleted(null),
      Math.max(0, undoSince + 4000 - Date.now())
    );
    return () => clearTimeout(timer);
  }, [undoSince, resting]);

  const handleUndo = () => {
    if (!lastCompleted) return;
    haptic("soft");
    const { exIdx, setIdx } = lastCompleted;
    const next = setLogs.map((sets, ei) =>
      sets.map((set, si) =>
        ei === exIdx && si === setIdx ? { ...set, completed: false } : set
      )
    );
    setSetLogs(next);
    refreshRecords(next);
    dismissNewBest(`${exIdx}:${setIdx}`);
    setCurrentExIndex(exIdx);
    setCurrentSetIndex(setIdx);
    stopRest();
    sendFinish({ type: "edit" });
    setLastCompleted(null);
  };

  // Cleanup the new-best timeout
  useEffect(() => {
    return () => {
      if (newBestTimeoutRef.current) clearTimeout(newBestTimeoutRef.current);
    };
  }, []);

  /* Lift4 (11): "Swap for today" and "Skip", from an exercise's menu. */
  const swapAt = (index: number) =>
    prescription.swaps?.find((swap) => swap.index === index);

  /** The planned exercise at a place in the session, as it was set out. */
  const plannedAt = (index: number): ProgramExercise | undefined => {
    const ex = initialDay.exercises[index];
    return ex ? sessionExercise(ex, initialCompletionId) : undefined;
  };

  /** Another exercise in a planned one's place today, or the planned one
   *  back. Its rows start from what it did last time. */
  const swapForToday = (index: number, replacementId: string) => {
    const planned = plannedAt(index);
    if (!planned) return;
    const back = replacementId === planned.exerciseId;
    // Returning to the plan restores this slot's history, not another
    // day's copy of the same exercise (for example heavy and light bench).
    const last = back
      ? history?.lastOf(planned)
      : lastSetsById.current.get(replacementId);
    const exercise = back
      ? planned
      : swappedForToday(planned, replacementId, {
          lastWeight: (last && followedWeight(last)) ?? undefined,
          ...(last ? { lastSets: last } : {}),
          loadContext: loadContextFrom(profile),
          unit: liftUnit,
          smallPlates,
        });
    setPrescription((current) => ({
      ...current,
      exercises: current.exercises.map((ex, i) =>
        i === index ? exercise : ex
      ),
      swaps: [
        ...(current.swaps ?? []).filter((swap) => swap.index !== index),
        ...(back ? [] : [{ index }]),
      ],
    }));
    // Built as part of the whole session, as an added lift's are: the
    // warm-up ramp goes to the first loaded lift for each body part, so a
    // lift swapped in after its muscle is warm starts on its working sets
    // (engine audit, 30 November 2026, S13).
    const rows = buildInitialSetLogs(
      day.exercises.map((ex, i) => (i === index ? exercise : ex)),
      liftUnit,
      smallPlates
    )[index];
    setSetLogs((logs) =>
      logs.map((current, i) =>
        i === index ? startingSetRows(rows, exercise, last) : current
      )
    );
    setSkippedRows(({ [index]: _cleared, ...rest }) => rest);
    const replaced = day.exercises[index];
    if (replaced) firedVolumePRs.current.delete(replaced.name);
    setLastCompleted(null);
    setCurrentExIndex(index);
    setCurrentSetIndex(0);
  };

  /**
   * "Add exercise" (Mob1 call 1): the exercises picked join the end of the
   * session, for today, with the numbers and first weights an added lift
   * takes (`exerciseAddedToday`), each set starting from what it did last
   * time. They are saved with the session and leave the plan as it is.
   * The session moves on to the first of them.
   */
  const addExercises = (picked: readonly Exercise[]) => {
    if (picked.length === 0) return;
    const start = day.exercises.length;
    const experience = toExperience(profile?.experience);
    const loadContext = loadContextFrom(profile);
    // Before last time is read, an added exercise starts from a first
    // guess, and its rows wait to start (`rowsToStart`).
    const known = history !== null;
    const added = picked.map((exercise) =>
      exerciseAddedToday(exercise.id, {
        instanceId: generateInstanceId(),
        goal: profile?.primaryGoal,
        experience,
        loadContext,
        unit: liftUnit,
        smallPlates,
        ...(known ? { lastSets: lastSetsByExerciseRef.current } : {}),
      })
    );
    // The warm-up ramp goes to the first loaded lift for each body part,
    // so the rows are built as part of the whole session.
    const rows = buildInitialSetLogs(
      [...day.exercises, ...added],
      liftUnit,
      smallPlates
    )
      .slice(start)
      .map((built, k) =>
        known
          ? startingSetRows(
              built,
              added[k],
              lastSetsById.current.get(added[k].exerciseId)
            )
          : built
      );
    if (!known)
      added.forEach((ex, k) => {
        const key = rowKey(ex, start + k);
        rowsToStart.current.add(key);
        weightsToFollow.current.add(key);
      });
    setPrescription((current) => ({
      ...current,
      exercises: [...current.exercises, ...added],
    }));
    setSetLogs((logs) => [...logs, ...rows]);
    setLastCompleted(null);
    setCurrentExIndex(start);
    setCurrentSetIndex(0);
    haptic("light");
  };

  /**
   * "Remove from workout" (Mob2 call 11): an exercise added today goes,
   * with its rows. Everything the session holds by place moves up one
   * after it (`sessionRemove.ts`), and its bests are worked out again
   * without its sets.
   */
  const doneSetsOf = (index: number) =>
    countedSets(setLogs[index] ?? []).filter((set) => set.completed).length;
  const removeExercise = (index: number) => {
    closeRemoving();
    if (!isAddedToday(index, initialDay.exercises.length)) return;
    const key = rowKey(day.exercises[index] ?? {}, index);
    rowsToStart.current.delete(key);
    weightsToFollow.current.delete(key);
    const exercises = day.exercises.filter((_, i) => i !== index);
    const logs = setLogs.filter((_, i) => i !== index);
    setPrescription((current) => removedFromSession(current, index));
    setSetLogs(logs);
    setSkippedRows((rows) => withoutPlace(rows, index));
    setExerciseNotes((notes) => withoutPlace(notes, index));
    setPreviousNotes((notes) => withoutPlace(notes, index));
    setPreviousSets((sets) => withoutPlace(sets, index));
    refreshRecords(logs, exercises);
    setNewBest(null);
    setLastCompleted(null);
    const cursor = cursorAfterRemoval(logs, index, {
      exerciseIndex: currentExIndex,
      setIndex: currentSetIndex,
    });
    setCurrentExIndex(cursor.exerciseIndex);
    setCurrentSetIndex(cursor.setIndex);
  };

  /** Skipping keeps the sets done and sets the rest aside. */
  const skipExercise = (index: number) => {
    const next = setLogs.map((rows, i) =>
      i === index ? rows.filter((set) => set.completed) : rows
    );
    setSkippedRows((current) => ({
      ...current,
      [index]: (setLogs[index] ?? []).filter((set) => !set.completed),
    }));
    setSetLogs(next);
    setLastCompleted(null);
    const cursor = nextIncompleteSet(next, (index + 1) % next.length);
    if (cursor) {
      setCurrentExIndex(cursor.exerciseIndex);
      setCurrentSetIndex(cursor.setIndex);
    }
  };

  const unskipExercise = (index: number) => {
    const rows = [...(setLogs[index] ?? []), ...(skippedRows[index] ?? [])];
    setSetLogs((logs) => logs.map((r, i) => (i === index ? rows : r)));
    setSkippedRows(({ [index]: _back, ...rest }) => rest);
    setLastCompleted(null);
    setCurrentExIndex(index);
    const first = rows.findIndex((_, i) => isSetOutstanding(rows, i));
    setCurrentSetIndex(first >= 0 ? first : 0);
  };

  /** The session's swaps as Finish finds them: any whose plan was kept
   *  before settled, and the next question about the rest. A temporary
   *  gym's session is offered no change of plan: what it swaps is that
   *  gym's. */
  const swapsAtFinish = (finishing: SessionPrescription) =>
    source !== "programme"
      ? { prescription: finishing, question: null }
      : finishSwaps(
          finishing,
          (index) =>
            (setLogs[index] ?? []).some(
              (set) => set.completed && set.type !== "warmup"
            ),
          savedSessionsRef.current,
          !!equipmentOverride
        );

  /** Where each swap would start in the plan, for the question. It never
   *  costs the save: left out if it can't be worked out. */
  const swapStarts = (finishing: SessionPrescription) => {
    try {
      const progression = toSessionProgression({
        completionId: completionIdRef.current,
        date: sessionDay,
        prescription: finishing,
        setLogs: toCompletionSetLogs(setLogs),
        sessionVariant,
        ...(hardRunBefore?.(originalStartedAt) ? { afterHardRun: true } : {}),
      });
      if (plan && progression) return keptSwapStarts(plan, progression);
    } catch (err) {
      logger.warn("[WorkoutSession] swap's start not worked out", err);
    }
    return new Map<number, ProgramExercise>();
  };

  /** Finish's answer to the question it asked, then the next one, or the
   *  save. The question is the one on screen, kept from when it was asked:
   *  the saved sessions can arrive while it is open, and worked out again
   *  "Just for today" became "Keep my plan", for good. */
  const decideSwaps = async (kept: readonly number[], dismissed = false) => {
    const { asked } = keepQuestion;
    const decided = asked
      ? asked.question.indexes.reduce(
          (p, index) =>
            answerSwaps(
              p,
              {
                ...asked.question,
                // Only an explicit "Keep my plan" permanently declines a
                // recurring swap. Closing saves today's choice on its own.
                kind: dismissed ? "today" : asked.question.kind,
                indexes: [index],
              },
              kept.includes(index)
            ),
          asked.prescription
        )
      : prescription;
    setPrescription(decided);
    setKeepQuestion((shown) => ({ ...shown, open: false }));
    await handleFinish(decided);
  };

  /* The streak and the first-session answer as the first Finish found
     them, kept for a retry, which posts the same: by then a save that
     queued may count this session in the streak it is measured against.
     Null until the first Finish. */
  const atFirstFinish = useRef<Pick<
    LiftMomentFacts,
    "streak" | "firstSession"
  > | null>(null);
  /** What the session's post says happened (Soc15): the new bests the
   *  finish screen lists, the streak milestone it reached, and whether it
   *  is the first session. A moment never costs the save: the streak is
   *  left out if it can't be worked out. */
  const sessionMoments = (): LiftMomentFacts => {
    if (!atFirstFinish.current) {
      let streak: LiftMomentFacts["streak"] = null;
      try {
        streak = streakWithDay(sessionDay);
      } catch (err) {
        logger.warn("[WorkoutSession] streak for the post not read", err);
      }
      atFirstFinish.current = {
        streak,
        firstSession: isFirstSession(earlierSessionRef.current),
      };
    }
    return {
      ...atFirstFinish.current,
      prs: [...prResults.entries()].flatMap(([key, result]) =>
        result.kind === "best"
          ? [
              {
                exercise: key.slice(0, key.lastIndexOf(":")),
                weightKg: result.weight,
                reps: result.reps,
              },
            ]
          : []
      ),
    };
  };

  /** The first or best this workout's finish screen celebrates, for Home to
   *  say once more tomorrow; null for a routine one. */
  const rewardNote = (
    moments: readonly PostMoment[] | null | undefined,
    firstLift: boolean
  ): Omit<LastReward, "id"> | null => {
    const rewarded = rewardIn(moments, firstLift);
    if (!rewarded) return null;
    const { first, best } = rewarded;
    const pr = !first && best?.kind === "pr" ? best : null;
    const done = day.exercises.filter((_, exIdx) =>
      (setLogs[exIdx] ?? []).some((s) => s.completed && s.type !== "warmup")
    );
    const before = pr
      ? [...prResults.entries()].find(
          ([key, result]) =>
            result.kind === "best" &&
            key.slice(0, key.lastIndexOf(":")) === pr.exercise &&
            result.weight === pr.weightKg &&
            result.reps === pr.reps
        )?.[1].bestBeforeSession
      : null;
    return {
      sport: "lift",
      day: sessionDay,
      ...rewarded,
      exerciseId: pr
        ? day.exercises.find((ex) => ex.name === pr.exercise)?.exerciseId
        : done[sessionLeadIndex(done)]?.exerciseId,
      setBefore: before ? { weightKg: before.weight, reps: before.reps } : null,
      kg: sessionWork(setLogs, day.exercises).volumeKg,
      sets: setLogs.flat().filter((s) => s.completed && s.type !== "warmup")
        .length,
    };
  };

  const handleFinish = async (decided?: SessionPrescription) => {
    // Nothing to save, or a save already running or done.
    if (!liftFinishView(finishRef.current).canSave) return;
    // Asked before the save: whether to keep today's swaps, and whether to
    // change the plan for one made three sessions running.
    const { prescription: finishing, question } = swapsAtFinish(
      decided ?? prescription
    );
    if (question) {
      const starts = swapStarts(finishing);
      const named = (ex: ProgramExercise | undefined) => ({
        exerciseId: ex?.exerciseId ?? "",
        name: ex?.name ?? "",
      });
      setKeepQuestion((shown) => ({
        open: true,
        asked: { prescription: finishing, question },
        swaps: question.indexes.map((index) => {
          const start = starts.get(index);
          return {
            index,
            today: named(day.exercises[index]),
            planned: named(plannedAt(index)),
            startsAt: start ? nextSetLoad(start, start, liftUnit) : "",
          };
        }),
        id: shown.id + 1,
      }));
      return;
    }
    sendFinish({ type: "save" });
    const completionUid = user?.uid;
    // Keep the baseline paired with this render's PR map. History arriving
    // while the save awaits must not make its older map look complete.
    const loadedRecords = loadedRecordsRef.current;

    try {
      const recoveryStored = saveDraft({
        dayIndex,
        dayName: day.dayName,
        ...(dayLabel ? { dayLabel } : {}),
        setLogs,
        exerciseNotes,
        elapsedSeconds: sessionDurationMinutes * 60,
        currentExIndex,
        completionId: completionIdRef.current,
        completionCommandId: completionCommandIdRef.current,
        completionPending: true,
        startedAt: originalStartedAt,
        prescription: finishing,
        skippedRows,
        programmeContext: sessionProgrammeContext,
      });
      if (navigator.onLine === false && !recoveryStored) {
        throw new Error("Offline recovery storage is unavailable.");
      }
      // Pass the wall-clock duration + per-set logs so the saved workout
      // record reflects actual execution instead of planned placeholders.
      // The stable completionId makes a retry target the SAME workout doc.
      // Backlog #12: warm-ups are NOT logged work — see toCompletionSetLogs
      // for why this boundary matters and why it lives in a pure module.
      // The server's Plate-Club badge scores the workout it builds from
      // these same sets.
      const completionLogs = toCompletionSetLogs(setLogs);
      const receipt = await onCompleteDay(dayIndex, {
        completionId: completionIdRef.current,
        completionCommandId: completionCommandIdRef.current,
        durationMinutes: sessionDurationMinutes,
        setLogs: completionLogs,
        sessionVariant,
        // Lift3: the doc is dated by when the session STARTED (draft-resume
        // aware — sessionStartedAt is backdated by the draft's elapsed time).
        startedAt: originalStartedAt,
        prescription: finishing,
        programmeContext: sessionProgrammeContext,
        ...(hardRunBefore?.(originalStartedAt) ? { afterHardRun: true } : {}),
        // These were written to the resume draft and dropped on Finish, so
        // they survived closing a session and were lost by completing one.
        // The draft is deleted the moment the workout commits, so Finish was
        // the last point at which they still existed.
        exerciseNotes,
        moments: sessionMoments(),
      });

      // A callback from an outgoing account must never recreate its draft
      // after sign-out or mark the next user's session saved.
      if (completionUid && auth.currentUser?.uid !== completionUid) return;
      // The workout is saved: the landing, as the finish screen comes up.
      haptic("finish");
      const firstLift = isFirstOfSport(earlierSessionRef.current, "lift");
      setFinishMoments(receipt.moments ?? null);
      setFinishFirstOfSport(firstLift);
      if (completionUid)
        keepReward(
          completionUid,
          receipt.workoutId,
          rewardNote(receipt.moments, firstLift)
        );
      const queuedReceipt =
        receipt.syncStatus === "queued" ? receipt.sync : null;
      const acknowledge = () => {
        cancelPendingDraft();
        clearDraft(completionIdRef.current);
        sendFinish({ type: "acknowledged", workoutId: receipt.workoutId });
        // The badges this workout earns (first_pr from its new bests, the
        // Plate Club from its heaviest compound set, and the rest) are the
        // server's to award once it is saved (App1 Q33, onWorkoutCreated);
        // the reveal comes from its record.
      };
      if (queuedReceipt) {
        sendFinish({
          type: "savedLocally",
          workoutId: receipt.workoutId,
          sending: receipt.sending,
        });
        void queuedReceipt.then((outcome) => {
          if (completionUid && auth.currentUser?.uid !== completionUid) return;
          if (outcome === "synced") acknowledge();
          else if (sendFinish({ type: "failed" }).kind === "needsAttention")
            setShareAction(undefined);
        });
      } else acknowledge();

      // Persist the best-lift map for history beyond the recent window.
      // Best-effort — the workout already committed above.
      if (user?.uid) {
        void (async () => {
          try {
            // Saved on this phone, not yet on the server: the commit is a
            // transaction, which cannot run offline, and waiting here for
            // the sync dies with the app. Closed first, the map stayed
            // complete without this session, so the next one celebrated a
            // best below a lift already logged. Marked stale now, it is
            // rebuilt from the whole history, which holds the queued
            // workout (`fetchSavedWorkouts` includes this phone's queue).
            //
            // One whose answer is on the way (`sending`) waits for it
            // instead: closed first, the queue sends the workout again and
            // marks the map stale in that commit, and so does one that
            // fails.
            if (receipt.sending && (await receipt.sync) === "failed") return;
            if (auth.currentUser?.uid !== user.uid) return;
            if ((queuedReceipt && !receipt.sending) || !loadedRecords) {
              await markLiftRecordsStale(user.uid);
              return;
            }
            // From the FINAL set logs, so an undone set never inflates a
            // record. Warm-ups are not volume, and an exercise with none
            // of its working sets done was not trained.
            await commitLiftRecords(user.uid, loadedRecords, {
              map: prMap,
              lifts: setLogs.map((exSets, exIdx) => ({
                name: day.exercises[exIdx]?.name ?? "",
                repUnit: day.exercises[exIdx]?.repUnit,
                sets: exSets
                  .filter((s2) => s2.completed && s2.type !== "warmup")
                  .map((s2) => ({ weightKg: s2.weight, reps: s2.reps })),
              })),
              date: sessionDay,
            });
          } catch (err) {
            // The workout is saved; its records are not. The map would
            // stay complete at the revision the next session loads, which
            // would build on it without this session's sets, so it is
            // marked stale and rebuilt from the whole history instead.
            logger.warn("[WorkoutSession] lift records not saved", err);
            if (auth.currentUser?.uid !== user.uid) return;
            await markLiftRecordsStale(user.uid).catch((staleErr) =>
              logger.warn(
                "[WorkoutSession] lift records not marked stale",
                staleErr
              )
            );
          }
        })();
      }

      setShareAction(receipt.share);
    } catch (error) {
      // The core save failed. Do NOT clear the draft, reset set logs, close
      // the session, or mint a new completion id — the user taps the (now
      // re-enabled) Save button again and hits the exact same workout doc.
      logger.error("[WorkoutSession] finish failed:", error);
      // Said only when it is so: a read on reopening may have found the
      // workout on the server while this attempt was failing.
      if (sendFinish({ type: "failed" }).kind === "needsAttention")
        toast.error(
          "Couldn’t save your workout. Your completed session is still here, so try again."
        );
    } finally {
      // A save that came back to no answer (the account changed under
      // it) is not left running: it waits for a retry.
      if (finishRef.current.kind === "saving") sendFinish({ type: "failed" });
    }
  };

  /* Put away with the question about today's swaps up, which is another way
     out of it: the workout saves, with every swap left just for today.
     Nothing was saved until the question was answered, so one left on screen
     with the phone back in a pocket stayed out of the history, and was gone
     for good a day later, when an unfinished session expires. Coming back
     finds it saved, and a swap made again is asked about again. */
  const leaveSwapsForToday = useLatestCallback(() => {
    if (!keepQuestion.open || !keepQuestion.asked) return;
    let left = keepQuestion.asked.prescription;
    let question: SwapQuestion | null = keepQuestion.asked.question;
    // One question at a time, so there can be another behind it.
    while (question) {
      const settled = swapsAtFinish(
        answerSwaps(left, { ...question, kind: "today" }, false)
      );
      left = settled.prescription;
      question = settled.question;
    }
    setPrescription(left);
    setKeepQuestion((shown) => ({ ...shown, open: false }));
    void handleFinish(left);
  });
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") leaveSwapsForToday();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leaveSwapsForToday);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leaveSwapsForToday);
    };
  }, [leaveSwapsForToday]);

  /** This workout starts with another one left as it is, or deleted: its
   *  clock is from now, not from when the question came up. */
  const startOverOther = () => {
    const now = Date.now();
    setSessionStartedAt(now);
    setOriginalStartedAt(now);
    setOther(null);
  };

  const handleStartFresh = () => {
    cancelPendingDraft();
    lastImmediateDraftSigRef.current = null;
    hasRecoveryDraft.current = false;
    hasEnteredValues.current = false;
    // A fresh start is the session as it was set out: the draft's swaps,
    // skips, added exercises and supersets go with its sets and notes, so
    // an empty workout starts empty again.
    const fresh = sessionPrescription(
      initialDay,
      initialCompletionId,
      progressionBaseline,
      profile?.equipment
    );
    setPrescription(fresh);
    setSkippedRows({});
    setSetLogs(buildInitialSetLogs(fresh.exercises, liftUnit, smallPlates));
    // Its rows start from last time, as a new session's do.
    weightsToFollow.current.clear();
    rowsToStart.current = new Set(
      fresh.exercises.map((ex, i) => rowKey(ex, i))
    );
    setRowsQueued((n) => n + 1);

    setExerciseNotes({});
    setCurrentExIndex(0);
    setCurrentSetIndex(0);
    const freshStart = Date.now();
    setSessionStartedAt(freshStart);
    setOriginalStartedAt(freshStart);
    // A new session, so in the plan where Train puts the day now: the
    // draft's place may be a calendar week the plan has rolled on from.
    setSessionProgrammeContext(programmeContext);
    // Its bests are its own, and with no set done yet they are the ones
    // it opened on: the draft's sets were scored into the records as they
    // loaded, then saved at Finish and named in the post though nobody
    // saved them (audit H15). Records still loading are built from the
    // fresh sets when they come.
    firedVolumePRs.current.clear();
    setPrMap(recordBaseline.current);
    setPrResults(new Map());
    setFiredPRs(new Map());
    setVolumeBest(volumeBaseline.current);
    stopRest();
    clearDraft();
    setShowResumePrompt(false);
  };

  /* The picker for "Add exercise", in add mode: as many as are ticked. */
  const addPicker = adding && (
    <RevealBoundary
      onError={() => {
        setAdding(false);
        toast.error("Needs a connection to load the exercise list.");
      }}
    >
      <Suspense fallback={null}>
        <ExercisePicker
          open
          headerTitle="Add exercise"
          onSelect={(picked) => addExercises([picked])}
          onMultiSelect={addExercises}
          onClose={() => setAdding(false)}
        />
      </Suspense>
    </RevealBoundary>
  );
  const openAddPicker = () => {
    haptic("light");
    setAdding(true);
  };

  // A session with no exercises yet: an empty workout (Mob1 call 1), or a
  // day with nothing in it. Every render path below dereferences
  // `currentExercise`, so it has a screen of its own, whose one action is
  // to add the first exercise. Placed AFTER every hook: this file's own
  // header warns that gated early returns flipping between renders are the
  // classic cause of React error #310.
  if (day.exercises.length === 0) {
    return (
      <div ref={setScreenEl} className="contents">
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-background pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)]" />
          }
        >
          <EmptySessionScreen
            title={dayLabel ?? liftDayLine(sessionName)}
            onClose={onClose}
            onAdd={openAddPicker}
            onPick={(exercise) => addExercises([exercise])}
          >
            {addPicker}
          </EmptySessionScreen>
        </Suspense>
      </div>
    );
  }

  // Session complete screen
  if (sessionComplete) {
    return (
      <div ref={setScreenEl} className="contents">
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-background pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)]" />
          }
        >
          <SessionCompleteScreen
            dayName={dayLabel ?? sessionName}
            exercises={day.exercises}
            setLogs={setLogs}
            firedPRs={firedPRs}
            prResults={prResults}
            moments={finishMoments}
            firstOfSport={finishFirstOfSport}
            sessionDurationMinutes={sessionDurationMinutes}
            sessionVariant={sessionVariant}
            completing={completing}
            saved={saved}
            saveStatus={saveStatus}
            planContext={planContext}
            share={shareAction}
            onFinish={() => void handleFinish()}
            onEdit={
              !completionPending
                ? () => sendFinish({ type: "edit" })
                : undefined
            }
            startedAt={originalStartedAt}
            onChangeStart={!completionPending ? changeStart : undefined}
            leftOpen={!completionPending ? leftOpen : null}
            onChangeLength={setSessionDurationMinutes}
            planWeek={source === "programme"}
            accountStart={accountStartMs(
              profile?.createdAt,
              user?.metadata?.creationTime
            )}
            onRename={
              source === "free" && !completionPending
                ? (name) =>
                    setPrescription((current) => ({
                      ...current,
                      dayName: name,
                    }))
                : undefined
            }
            onClose={onClose}
            onViewWorkout={
              savedWorkoutId && onViewWorkout
                ? () => onViewWorkout(savedWorkoutId)
                : undefined
            }
            onLogFood={onLogFood}
            savedWorkoutId={savedWorkoutId ?? undefined}
            completionExtras={completionExtras}
          />
          <KeepSwapSheet
            key={keepQuestion.id}
            open={keepQuestion.open}
            dayName={dayLabel ?? liftDayLine(sessionName)}
            swaps={keepQuestion.swaps}
            onDecide={(kept, dismissed) => void decideSwaps(kept, dismissed)}
            repeated={keepQuestion.asked?.question.kind === "plan"}
            onDay={
              keepQuestion.asked?.question.onThisDay ? day.dayName : undefined
            }
          />
          {/* The 50th or 100th session, or a year of Tropos, full screen
              over the saved finish (App1 Q58). */}
          {user?.uid && (
            <AnniversaryGate
              uid={user.uid}
              session={
                saved && savedWorkoutId
                  ? {
                      id: savedWorkoutId,
                      sport: "lift",
                      day: sessionDay,
                      counts: true,
                      metres: 0,
                    }
                  : null
              }
              startDay={startDayKey(profile?.createdAt)}
              held={keepQuestion.open}
            />
          )}
        </Suspense>
      </div>
    );
  }

  // The guide's first-set hint (FV1): an account's first workout, before
  // any set is done, while nothing sits over the rows.
  const anySetDone = setLogs.some((sets) => sets.some((set) => set.completed));

  const focusSet = currentSets[currentSetIndex];
  const focusType = asSetType(focusSet?.type ?? "working");
  const focusOpen = Boolean(focusSet && !focusSet.completed);
  const focusTimed = currentExercise?.repUnit === "seconds";
  const displayedRestSec = (() => {
    if (!currentExercise) return DEFAULT_REST_SECONDS;
    const custom = restOverrides[currentExercise.exerciseId];
    const own = custom && custom > 0 ? custom : undefined;
    const opts = { fixedRest, sessionMinutes };
    return currentSets[currentSetIndex]?.type === "warmup"
      ? own
        ? Math.min(WARMUP_REST_SECONDS, own)
        : warmupRestSecondsFor(currentExercise, opts)
      : (own ?? restSecondsFor(currentExercise, opts));
  })();
  const effortCue = currentExercise
    ? effortCueFor(currentExercise, {
        isLastSet:
          currentSetIndex >=
          currentSets.reduce(
            (last, set, i) => (set.type !== "warmup" ? i : last),
            -1
          ),
        deloadWeek,
        lighterToday: isLighterForTheDay(
          currentExercise,
          prescription.progressionBaseline[safeExIndex]
        ),
      })
    : null;

  return (
    <div
      ref={setScreenEl}
      className="compact-type workout-screen fixed inset-0 z-50 bg-background flex flex-col pt-[var(--safe-top)] safe-area-pb pl-[var(--safe-left)] pr-[var(--safe-right)]"
    >
      <div className="flex-1 min-h-0 flex flex-col max-w-lg mx-auto w-full">
        <GuideHint
          key={setHelpRequest}
          requested={setHelpRequest > 0}
          action={{
            label: "Exercise form",
            onSelect: () => setShowFormGuide(true),
          }}
          id="first-set"
          layer="session"
          placement="bottom"
          when={
            (setHelpRequest > 0 ||
              (firstWorkout && currentExIndex === 0 && !anySetDone)) &&
            menuFor === null &&
            !showFormGuide &&
            !showResumePrompt &&
            !other &&
            !editingSet &&
            (!rest || setHelpRequest > 0)
          }
          body={firstSetBody({
            autoRest,
            nothingToLoad: nothingToLoad(day.exercises),
          })}
        />
        <CoachVoiceSheet
          inWorkout
          open={coach.choosing}
          sample={liftSampleCue(liftUnit)}
          onStart={coach.choose}
          onDismiss={coach.dismissChoice}
        />
        {editingSet && (
          <EditSetSheet
            set={setLogs[editingSet.exIdx][editingSet.setIdx]}
            smallPlates={smallPlates}
            rest={rest}
            exerciseName={day.exercises[editingSet.exIdx]?.name}
            setName={lowerFirst(
              setName(setLogs[editingSet.exIdx], editingSet.setIdx)
            )}
            timed={day.exercises[editingSet.exIdx]?.repUnit === "seconds"}
            unit={liftUnit}
            exerciseId={day.exercises[editingSet.exIdx]?.exerciseId}
            askEffort={
              showRPE &&
              setLogs[editingSet.exIdx][editingSet.setIdx].type !== "warmup"
            }
            onSave={saveSetCorrection}
            onClose={() => setEditingSet(null)}
            onChangeType={
              editingSet.exIdx === currentExIndex
                ? () => {
                    setEditingSet(null);
                    setTypeSheet(editingSet.setIdx);
                  }
                : undefined
            }
          />
        )}
        {showResumePrompt && initialDraft && (
          <ResumeWorkoutSheet
            workout={{
              ...unfinishedWorkout(initialDraft),
              name: dayLabel ?? liftDayLine(sessionName),
            }}
            unit={liftUnit}
            onResume={() => setShowResumePrompt(false)}
            onDiscard={handleStartFresh}
            onClose={onClose}
          />
        )}
        {other && user && onResumeOther && (
          <OtherWorkoutSheet
            uid={user.uid}
            workout={other}
            unit={liftUnit}
            starting={
              dayLabel ??
              (source === "free" ? "a new workout" : liftDayLine(sessionName))
            }
            onResume={() => onResumeOther(other.resumeTarget)}
            onStart={startOverOther}
            onDiscard={() => {
              removeWorkoutDraft(user.uid, other.draft.identity);
              startOverOther();
            }}
            onClose={onClose}
          />
        )}

        {/* Top Bar — the day named as Train names it ("Pull B"), with Finish
          and Close beside it, and the live time / sets / volume figures under
          it (yielding briefly to the non-blocking New best pill without
          covering the set table). */}
        <div className="@container px-4 pt-1.5">
          <div className="flex min-h-11 items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              {source === "programme" && (
                <WorkoutHeaderPhoto dayName={initialDay.dayName} />
              )}
              <p
                role="heading"
                aria-level={1}
                className={cn(
                  "min-w-0 truncate text-base font-bold text-foreground",
                  // Beside Finish at larger text it takes two lines: cut to
                  // "Full …", sessions A, B and C looked the same. Where two
                  // lines would break its words it is one again, and at the
                  // largest text on a small phone, with one letter of it
                  // left, it is only read out.
                  finishEarlyOffered && [
                    "@max-[15em]:line-clamp-2 @max-[15em]:whitespace-normal @max-[15em]:leading-tight",
                    "@max-[11em]:block @max-[11em]:whitespace-nowrap",
                    "@max-[10em]:sr-only",
                  ]
                )}
              >
                {dayLabel ?? liftDayLine(sessionName)}
              </p>
              {watchConnected && (
                <span
                  aria-label="Apple Watch connected"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/12 px-1.5 py-0.5 text-micro font-semibold text-primary"
                >
                  <Watch className="size-3" aria-hidden="true" />
                  Watch
                </span>
              )}
            </div>
            <div className="relative z-10 flex shrink-0 items-center gap-1">
              {finishEarlyOffered && (
                <Button
                  variant="secondary"
                  className={SECONDARY_ON_CARD_EDGE}
                  aria-label="Finish workout"
                  onClick={() => {
                    haptic("medium");
                    completeSession(setLogs);
                  }}
                >
                  Finish
                </Button>
              )}
              {/* One name, its state in aria-pressed, as a circuit's. */}
              <IconButton
                variant="ghost"
                aria-label="Coach"
                aria-pressed={coach.on}
                onClick={() => {
                  haptic("light");
                  coach.toggle();
                }}
                icon={
                  coach.on ? (
                    <Volume2 className="size-5" aria-hidden="true" />
                  ) : (
                    <VolumeX
                      className="size-5 text-muted-foreground"
                      aria-hidden="true"
                    />
                  )
                }
              />
              <IconButton
                variant="ghost"
                aria-label="Close workout"
                onClick={() => {
                  haptic("light");
                  onClose();
                }}
                icon={<X className="size-5 text-muted-foreground" />}
              />
            </div>
          </div>
          {/* As tall as the best's pill, in the line's own place. The pill
            stands 4px lower: it ran 3px under Finish. */}
          <div className="relative -my-1 flex min-h-7 items-center">
            <div
              className={cn(
                "min-w-0 flex-1",
                newBest && "pointer-events-none opacity-0"
              )}
            >
              <WorkoutProgress
                key={sessionStartedAt}
                startedAt={sessionStartedAt}
                completed={totalSetsCompleted}
                total={totalSetsTotal}
                work={sessionWorkFigure}
              />
            </div>
            <div className="pointer-events-none absolute inset-0 flex translate-y-1 items-center">
              <NewBestMoment
                variant="pill"
                moment={newBest}
                onDismiss={() => {
                  haptic("soft");
                  clearNewBest();
                }}
                className="pointer-events-auto"
              />
            </div>
          </div>
          {totalSetsTotal > 0 && (
            <div
              aria-hidden="true"
              className="mt-1.5 flex h-1 gap-1 short:hidden"
            >
              {totalSetsTotal <= 40 ? (
                countedInSession.map((set, index) => (
                  <span
                    key={index}
                    className={cn(
                      "min-w-0 flex-1 rounded-full motion-safe:transition-colors duration-300",
                      set.completed ? "bg-lifting" : "bg-foreground/15"
                    )}
                  />
                ))
              ) : (
                <span className="w-full overflow-hidden rounded-full bg-foreground/15">
                  <span
                    className="block h-full rounded-full bg-lifting motion-safe:transition-[width] duration-300"
                    style={{
                      width: `${(100 * totalSetsCompleted) / totalSetsTotal}%`,
                    }}
                  />
                </span>
              )}
            </div>
          )}
        </div>

        {/* Exercise navigation rail: Tropos drawn ExerciseThumbs in order,
          with the active lift ringed and named beside its drawing and
          overflow-aware edge fades. */}
        <nav aria-label="Exercises" className="relative">
          <div
            ref={tabsRef}
            data-no-page-swipe
            className="flex items-stretch gap-1.5 overflow-x-auto px-4 pb-2 pt-3 short:pb-1 short:pt-2"
            style={{ scrollbarWidth: "none" }}
          >
            {day.exercises.map((ex, i) => {
              const setsForEx = setLogs[i] ?? [];
              const skipped = skippedRows[i] !== undefined;
              const done = !skipped && isExerciseDone(setsForEx);
              const active = i === currentExIndex;
              return (
                <button
                  type="button"
                  key={i}
                  aria-label={
                    skipped
                      ? `${ex.name}, skipped`
                      : done
                        ? `${ex.name}, done`
                        : ex.name
                  }
                  aria-current={active ? "step" : undefined}
                  onClick={() => {
                    clearNewBest();
                    haptic("select");
                    setCurrentExIndex(i);
                    const nextIncomplete = setsForEx.findIndex((_, si) =>
                      isSetOutstanding(setsForEx, si)
                    );
                    setCurrentSetIndex(
                      nextIncomplete >= 0 ? nextIncomplete : 0
                    );
                  }}
                  className={cn(
                    "flex min-w-[56px] shrink-0 flex-col items-center gap-1.5 rounded-xl px-1.5 pb-1.5 pt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.97] motion-safe:transition-transform",
                    active && "bg-card dark:bg-muted"
                  )}
                >
                  <ExerciseThumb
                    exerciseId={ex.exerciseId}
                    size="sm"
                    className={cn((done || skipped) && !active && "opacity-60")}
                  />
                  {/* Its sets, done of planned: the session's progress is
                      these bars read together, so nothing else draws it. */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-[4px] w-full overflow-hidden rounded-full bg-foreground/15",
                      // Skipped: no sets to fill, so no bar.
                      skipped && "invisible"
                    )}
                  >
                    <span
                      className="block h-full rounded-full bg-lifting motion-safe:transition-[width] duration-300"
                      style={{ width: `${setsShare(setsForEx) * 100}%` }}
                    />
                  </span>
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute left-0 top-0 bottom-0 w-10 bg-gradient-to-r from-background to-transparent motion-safe:transition-opacity",
              railAtStart ? "opacity-0" : "opacity-100"
            )}
          />
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute right-0 top-0 bottom-0 w-10 bg-gradient-to-l from-background to-transparent motion-safe:transition-opacity",
              railAtEnd ? "opacity-0" : "opacity-100"
            )}
          />
        </nav>

        {/* The list fades under what is pinned above it once it has moved;
          it was cut flat, mid-letter. */}
        <div aria-hidden="true" className="relative z-10 h-0">
          <div
            className={cn(
              "pointer-events-none h-3 bg-gradient-to-b from-background to-transparent motion-safe:transition-opacity",
              listScrolled ? "opacity-100" : "opacity-0"
            )}
          />
        </div>

        {/* Scrollable exercise & set table list. `writeDock` sets its scroll
          padding and its foot so the docked compact rest timer never
          obscures the active set row. */}
        <div
          ref={contentRef}
          data-workout-list
          onScroll={(event) => {
            releaseRoom();
            setListScrolled(event.currentTarget.scrollTop > 0);
          }}
          className="flex-1 overflow-y-auto px-4 pb-4 scroll-pt-3 space-y-4 motion-safe:scroll-smooth short:space-y-3"
        >
          {/* Exercise head: title, form guide, exercise menu, set count,
            per-exercise rest chip, and effort cue. */}
          <div
            ref={headerRef}
            key={`ex-head-${safeExIndex}`}
            data-guide-anchor={setHelpRequest > 0 ? "first-set" : undefined}
            tabIndex={-1}
            className={cn(
              "@container scroll-mt-3 flex items-start gap-3 pt-2",
              exEnters
            )}
          >
            {currentExercise?.name && (
              <button
                type="button"
                aria-label={`How to do ${currentExercise.name}`}
                onClick={() => {
                  haptic("light");
                  setShowFormGuide(true);
                }}
                className="relative shrink-0 rounded-2xl bg-card surface-flat @max-[16em]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.97] motion-safe:transition-transform"
              >
                <ExerciseThumb
                  exerciseId={currentExercise.exerciseId}
                  className="size-[84px] rounded-2xl short:size-[64px]"
                />
                <Info
                  className="absolute bottom-1 right-1 size-5 rounded-full bg-card p-0.5 text-muted-foreground"
                  aria-hidden="true"
                />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <h2 className="text-h2 font-extrabold text-foreground text-balance">
                {currentExercise?.name}
              </h2>
              {supersetLine && (
                <p className="text-sm font-medium text-lifting-strong">
                  {supersetLine}
                </p>
              )}
              {skippedRows[safeExIndex] !== undefined && (
                <p className="text-sm text-muted-foreground">Skipped today</p>
              )}
              {currentExercise && (
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {currentExercise.sets} × {formatRepTarget(currentExercise)}
                  {targetLoad(currentExercise, liftUnit, smallPlates)}
                </p>
              )}
              {effortCue &&
                (effortCue.tooltip ? (
                  <Tooltip content={<p>{effortCue.tooltip}</p>}>
                    {/* One line tall, with a 44 px reach. */}
                    <button
                      type="button"
                      className="relative block rounded-md text-left text-sm text-muted-foreground underline decoration-dotted underline-offset-2 after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {effortCue.text}
                    </button>
                  </Tooltip>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {effortCue.text}
                  </p>
                ))}
            </div>
            {currentExercise?.name && (
              <IconButton
                aria-label={`More for ${currentExercise.name}`}
                variant="ghost"
                className="-mr-2 shrink-0"
                icon={
                  <MoreHorizontal className="size-5 text-muted-foreground" />
                }
                onClick={() => {
                  haptic("light");
                  setMenuFor(safeExIndex);
                }}
              />
            )}
          </div>

          {group && groupNumber && round > 0 && (
            <SupersetRounds
              members={group}
              exercises={day.exercises}
              logs={setLogs}
              position={group.indexOf(safeExIndex)}
              round={round}
              letter={String.fromCharCode(64 + groupNumber)}
              unit={liftUnit}
            />
          )}

          {/* A step below or above a push-up or a pull-up (H5), above the
            sets, where it is read before the first one. A lift tried and not
            done offers it at once: there is nothing yet a swap would lose. */}
          {currentExercise &&
            plannedAt(currentExIndex) &&
            !swapAt(currentExIndex) &&
            !currentSets.some(
              (set) => set.completed && (set.reps > 0 || set.type === "warmup")
            ) && (
              <StepOfferLine
                exercise={
                  currentSets.some((set) => set.completed)
                    ? {
                        exerciseId: currentExercise.exerciseId,
                        stepOffer: {
                          exerciseId: currentExercise.exerciseId,
                          way: "easier",
                        },
                      }
                    : currentExercise
                }
                limits={stepLimits}
                weekOffers={weekOffers}
                onDay={day.exercises
                  .filter((_, i) => i !== currentExIndex)
                  .map((ex) => ex.exerciseId)}
                onTake={(id) => {
                  haptic("light");
                  swapForToday(currentExIndex, id);
                }}
              />
            )}

          {/* Live stopwatch for timed holds (planks, dead hangs, wall sits):
            loaded only when the exercise is timed and the focused set is
            still open so completed sets cannot be silently mutated. */}
          {focusTimed && focusOpen && focusSet && (
            <RevealBoundary onError={() => {}}>
              <Suspense fallback={null}>
                <IsometricHoldTimer
                  key={`${safeExIndex}-${currentSetIndex}`}
                  targetSeconds={focusSet.reps || currentExercise.reps}
                  onApplySeconds={(seconds) =>
                    updateSetLog(
                      currentExIndex,
                      currentSetIndex,
                      "reps",
                      seconds
                    )
                  }
                  onSay={coach.say}
                />
              </Suspense>
            </RevealBoundary>
          )}

          {/* Pinned setup cue (seat height, pin slot, grip width) sits above
            the set table so the lifter reads it before loading the lift. */}
          {currentExercise && pinnedCues[currentExercise.exerciseId] && (
            <div className="flex items-center gap-2 rounded-xl bg-muted/60 py-1 pl-3 pr-1 text-xs text-foreground">
              <Pin
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="min-w-0 flex-1 break-words py-2">
                {pinnedCues[currentExercise.exerciseId]}
              </p>
              <IconButton
                variant="ghost"
                aria-label="Unpin setup cue"
                icon={<PinOff className="size-3.5" aria-hidden="true" />}
                onClick={() => {
                  haptic("light");
                  savePinnedCue(currentExercise.exerciseId, "");
                  toast.success("Setup cue removed", {
                    id: "pinned-cue-removed",
                  });
                }}
              />
            </div>
          )}

          {/* Last session's note stays above the sets so settings ("Level 8,
            6.0 incline") are visible before lifting. */}
          {previousNotes[currentExIndex] && (
            <div className="text-sm text-muted-foreground">
              <p className="text-xs">
                Last note ·{" "}
                <InlineNumerals>
                  {formatDayMonthYear(
                    new Date(`${previousNotes[currentExIndex].date}T12:00:00`)
                  )}
                </InlineNumerals>
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words">
                {previousNotes[currentExIndex].text}
              </p>
              {!exerciseNotes[currentExIndex]?.trim() && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    haptic("light");
                    hasEnteredValues.current = true;
                    setExerciseNotes((prev) => ({
                      ...prev,
                      [currentExIndex]: previousNotes[currentExIndex].text,
                    }));
                    notesInputRef.current?.focus();
                  }}
                >
                  Use and edit note
                </Button>
              )}
            </div>
          )}

          {/* Hevy-style Set Table — the screen's one primary card. Every set
            is visible at once (Set | Previous | kg/lb | Reps | ✓), active
            row softly tinted, completed sets calm with green check & inline
            Best badge, plus live PR threshold preview right under the active
            row when dialed past all-time best. */}
          <Card
            key={`ex-table-${safeExIndex}`}
            padded={false}
            className={cn("@container overflow-hidden", exEnters)}
          >
            {(() => {
              const lastSets = previousSets[currentExIndex];
              const lastPerformance = currentExercise?.lastPerformance;
              const equipment = currentExercise
                ? getExerciseById(currentExercise.exerciseId)?.equipment
                : undefined;
              const isBWExercise = equipment === "Bodyweight";
              const isTimedExercise = currentExercise?.repUnit === "seconds";
              const emptyWeight = isBWExercise
                ? "BW"
                : needsLoad(equipment) && !isTimedExercise
                  ? "–"
                  : "0";
              const columns =
                "grid grid-cols-[44px_minmax(0,1.1fr)_minmax(0,1.25fr)_minmax(0,1fr)_44px] @max-[19em]:grid-cols-[44px_minmax(0,1.25fr)_minmax(0,1fr)_44px] items-center gap-x-[8px]";

              return (
                <>
                  <div
                    className={cn(
                      columns,
                      "px-3 pt-3 pb-1.5 text-sm text-muted-foreground short:pt-2 @max-[12em]:text-xs"
                    )}
                  >
                    <div className="w-max justify-self-center text-center">
                      Set
                    </div>
                    <div className="min-w-0 text-center @max-[19em]:hidden">
                      Previous
                    </div>
                    <div className="flex items-center justify-center">
                      {liftUnitLabel(liftUnit)}
                      {isBarbell && (
                        <IconButton
                          variant="ghost"
                          aria-label="Plate calculator"
                          icon={<Disc className="size-3.5" />}
                          onClick={() => {
                            haptic("light");
                            setShowPlates(true);
                          }}
                          className="-my-3 text-muted-foreground hover:text-foreground @max-[12em]:-mx-[10px]"
                        />
                      )}
                    </div>
                    <div className="text-center">
                      {isTimedExercise ? "Seconds" : "Reps"}
                    </div>
                    <div className="sr-only">Done</div>
                  </div>
                  {(() => {
                    const warmupIndices = currentSets
                      .map((s, idx) =>
                        asSetType(s.type) === "warmup" ? idx : -1
                      )
                      .filter((idx) => idx >= 0);
                    const allWarmupsDone =
                      warmupIndices.length >= 2 &&
                      warmupIndices.every(
                        (idx) => currentSets[idx]?.completed
                      ) &&
                      currentSets[currentSetIndex]?.type !== "warmup";
                    const warmupsCollapsed =
                      allWarmupsDone && !expandedWarmups[currentExIndex];
                    return (
                      <>
                        {allWarmupsDone && (
                          <div className="border-t border-border/40 px-[12px] py-0.5">
                            <Button
                              variant="ghost"
                              fullWidth
                              aria-expanded={!warmupsCollapsed}
                              onClick={() => {
                                haptic("light");
                                setExpandedWarmups((prev) => ({
                                  ...prev,
                                  [currentExIndex]: !prev[currentExIndex],
                                }));
                              }}
                              className="justify-between px-[4px] text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              <span className="inline-flex items-center gap-[6px]">
                                <Check
                                  className="size-3.5 text-muted-foreground"
                                  aria-hidden="true"
                                />
                                <span>
                                  <span className="font-mono tabular-nums">
                                    {warmupIndices.length}
                                  </span>{" "}
                                  warm-ups done
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1">
                                {warmupsCollapsed ? "Show" : "Hide"}
                                <ChevronDown
                                  className={cn(
                                    "size-3.5 motion-safe:transition-transform duration-150",
                                    !warmupsCollapsed && "rotate-180"
                                  )}
                                  aria-hidden="true"
                                />
                              </span>
                            </Button>
                          </div>
                        )}
                        {currentSets.map((set, setIdx) => {
                          const type = asSetType(set.type);
                          if (warmupsCollapsed && type === "warmup") {
                            return null;
                          }
                          const name = setName(currentSets, setIdx);
                          const isActive =
                            !set.completed && setIdx === currentSetIndex;
                          const prior =
                            type === "warmup"
                              ? undefined
                              : lastSets
                                ? lastSets[setOrdinal(currentSets, setIdx) - 1]
                                : (lastPerformance ?? undefined);
                          const priorLabel = previousLabel(
                            prior,
                            isTimedExercise,
                            isBWExercise,
                            liftUnit,
                            currentExercise?.exerciseId
                          );
                          const canFill = prior != null && priorLabel != null;
                          const isBest = [...prResults.values()].some(
                            (result) =>
                              result.kind === "best" &&
                              result.setKey === `${currentExIndex}:${setIdx}`
                          );
                          const rowPreview =
                            isActive && currentExercise
                              ? liveSetPRPreview({
                                  exerciseName: currentExercise.name,
                                  setType: set.type,
                                  repUnit: currentExercise.repUnit,
                                  weight: set.weight,
                                  reps: set.reps,
                                  completed: set.completed,
                                  prMap,
                                  sessionCounts,
                                })
                              : null;
                          return (
                            <div
                              key={setIdx}
                              data-set-row={setIdx}
                              data-set-active={isActive ? "true" : undefined}
                              className={
                                setIdx === 0
                                  ? "scroll-mt-12 scroll-mb-4"
                                  : "scroll-my-4"
                              }
                            >
                              {/* The set and the best it would be, tinted
                                once: the tint is see-through, so two parts
                                of it that met by a pixel drew a line between
                                them. Its effort stands under it, plain. */}
                              <div
                                className={cn(
                                  "transition-colors",
                                  isActive && "bg-lifting/10",
                                  set.completed &&
                                    correctedSet?.exIdx === currentExIndex &&
                                    correctedSet.setIdx === setIdx &&
                                    "bg-foreground/10"
                                )}
                              >
                                <div
                                  className={cn(
                                    columns,
                                    "px-3 py-1 short:py-0.5"
                                  )}
                                >
                                  <button
                                    type="button"
                                    aria-label={`${name}${
                                      type === "dropset" || type === "failure"
                                        ? `, ${lowerFirst(SET_TYPE_COPY[type].name)}`
                                        : ""
                                    }. Change set type`}
                                    aria-haspopup="dialog"
                                    onClick={() => {
                                      haptic("light");
                                      setTypeSheet(setIdx);
                                    }}
                                    className="mx-auto flex size-[44px] items-center justify-center rounded-xl transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-95"
                                  >
                                    <SetTypeChip
                                      type={type}
                                      label={setBadge(currentSets, setIdx)}
                                      className="h-[32px] w-auto min-w-[32px] bg-transparent px-1 text-base"
                                    />
                                  </button>
                                  {priorLabel === null ? (
                                    <span
                                      className="block text-center text-small text-muted-foreground @max-[19em]:hidden"
                                      aria-hidden="true"
                                    >
                                      —
                                    </span>
                                  ) : set.completed || !canFill ? (
                                    <span
                                      className={cn(
                                        "flex min-h-[44px] w-full items-center justify-center truncate text-center text-small font-mono tabular-nums text-muted-foreground",
                                        "@max-[19em]:col-span-2 @max-[19em]:col-start-2 @max-[19em]:row-start-2 @max-[19em]:min-h-[32px] @max-[19em]:justify-start @max-[19em]:text-left"
                                      )}
                                    >
                                      <span className="mr-1 hidden @max-[19em]:inline font-sans">
                                        Last
                                      </span>
                                      {priorLabel}
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      aria-label={`Last time ${priorLabel}. Use it for ${lowerFirst(name)}`}
                                      onClick={() => {
                                        if (!prior) return;
                                        haptic("select");
                                        if (currentSetIndex !== setIdx) {
                                          setCurrentSetIndex(setIdx);
                                        }
                                        if (
                                          !isTimedExercise &&
                                          (prior.weight > 0 ||
                                            (prior.weight === 0 &&
                                              currentExercise &&
                                              isBodyweightExerciseId(
                                                currentExercise.exerciseId
                                              )))
                                        ) {
                                          updateSetLog(
                                            currentExIndex,
                                            setIdx,
                                            "weight",
                                            prior.weight
                                          );
                                        }
                                        updateSetLog(
                                          currentExIndex,
                                          setIdx,
                                          "reps",
                                          prior.reps
                                        );
                                      }}
                                      className={cn(
                                        "min-h-[44px] w-full truncate rounded-lg text-center text-small font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:opacity-70",
                                        "@max-[19em]:col-span-2 @max-[19em]:col-start-2 @max-[19em]:row-start-2 @max-[19em]:min-h-[32px] @max-[19em]:text-left",
                                        "text-muted-foreground"
                                      )}
                                    >
                                      <span className="mr-1 hidden @max-[19em]:inline font-sans">
                                        Last
                                      </span>
                                      {priorLabel}
                                    </button>
                                  )}
                                  <SetWeightInput
                                    weightKg={set.weight}
                                    unit={liftUnit}
                                    exerciseId={currentExercise.exerciseId}
                                    placeholder={
                                      set.weight === 0 ? emptyWeight : ""
                                    }
                                    aria-label={`${name} weight`}
                                    onFocus={() => {
                                      if (
                                        !set.completed &&
                                        currentSetIndex !== setIdx
                                      )
                                        setCurrentSetIndex(setIdx);
                                    }}
                                    onWeight={(kg) => {
                                      if (
                                        !set.completed &&
                                        currentSetIndex !== setIdx
                                      )
                                        setCurrentSetIndex(setIdx);
                                      updateSetLog(
                                        currentExIndex,
                                        setIdx,
                                        "weight",
                                        kg
                                      );
                                    }}
                                    disabled={set.completed}
                                    className={cn(
                                      isActive
                                        ? cn(FIELD_EDGE, "bg-muted")
                                        : "border border-transparent bg-transparent",
                                      "min-h-[44px] w-full min-w-0 rounded-xl px-1 text-center text-lg font-semibold font-figure tabular-nums text-foreground placeholder:text-muted-foreground disabled:bg-transparent disabled:opacity-100! disabled:[-webkit-text-fill-color:currentColor] disabled:border-transparent"
                                    )}
                                  />
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    value={
                                      set.reps ||
                                      (set.completed || set.noReps ? 0 : "")
                                    }
                                    aria-label={`${name} ${
                                      isTimedExercise ? "seconds" : "reps"
                                    }`}
                                    onFocus={() => {
                                      if (
                                        !set.completed &&
                                        currentSetIndex !== setIdx
                                      )
                                        setCurrentSetIndex(setIdx);
                                    }}
                                    onChange={(e) => {
                                      if (
                                        !set.completed &&
                                        currentSetIndex !== setIdx
                                      )
                                        setCurrentSetIndex(setIdx);
                                      updateSetLog(
                                        currentExIndex,
                                        setIdx,
                                        "reps",
                                        Number(e.target.value) || 0,
                                        e.target.value
                                      );
                                    }}
                                    disabled={set.completed}
                                    className={cn(
                                      isActive
                                        ? cn(FIELD_EDGE, "bg-muted")
                                        : "border border-transparent bg-transparent",
                                      "min-h-[44px] w-full rounded-xl px-1 text-center text-lg font-semibold font-figure tabular-nums text-foreground disabled:bg-transparent disabled:opacity-100! disabled:[-webkit-text-fill-color:currentColor] disabled:border-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                    )}
                                  />
                                  <SetCheck
                                    key={`${currentExIndex}:${setIdx}`}
                                    completed={set.completed}
                                    completeLabel={`Mark ${lowerFirst(name)} complete`}
                                    editLabel={`Edit completed ${lowerFirst(name)}`}
                                    best={isBest}
                                    guideAnchor={
                                      setHelpRequest === 0 &&
                                      firstWorkout &&
                                      currentExIndex === 0 &&
                                      setIdx === currentSetIndex
                                        ? "first-set"
                                        : undefined
                                    }
                                    onComplete={() => {
                                      stopRest();
                                      void completeSet(setIdx);
                                    }}
                                    onEdit={() => {
                                      haptic("light");
                                      setEditingSet({
                                        exerciseKey: rowKey(
                                          currentExercise,
                                          currentExIndex
                                        ),
                                        exIdx: currentExIndex,
                                        setIdx,
                                      });
                                    }}
                                  />
                                </div>
                                {isActive && currentExercise && (
                                  <div
                                    className={cn(rowPreview && "px-3 pb-2")}
                                  >
                                    <LivePRPreviewPill
                                      setKey={`${currentExIndex}:${setIdx}`}
                                      exerciseId={currentExercise.exerciseId}
                                      preview={rowPreview}
                                    />
                                  </div>
                                )}
                              </div>
                              {showRPE &&
                                !set.completed &&
                                set.type !== "warmup" && (
                                  <div
                                    data-rpe-row
                                    className="space-y-1 border-t border-border/30 bg-muted/30 px-3 py-1.5"
                                  >
                                    <SegmentedControl
                                      ariaLabel={`RPE for ${lowerFirst(name)}`}
                                      value={set.rpe ?? null}
                                      layout="wrap"
                                      options={RPE_OPTIONS.map((rpe) => ({
                                        value: rpe,
                                        label: rpe,
                                      }))}
                                      onChange={(rpe) => {
                                        haptic("select");
                                        updateSetRPE(
                                          currentExIndex,
                                          setIdx,
                                          rpe
                                        );
                                      }}
                                      className="grid grid-cols-5 gap-1 @max-[14rem]:grid-cols-3 [&_button]:min-w-[44px] [&_button]:px-1 [&_button]:text-xs [&_button]:font-mono [&_button]:tabular-nums"
                                    />
                                    {typeof set.rpe === "number" && (
                                      <div className="flex flex-wrap items-center justify-between gap-x-2">
                                        <span className="pl-1 text-xs text-muted-foreground">
                                          <span className="font-mono tabular-nums">
                                            {set.rpe}
                                          </span>{" "}
                                          · {rpeReserveWords(set.rpe)}
                                        </span>{" "}
                                        <Button
                                          variant="ghost"
                                          className="px-2 text-xs text-muted-foreground"
                                          aria-label={`Clear RPE for ${lowerFirst(name)}`}
                                          onClick={(event) => {
                                            haptic("soft");
                                            event.currentTarget
                                              .closest("[data-rpe-row]")
                                              ?.querySelector<HTMLButtonElement>(
                                                '[role="radio"]'
                                              )
                                              ?.focus();
                                            updateSetRPE(
                                              currentExIndex,
                                              setIdx,
                                              undefined
                                            );
                                          }}
                                        >
                                          Clear
                                        </Button>
                                      </div>
                                    )}
                                  </div>
                                )}
                            </div>
                          );
                        })}
                      </>
                    );
                  })()}
                </>
              );
            })()}

            {/* What this exercise can change, three of one shape. */}
            <div className="flex flex-wrap gap-2 px-3 pb-3 pt-2">
              <Button
                variant="secondary"
                className={cn(
                  "flex-1 whitespace-nowrap px-3 text-sm",
                  SECONDARY_ON_CARD_EDGE
                )}
                leftIcon={<Plus className="size-4" aria-hidden="true" />}
                onClick={() => {
                  haptic("light");
                  addSet(currentExIndex);
                }}
              >
                Add set
              </Button>
              {currentExercise && (
                <Button
                  variant="secondary"
                  className={cn(
                    "flex-1 whitespace-nowrap px-3 text-sm",
                    SECONDARY_ON_CARD_EDGE
                  )}
                  aria-label={`Rest timer for ${currentExercise.name}: ${formatClock(displayedRestSec)}`}
                  onClick={() => {
                    haptic("light");
                    setRestSheetOpen(true);
                  }}
                >
                  <span>
                    Rest{" "}
                    <span className="font-mono tabular-nums">
                      {formatClock(displayedRestSec)}
                    </span>
                  </span>
                </Button>
              )}
              <Button
                variant="secondary"
                aria-pressed={showRPE}
                aria-label="Effort (RPE)"
                className={cn(
                  "flex-1 whitespace-nowrap px-3 text-sm",
                  SECONDARY_ON_CARD_EDGE
                )}
                onClick={() => {
                  haptic("select");
                  setShowRPE(!showRPE);
                }}
              >
                Effort
              </Button>
            </div>
          </Card>

          {/* Why today's load is what it is, and the plates for the set in
            hand. */}
          {currentExercise && (
            <div className="-mt-1 space-y-1 px-1 text-sm text-muted-foreground">
              <LoweredLine exercise={currentExercise} />
              <StretchedLine exercise={currentExercise} />
              {plateLoad && <p>{platesLine(plateLoad, liftUnit)}</p>}
            </div>
          )}

          {/* Today's note, with one-tap pin as permanent setup cue. */}
          <div className="flex items-center gap-2">
            <input
              ref={notesInputRef}
              type="text"
              placeholder="Add a note for next time"
              aria-label="Exercise notes"
              value={exerciseNotes[currentExIndex] || ""}
              onChange={(e) => {
                hasEnteredValues.current = true;
                setExerciseNotes((prev) => ({
                  ...prev,
                  [currentExIndex]: e.target.value,
                }));
              }}
              className="ds-input min-h-11 min-w-0 flex-1 text-sm"
            />
            {currentExercise && exerciseNotes[currentExIndex]?.trim() && (
              <IconButton
                variant="ghost"
                aria-label="Pin note as permanent setup cue"
                title="Pin as permanent setup cue"
                icon={<Pin className="size-4" aria-hidden="true" />}
                onClick={() => {
                  const text = (exerciseNotes[currentExIndex] || "").trim();
                  if (!text) return;
                  haptic("light");
                  savePinnedCue(currentExercise.exerciseId, text);
                  setExerciseNotes((prev) => {
                    const next = { ...prev };
                    delete next[currentExIndex];
                    return next;
                  });
                  toast.success("Setup cue pinned for future sessions", {
                    id: "pinned-cue-saved",
                  });
                }}
              />
            )}
          </div>

          {/* Set type sheet: tap any row's badge to pick W / Working / Drop /
            Failure (or remove a removable extra set). */}
          {typeSheet !== null && currentSets[typeSheet] && (
            <BottomSheet
              open
              onOpenChange={(open) => {
                if (!open) setTypeSheet(null);
              }}
              title="Set type"
              description={setName(currentSets, typeSheet)}
              className="z-[70]"
              overlayClassName="z-[60]"
            >
              <div className="space-y-1 px-2 pb-4">
                {SET_TYPE_ORDER.map((type) => {
                  const selected =
                    asSetType(currentSets[typeSheet].type) === type;
                  const preview = currentSets.map((entry, i) =>
                    i === typeSheet ? { ...entry, type } : entry
                  );
                  return (
                    <button
                      type="button"
                      key={type}
                      aria-pressed={selected}
                      onClick={() => {
                        changeSetType(currentExIndex, typeSheet, type);
                        setTypeSheet(null);
                        haptic("select");
                      }}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        selected
                          ? optionTile(true, "card")
                          : "border border-transparent"
                      )}
                    >
                      <SetTypeChip
                        type={type}
                        label={setBadge(preview, typeSheet)}
                        className="mt-0.5"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-base font-semibold text-foreground">
                          {SET_TYPE_COPY[type].name}
                        </span>
                        <span className="block text-sm text-muted-foreground">
                          {SET_TYPE_COPY[type].detail}
                        </span>
                      </span>
                      {selected && (
                        <Check
                          className="mt-1.5 size-5 shrink-0 text-primary-strong"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
                {extraSetIndex(currentExIndex) === typeSheet && (
                  <Button
                    variant="ghost"
                    fullWidth
                    leftIcon={<Trash2 className="size-5" />}
                    onClick={() => {
                      removeSet(currentExIndex, typeSheet);
                      setTypeSheet(null);
                      haptic("medium");
                    }}
                    className="justify-start gap-3 px-3 py-2.5 text-base font-semibold text-destructive-strong hover:bg-muted"
                  >
                    Remove set
                  </Button>
                )}
              </div>
            </BottomSheet>
          )}

          {/* Up next preview card */}
          {upNext && (
            <Card size="compact" tone="muted" className="space-y-2">
              <SectionLabel>Up next</SectionLabel>
              <ExerciseRowSummary exercise={upNext} thumbSize="sm" />
            </Card>
          )}

          {/* Add exercise for today */}
          <Button
            variant="secondary"
            fullWidth
            leftIcon={<Plus className="size-4" aria-hidden="true" />}
            onClick={openAddPicker}
          >
            Add exercise
          </Button>
        </div>

        {/* The rest, over the foot of the list and joined to the Log bar: one
          footer on the page's own ground, so no row shows between the two.
          Only the rest docks here; New best notices live non-blockingly in
          the top header bar so the set table stays clear. */}
        <div
          ref={setDock}
          data-workout-dock
          className="pointer-events-none relative z-10 flex max-h-full shrink-0 flex-col overflow-y-auto"
        >
          <AnimatePresence initial={false}>
            {rest && (
              <m.div
                key="rest"
                /* Up from behind the Log bar, and back down behind it. */
                initial={reduceMotion ? false : { y: "100%" }}
                animate={{ y: 0 }}
                exit={reduceMotion ? undefined : { y: "100%" }}
                transition={{ duration: DURATION_BASE, ease: EASE_DRAWER }}
                className="pointer-events-auto shrink-0 border-t border-border/50 bg-background"
              >
                {coach.offered && rest.id === 1 && (
                  <WorkoutCoachOffer
                    onAccept={() => {
                      haptic("light");
                      coach.accept();
                    }}
                    onDecline={() => {
                      haptic("light");
                      coach.decline();
                    }}
                  />
                )}
                <WorkoutRestTimer
                  key={rest.id}
                  startedAt={rest.startedAt}
                  initialTarget={rest.target}
                  pausedAt={rest.pausedAt}
                  onToggle={toggleRestPause}
                  onRestart={restartRest}
                  title={dayLabel ?? liftDayLine(sessionName)}
                  saved={savedSet}
                  expandOnStart={rest.expandOnStart}
                  onUndo={lastCompleted ? handleUndo : undefined}
                  onEdit={
                    lastCompleted
                      ? () =>
                          setEditingSet({
                            exerciseKey: rowKey(
                              day.exercises[lastCompleted.exIdx],
                              lastCompleted.exIdx
                            ),
                            exIdx: lastCompleted.exIdx,
                            setIdx: lastCompleted.setIdx,
                          })
                      : undefined
                  }
                  exerciseName={day.exercises[currentExIndex]?.name}
                  next={restNext}
                  onStop={stopRest}
                  onExtend={extendRest}
                  onAnnounce={announceRest}
                  coach={coach.rest}
                />
              </m.div>
            )}
          </AnimatePresence>
        </div>

        <RestAnnouncer ref={announcer} />

        {/* Manual rest trigger when Auto-start rest timer is off. */}
        {!rest && !autoRest && currentSets.some((st) => st.completed) && (
          <div className="mx-4 mb-3 mt-3 flex justify-center">
            <Button
              variant="secondary"
              leftIcon={<Timer className="size-4" aria-hidden="true" />}
              onClick={() => {
                haptic("light");
                const lastDone = [...currentSets]
                  .reverse()
                  .find((st) => st.completed);
                startRest(
                  day.exercises[currentExIndex],
                  lastDone?.type === "warmup"
                );
              }}
            >
              Start rest timer
            </Button>
          </div>
        )}

        {/* Primary thumb action bar: logs the active row (or advances /
          finishes), with inline Undo beside it for 4 s after logging. */}
        <div
          data-workout-bar
          /* The screen's own safe-area padding is the room under the button,
             so the bar adds only what is missing on a phone with a home
             button. Both together left 46px empty under it. */
          className={cn(
            "@container bg-background px-4 pb-[max(0.25rem,calc(0.75rem-var(--safe-bottom)))]",
            rest ? "pt-2" : "border-t border-border/50 pt-3 short:pt-2"
          )}
        >
          <div className="flex items-stretch gap-2">
            {lastCompleted && !rest && (
              <Button
                variant="secondary"
                aria-label="Undo last set"
                onClick={handleUndo}
                leftIcon={<RotateCcw className="size-4" aria-hidden="true" />}
                className={cn(
                  "shrink-0 px-3.5 text-sm font-semibold",
                  SECONDARY_ON_CARD_EDGE
                )}
              >
                {/* At the largest text on a narrow phone the arrow stands
                    alone, so Log keeps inside the screen. */}
                <span className="@max-[14em]:sr-only">Undo</span>
              </Button>
            )}
            {(() => {
              const allSetsComplete = isExerciseDone(currentSets);
              const next = nextIncompleteSet(setLogs, currentExIndex);
              if (allSetsComplete && !next) {
                return (
                  <Button
                    variant="neutral"
                    className="flex-1 text-base"
                    fullWidth
                    disabled={
                      !setLogs.some((sets) =>
                        sets.some(
                          (set) => set.completed && set.type !== "warmup"
                        )
                      )
                    }
                    onClick={() => {
                      haptic("medium");
                      completeSession(setLogs);
                    }}
                    leftIcon={<Trophy className="size-4" aria-hidden="true" />}
                  >
                    Finish workout
                  </Button>
                );
              }
              if (allSetsComplete) {
                return (
                  <Button
                    variant="neutral"
                    className="flex-1 text-base"
                    fullWidth
                    onClick={() => {
                      if (next) {
                        clearNewBest();
                        haptic("select");
                        setCurrentExIndex(next.exerciseIndex);
                        setCurrentSetIndex(next.setIndex);
                      }
                    }}
                    rightIcon={
                      <ArrowRight className="size-4" aria-hidden="true" />
                    }
                  >
                    Next exercise
                  </Button>
                );
              }
              const focusLoad =
                focusSet && nextSetLoad(focusSet, currentExercise, liftUnit);
              return (
                <Button
                  variant="neutral"
                  className="h-auto min-w-0 flex-1 py-2 text-base @max-[19em]:px-2 @max-[14em]:px-3 @max-[14em]:[&>span:has(>svg)]:hidden"
                  fullWidth
                  onClick={() => {
                    stopRest();
                    void completeSet();
                  }}
                  disabled={!focusOpen}
                  leftIcon={<Check className="size-4" aria-hidden="true" />}
                >
                  {focusSet ? (
                    <span className="text-balance">
                      {/* Whole on a 320px phone, where it broke at the
                          hyphen; larger text may still wrap it. */}
                      <span className="whitespace-nowrap @max-[14em]:whitespace-normal">
                        Log {focusType === "warmup" ? "warm-up" : "set"}{" "}
                        {setOrdinal(currentSets, currentSetIndex)}{" "}
                        {/* The dot stays on this line, so a load that
                            wraps under it never starts with one. */}
                        {focusLoad && (
                          <span className="opacity-75 @max-[14em]:sr-only">
                            ·
                          </span>
                        )}
                      </span>{" "}
                      {/* The row in hand shows the same weight and reps, so
                          at the largest text the button keeps to its verb. */}
                      {focusLoad && (
                        <span className="opacity-75 @max-[14em]:sr-only">
                          {focusLoad}
                        </span>
                      )}
                    </span>
                  ) : (
                    "Log set"
                  )}
                </Button>
              );
            })()}
          </div>
        </div>

        <ConfirmDialog
          open={askingJump}
          title={jumpQuestion?.warn.title ?? ""}
          description={jumpQuestion?.warn.message}
          confirmLabel={jumpQuestion?.warn.confirmLabel}
          cancelLabel="Change it"
          onCancel={() => {
            setAskingJump(false);
            if (jumpQuestion) {
              if (jumpQuestion.exIdx !== currentExIndex)
                setCurrentExIndex(jumpQuestion.exIdx);
              setCurrentSetIndex(jumpQuestion.setIdx);
            }
          }}
          onConfirm={() => {
            setAskingJump(false);
            if (jumpQuestion)
              void completeSet(jumpQuestion.setIdx, true, {
                exIdx: jumpQuestion.exIdx,
              });
          }}
        />

        <ConfirmDialog
          open={removing?.open ?? false}
          destructive
          title={`Remove ${removing?.name ?? ""}?`}
          description={
            removing?.sets === 1
              ? "The set you’ve done on it won’t be saved."
              : `The ${removing?.sets ?? 0} sets you’ve done on it won’t be saved.`
          }
          confirmLabel="Remove"
          cancelLabel="Keep it"
          onCancel={closeRemoving}
          onConfirm={() => removing && removeExercise(removing.index)}
        />

        {menuFor !== null && day.exercises[menuFor] && (
          <RevealBoundary
            onError={() => {
              setMenuFor(null);
              toast.error("Needs a connection to load this tool.");
            }}
          >
            <Suspense fallback={null}>
              <ExerciseMenuSheet
                open
                onClose={() => setMenuFor(null)}
                exerciseName={day.exercises[menuFor].name}
                onHowTo={
                  menuFor === safeExIndex
                    ? () => setShowFormGuide(true)
                    : undefined
                }
                onHelp={() => setSetHelpRequest((request) => request + 1)}
                nothingDone={
                  !(setLogs[menuFor] ?? []).some((set) => set.completed)
                }
                swappedFor={
                  swapAt(menuFor) ? plannedAt(menuFor)?.name : undefined
                }
                skipped={skippedRows[menuFor] !== undefined}
                // An exercise added today stands in for nothing: there is no
                // planned lift to swap it for.
                onSwap={
                  plannedAt(menuFor) ? () => setSwapFor(menuFor) : undefined
                }
                onSwapBack={() => {
                  const planned = plannedAt(menuFor);
                  if (planned) swapForToday(menuFor, planned.exerciseId);
                }}
                onSkip={() => skipExercise(menuFor)}
                session={{
                  exercises: day.exercises,
                  supersets: prescription.supersets,
                  index: menuFor,
                }}
                onSuperset={(withNext) => regroup(menuFor, withNext)}
                onUnskip={() => unskipExercise(menuFor)}
                onRemove={
                  isAddedToday(menuFor, initialDay.exercises.length)
                    ? () => {
                        // Its done sets go with it, so that is asked first,
                        // once the menu has gone.
                        const sets = doneSetsOf(menuFor);
                        if (sets === 0) removeExercise(menuFor);
                        else
                          setRemoving({
                            index: menuFor,
                            name: day.exercises[menuFor].name,
                            sets,
                            open: true,
                          });
                      }
                    : undefined
                }
              />
            </Suspense>
          </RevealBoundary>
        )}

        {swapFor !== null && day.exercises[swapFor] && (
          <RevealBoundary
            onError={() => {
              setSwapFor(null);
              toast.error("Needs a connection to load the exercise list.");
            }}
          >
            <Suspense fallback={null}>
              <ExercisePicker
                open
                headerTitle={`Swap ${day.exercises[swapFor].name} for today`}
                pickAction="Swap for today"
                currentExerciseId={day.exercises[swapFor].exerciseId}
                onSelect={(picked) => {
                  swapForToday(swapFor, picked.id);
                  setSwapFor(null);
                }}
                onClose={() => setSwapFor(null)}
              />
            </Suspense>
          </RevealBoundary>
        )}
        {addPicker}

        {showPlates && (
          <RevealBoundary
            onError={() => {
              setShowPlates(false);
              toast.error("Needs a connection to load the plate calculator.");
            }}
          >
            <Suspense fallback={null}>
              <PlateCalculatorSheet
                open
                onClose={() => setShowPlates(false)}
                weightKg={
                  currentSets[currentSetIndex]?.weight ||
                  currentSets.find((st) => st.weight > 0)?.weight ||
                  0
                }
                smallPlates={smallPlates}
                warmups={currentSets
                  .filter((set) => set.type === "warmup")
                  .map(({ weight, reps }) => ({ weight, reps }))}
                lastBar={lastBar}
                onLoaded={(bar) =>
                  setLoadedBars((bars) => ({ ...bars, [barKey]: bar }))
                }
                onApplyWeight={
                  focusOpen
                    ? (nextWeightKg) =>
                        updateSetLog(
                          currentExIndex,
                          currentSetIndex,
                          "weight",
                          nextWeightKg
                        )
                    : undefined
                }
              />
            </Suspense>
          </RevealBoundary>
        )}

        {restSheetOpen && currentExercise && (
          <RevealBoundary
            onError={() => {
              setRestSheetOpen(false);
              toast.error("Needs a connection to load rest settings.");
            }}
          >
            <Suspense fallback={null}>
              <ExerciseRestSheet
                open
                exerciseName={currentExercise.name}
                defaultSeconds={restSecondsFor(currentExercise, {
                  fixedRest,
                  sessionMinutes,
                })}
                overrideSeconds={
                  restOverrides[currentExercise.exerciseId] ?? null
                }
                warmupSeconds={
                  focusType === "warmup" ? displayedRestSec : undefined
                }
                onSelect={(seconds) =>
                  updateExerciseRest(currentExercise.exerciseId, seconds)
                }
                onClose={() => setRestSheetOpen(false)}
              />
            </Suspense>
          </RevealBoundary>
        )}

        {currentExercise?.name && (
          <ExerciseFormSheet
            exerciseName={currentExercise.name}
            open={showFormGuide}
            onOpenChange={setShowFormGuide}
            compactGuide
          />
        )}
      </div>
    </div>
  );
}
