import {
  ADDED_LIFT_REPS,
  addedLiftWeight,
  climbingLoadFor,
  lastLoadFor,
  type LastSetsMap,
} from "./carriedLoads";
import { tookOutCalfRaise, withCalfRaiseChoice } from "./calfRaise";
import { fetchLastSets } from "./savedLastSets";
import { addedLiftReps } from "./sessionAdd";
import { repairRunPrescriptions } from "./runPrescriptionRepair";
import {
  commitProgramTransition,
  commitProgramUpdate,
  type ProgramUpdater,
} from "./programTransition";
import { ProgrammeConflictError, sameStoredValue } from "./stateTransition";
import {
  raceWeekNeedsBuilding,
  runModeWithPlan,
  runWeekKeyOf,
  starterWeekNeedsBuilding,
  weekRolloverAnchor,
} from "./programMaintenance";
import {
  hasLightLegsBefore,
  relaidBeforeRace,
  withLegsBeforeRace,
} from "./beforeRace";
import { weekAsRaceSaid } from "./lateRace";
import { raceRestSkips } from "./raceRest";
import { racePlanStartedOn } from "./racePlanContinuation";
import {
  completionLandsOn,
  markDayDone,
  type ProgrammeCompletionContext,
} from "@/lib/workoutCompletion";
import {
  completeLift,
  liftSessionDay,
  liftWorkoutId,
} from "@/lib/liftCompletion";
import { liftPlanFacts } from "@/lib/liftWeekLabel";
import type { LiftMomentFacts } from "@/lib/postMoments";
import {
  applySessionProgression,
  toSessionProgression,
  type SessionPrescription,
} from "./sessionCompletion";
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useSyncExternalStore,
  useMemo,
} from "react";
import { captureError } from "@/lib/errorReporting";
import { doc, getDoc, getDocFromCache, onSnapshot } from "firebase/firestore";
import {
  queuedWritesVersion,
  subscribeQueuedWrites,
  workoutCompletionDayIdentity,
} from "@/lib/offlineQueue";
import { liftSessionVersion, subscribeLiftSession } from "./openLiftSession";
import { describeRejection, stripCallablePrefix } from "@/lib/callableErrors";
import { auth, db } from "@/lib/firebase";
import { useAuth, type UserProfile } from "@/lib/auth";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import type {
  BlockDurationWeeks,
  BlockPace,
  ManualCompletion,
  ManualMark,
  PrimaryGoal,
  ProgramState,
  ProgramSettings,
  ProgramExercise,
  RunPlan,
  ScheduledRunDay,
  ScheduledRunStatus,
} from "./programTypes";
import {
  represcribeWorkouts,
  withinRoleNumbers,
  withRoleNumbers,
} from "./represcribe";
import { withProgramSettings } from "./programSettings";
import { exerciseRole } from "./exerciseRole";
import { legacyToActiveBlock, type TrainingBlock } from "./trainingBlock";
import {
  DEFAULT_PROGRAM_SETTINGS,
  normalizeProgramState,
  transitionStatus,
} from "./programTypes";
import {
  finishStarterGoalPatch,
  resolveRecoveryExit,
} from "./runModeResolution";
import { starterWeekFrom } from "./starterWeek";
import { layoutRunWeek } from "./layoutRunWeek";
import { fetchRecentRuns, type RecentRuns } from "./fetchRecentLayoff";
import type { LayoffClass } from "./layoffDetection";
import { workoutDayPrecondition } from "./programCommandPrecondition";
import {
  readStoredRunSummary,
  storedRunClears,
  subscribeStoredRunClears,
} from "@/lib/runResumeStorage";
import { earlierWeeksRunOnPhone, liftUnderWay } from "./sessionsOnPhone";
import {
  migrateProgramState,
  backfillWeekScheduleIfMissing,
} from "./migrations";
import {
  generateProgram,
  advanceWeek,
  easeBackIn,
  resetToBaseSets,
  canStartNextWeek,
} from "./programEngine";
import { generateWeekPrescription, raceBlockWeek } from "./weekPrescription";
import { lastRaceWas, legsComingBack } from "./afterRace";
import { deloadWeekKey, easeWeekKey, isSnapshotOfWeek } from "./reductionWeek";
import {
  nextRunWeek,
  regenerateRacePlan,
  rollLiftWeeks,
  rebuiltFromToday,
  rebuiltOnReturn,
  RACE_LET_GO,
  rollRunWeeks,
} from "./weekRollover";
import { loadContextFrom, weightAfterExerciseSwap } from "./startingLoads";
import { planWeightOf } from "./fullLoad";
import { replacementLoads, standInLoads } from "./standInLoads";
import { showsRpeByDefault, toExperience } from "./experienceModel";
import { sessionMinutesFor } from "./sessionFit";
import { logger } from "@/lib/logger";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import { hasCurrentHealthConsent } from "@/lib/healthConsent";
import { keepingOffRecord, PAUSE_REFUSED } from "@/lib/runPause";
import {
  changedPause,
  pauseSavedAs,
  type RunPauseChange,
} from "./runPauseChange";
import { withWeekRepeated, type ReturnStage } from "./ladderChoice";
import { withReturnStage } from "./ladderReturn";

/** Per-set record from an active WorkoutSession run. */
export interface CompletedSetLog {
  weight: number;
  reps: number;
  completed: boolean;
  /** D2: how the set was performed. Captured in the session UI since the set
   *  tracker shipped, dropped at the write boundary until now. Optional at
   *  this boundary because the projection defaults an absent/unknown value to
   *  "working"; the real writer (`toCompletionSetLogs`) always supplies it. */
  type?: string;
  /** D2: Helms's 6–10 half-point scale, present only when the session
   *  surfaced the control. Interpret via the session-level `rpeProvenance` on
   *  the workout document — a novice's RPE is not the same instrument as an
   *  RPE-familiar advanced lifter's (Helms p73). */
  rpe?: number;
}

/**
 * Session data captured from the live WorkoutSession timer + set tracker.
 * When provided to completeWorkoutDay, the saved workout record reflects
 * actual execution (wall-clock duration, completed-only sets). When
 * absent, the save falls back to planned data with estimateLiftBurn's
 * built-in zero-duration fallback.
 */
export interface CompletedSessionData {
  /** Stable for the lifetime of one in-progress session and its retries.
   *  Drives the deterministic workout id so a retried Finish targets the
   *  SAME `users/{uid}/workouts/programme-<completionId>` doc instead of
   *  appending a second log. Persisted in the draft (useWorkoutDraft). */
  completionId: string;
  prescription?: SessionPrescription;
  programmeContext?: ProgrammeCompletionContext;
  /** Stable idempotency key for packet 18's program-command receipt. Carried
   *  from the draft so a retried/replayed completeWorkoutDay dispatch reuses
   *  the same receipt id. */
  completionCommandId: string;
  durationMinutes: number;
  setLogs: CompletedSetLog[][];
  /** PROGRAM-FLEX-01 / PROGRAM-ADAPT-01: set when the session ran
   *  reduced (a time-budgeted Express Session, or Easier today).
   *  Recorded on the PRIVATE workout doc (backward-compatible optional
   *  field) so history can distinguish a deliberately-reduced session
   *  from an abandoned full one. Deliberately NOT copied into the
   *  activity-feed payload below — the variant (and any recovery
   *  reason behind it) never crosses a social or analytics boundary. */
  sessionVariant?: "express45" | "express30" | "easier_today" | "time_budget";
  /**
   * Free-text notes the lifter typed against an exercise during the
   * session, keyed by its index in the day's exercise list.
   *
   * These were held in session state and written to the resume draft, so
   * they survived closing and reopening a session and were then dropped
   * on Finish — the one moment the user would expect them to be kept.
   * "Level 8, 6.0 incline" is exactly the setting they want back next
   * week, and the draft is deleted the moment the workout commits.
   *
   * Optional and additive on the workout doc; older documents simply have
   * no notes, and nothing derives a number from them.
   */
  exerciseNotes?: Record<number, string>;
  /** Lift3 — when the session STARTED (ms). The workout doc is dated by its
   *  start, not by the Finish tap: a session begun at 23:30 and finished at
   *  00:20 belongs to the day it began (streak, active day, PI window and
   *  Home's "today" burn all read `date`). Older drafts omit it → finish
   *  time, the pre-Lift3 behaviour. */
  startedAt?: number;
  /** Lift4 (14): a long or hard run finished in the 24 hours before the
   *  session started (`useHardRunBefore`). Recorded on the workout, and a
   *  leg miss counts half (Lift4 (7)). */
  afterHardRun?: boolean;
  /** What the workout screen knew for the session's post (Soc15): its new
   *  bests, the streak, whether it is the first session. The plan's week
   *  is added by the writer that holds the plan. Never saved on the
   *  workout. */
  moments?: LiftMomentFacts;
}
import {
  raceTrainingWeeks,
  weekendHoldsBackToBacks,
  type RaceTiming,
} from "./runPlanTiming";
import { plannedQualityRunDays } from "./runPlacement";
import type { RunTuning } from "./runScheduler";
import { localWeekKey, localDateString, addLocalDays } from "@/lib/dateHelpers";
import { getDeviceTimezone } from "@/lib/captureTimezone";
import { isInRecoveryOn } from "@/lib/runPlanResolver";
import { withLiftsAroundTodaysCarried } from "./carriedLifts";
import { carriedToMonday, carryUndone, lighterAfterCarry } from "./carriedRun";
import { cutCrowdedRuns, restoreCrowdedRuns } from "@/lib/crowdedWeek";
import { planDeloadWeek, type DeloadSwap } from "@/lib/planDeloadWeek";
import { CURRENT_PROGRAM_SCHEMA_VERSION } from "./programTypes";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import {
  getScheduledRunStatus,
  isScheduledRunEditable,
  plannedAgain,
} from "@/lib/scheduledRunStatus";
import { isScheduledRaceRunDay } from "@/lib/workoutTemplates";
import {
  canRescheduleRun,
  resolveRunMoveOptions,
  runDaysAfterMove,
  runMoveSourceSignature,
  type RunMovePrecondition,
} from "@/lib/runReschedule";
import { toast } from "@/lib/toast";
import { generateInstanceId, normalizeExercise } from "./programTypes";
import { enqueueCommand, isTransportFailure } from "./commandOutbox";
import { repUnitForExerciseId } from "./repUnits";
import { getExerciseById } from "@/lib/exercises";
import { sendProgramCommand } from "./programCommandClient";
import { profileShowsPatch } from "@/lib/profileRefresh";
import { resolveLiftUnit, type LiftUnit } from "@/lib/liftLoad";
import {
  APPLIED,
  FAILED,
  QUEUED,
  changeStands,
  declined,
  type PauseOutcome,
  type ProgramOutcome,
  type RealignOutcome,
} from "./programOutcome";

const PROGRAM_DOC = "current";

/** No read: no layoff, and no runs known. */
const NOTHING_READ: RecentRuns = { layoff: "none", runs: null };

interface RefreshRunScheduleOverrides {
  profileUpdates?: Partial<UserProfile>;
  /** Confirmed week schedule from the editor's apply path —
   *  threaded explicitly so a freshly-`updateProfile`'d schedule
   *  doesn't get overwritten by a stale `profile.weekSchedule`
   *  read from useAuth's closure. */
  weekSchedule?: ScheduleDay[];
  /** Confirmed weekly run target from the editor. Same staleness
   *  concern as `weekSchedule`. */
  weeklyRunDaysTarget?: number;
  /** Confirmed Pgm6 tuning knobs from the editor. Same staleness
   *  concern: RunPlanSettings saves runVolume/runDifficulty via
   *  updateProfile immediately before refreshing, and
   *  `runTuningFromProfile(profile)` here would read the closure's
   *  pre-save values. */
  tuning?: RunTuning;
}

/** "Couldn't add that." + the reason when there is one fit to show. With
 *  none, the plan is being re-read, and the toast says so. */
function rejectedToast(base: string, reason: string | null): void {
  toast.error(reason ? `${base} ${reason}` : `${base} Refreshing.`);
}

/** A change refused on a rule this phone can check itself, such as a race
 *  being completed by hand: said once, with the rule. */
function declineWithReason(base: string, reason: string): ProgramOutcome {
  rejectedToast(base, reason);
  return declined(reason);
}

/** What "next week" says when it opens a lighter week, naming which of a
 *  race's final weeks it is (Lift4 (10)). */
function lighterWeekStarted(
  state: Pick<
    ProgramState,
    "raceWeek" | "raceRun" | "runPlan" | "runDays" | "workouts"
  >
): string {
  const { raceWeek } = state;
  if (raceWeek === "taper" && state.workouts.some(legsComingBack))
    return "A lighter week before your race: fewer sets, and lighter leg lifts after your last one";
  if (raceWeek === "race")
    return "Race week: one short session, with nothing heavy for your legs";
  if (hasLightLegsBefore(state))
    return "A lighter week before your race: fewer sets, and light legs as it gets close";
  if (raceWeek === "taper")
    return "A lighter week before your race: fewer sets, at the same weights";
  if (raceWeek === "after")
    return lastRaceWas(state) === "run"
      ? "A lighter week after your race: fewer sets while you recover"
      : "A lighter week after your race day: fewer sets";
  return "A lighter week: fewer sets, at the same weights";
}

/** See `readiness` on the hook's return. */
export type ProgramReadiness = "pending" | "ready" | "failed";

/** A finish the week rollover must wait for: a programme session open on
 *  this device, a finished one still waiting to sync, or a session still
 *  on this phone (`sessionsOnPhone`): a run from an earlier week, unsaved,
 *  or a lift from the plan's week the app was closed partway through. */
function finishOutstanding(
  uid: string | undefined,
  todayKey: string,
  programState: ProgramState
): boolean {
  return (
    liftUnderWay(uid, programState) ||
    (!!uid && earlierWeeksRunOnPhone(uid, todayKey))
  );
}

/** Why a planned run can't move while the run on this phone may be the one
 *  that fills it, or null when it can. A run waiting for review is saved or
 *  discarded; one under way is finished first. */
function moveHeldByStoredRun(
  uid: string,
  runDayId: string | undefined
): string | null {
  const stored = readStoredRunSummary(uid);
  if (!stored) return null;
  const storedDayId = stored.config.planMetadata?.scheduledRunId;
  if (storedDayId && storedDayId !== runDayId) return null;
  return stored.phase === "finished"
    ? "Save or discard your last run before moving this one."
    : "Finish or discard the active run before moving it.";
}

export function useProgram() {
  const { user, profile, updateProfile, refreshProfile } = useAuth();
  const [programState, setProgramState] = useState<ProgramState | null>(null);
  /**
   * Today, as the app sees it: it moves on while the app is open, and when
   * a phone brings the app back (`useLocalDateKey`). The week rollovers and
   * the race's rest days re-run on it, so a resumed app reaches the new
   * week without a reload. On iOS the app is resumed far more often than it
   * is started.
   */
  const today = useLocalDateKey();
  /**
   * Run15 — how long the runner has been away, resolved once per day and
   * consumed by every race-plan regen below.
   *
   * Held as state for what is shown (the fell-behind sheet's copy, the
   * weeks ahead), seeded "none". A rebuild never plans from the seed: the
   * rollover and the load wait for today's read (RUN-EV-03), and every
   * rebuild a person asks for awaits `resolveLayoff`, the same read. Even
   * a fresh block's first week depends on it: a returner's has no strides.
   * A rebuild from the seed was not put right by the next one: it carries
   * this week's key, so nothing rebuilds the week until it ends, and a
   * returner who tapped Realign before the read landed ran a full build
   * week on legs that had been away. A failed read still settles as
   * "none" (`fetchRecentLayoff`), the safe direction: the opposite would
   * drop a trained runner into a re-entry week on a bad connection.
   *
   * Stored WITH the uid it was read for, and matched rather than reset on
   * change. On an account switch the effect refires, but the old value would
   * still be readable until the new read lands — long enough for a
   * regeneration to hand user B user A's layoff. Pairing the two makes that
   * structurally impossible instead of merely unlikely, which is the shape
   * CLAUDE.md's account-switch rule asks for.
   */
  const [layoffRead, setLayoffRead] = useState<{
    uid: string | null;
    /** The day it was read for: a week's rollover waits for that day's. */
    day: string | null;
    cls: LayoffClass;
    /** The recent runs the read found (`fetchRecentRuns`): a starter week
     *  is weighed by their days, and a running starting point climbs from
     *  what they say was done. Null when they could not be read. */
    runs: RecentRuns["runs"];
    /** `storedRunClears()` when it was read: a read taken while a run was
     *  still on the phone, unsaved, does not count for the rollover once
     *  the run has gone (`earlierWeeksRunOnPhone`). */
    clears: number;
  }>({ uid: null, day: null, cls: "none", runs: null, clears: 0 });
  const recentLayoff: LayoffClass =
    layoffRead.uid && layoffRead.uid === user?.uid ? layoffRead.cls : "none";
  const recentRuns =
    layoffRead.uid && layoffRead.uid === user?.uid ? layoffRead.runs : null;
  /**
   * One read per account and day, shared: the effect below holds its
   * answer, and a rebuild that starts before it lands waits on the same
   * read rather than making a second. Read again once a run stored on this
   * phone has gone (saved, it is a run the last read did not have), and
   * after a read that failed: kept, it refused every "Better" until the
   * next day, under words that said to try again.
   */
  const recentRunReads = useRef(new Map<string, Promise<RecentRuns>>());
  const recentRunsFor = useCallback((uid: string, day: string) => {
    const key = `${uid}|${day}|${storedRunClears()}`;
    let read = recentRunReads.current.get(key);
    if (!read) {
      const reads = recentRunReads.current;
      const asked = fetchRecentRuns(uid, day);
      read = asked;
      reads.set(key, asked);
      void asked.then(({ runs }) => {
        if (!runs && reads.get(key) === asked) reads.delete(key);
      });
    }
    return read;
  }, []);
  /** The layoff a rebuild is planned from: today's, for this account,
   *  waited for when it has not landed. */
  const resolveLayoff = useCallback((): Promise<RecentRuns> => {
    const signedIn = user?.uid;
    return signedIn
      ? recentRunsFor(signedIn, localDateString())
      : Promise.resolve(NOTHING_READ);
  }, [user?.uid, recentRunsFor]);
  const [loading, setLoading] = useState(true);
  /**
   * The mirror's gate — deliberately NOT `loading`.
   *
   * `loading` is a UI state, and it is false in two states the mirror
   * must not subscribe in: after the load effect's early return while the
   * profile is still hydrating, and across a profile change while the
   * loader re-reads. Gated on `loading`, the mirror subscribed in the
   * first of those and handed the effects the RAW server document before
   * the loader had migrated it. On a pre-Monday document that is a
   * Sunday-keyed anchor beside a Monday-keyed today, so the lift rollover
   * read it as last week, advanced the week and wrote it — and the
   * loader's migration commit then conflicted and gave up, leaving the
   * document at the old schema with a week it never had.
   * `mondayWeekMigration.auth.spec.ts` lost that race about half the
   * time in CI and most of the time locally.
   *
   * True only once the loader has read the document for this user and
   * committed whatever migration it needed; false again the moment a
   * fresh load starts. The mirror subscribes and unsubscribes with it.
   */
  const [mirrorReady, setMirrorReady] = useState(false);
  /** The load failed for this account: `mirrorReady` will not come. */
  const [loadFailed, setLoadFailed] = useState(false);
  const [viewingHistoryIndex, setViewingHistoryIndex] = useState<number | null>(
    null
  );

  // Load program from Firestore (with backward-compat normalize)
  useEffect(() => {
    let cancelled = false;
    const loadProgram = async () => {
      setMirrorReady(false);
      setLoadFailed(false);
      if (!user || !profile) {
        setProgramState(null);
        setLoading(false);
        return;
      }

      // PR-0b-i: weekSchedule backfill on read. Self-heals legacy
      // profiles where weekSchedule is absent / wrong-length /
      // duplicated-day / corrupted-type. The patch persists via
      // updateProfile so subsequent reads (and the V2 writer
      // paths below, which read `profile.weekSchedule` directly
      // for run-day generation) see the repaired value.
      // backfillWeekScheduleIfMissing returns null when the
      // schedule is already valid, so this is a no-op on
      // the warm path.
      //
      // throwOnError so we own failure handling — without it, a
      // rules rejection (e.g. a new UserProfile field not yet in
      // allowedUserFields) would fire the generic "Couldn't save
      // your settings" toast on every Programme page load.
      // Migrations should be silent: log + move on, retry next
      // load. The user still gets the page, just with a stale
      // weekSchedule until the rules catch up.
      const profilePatch = backfillWeekScheduleIfMissing(profile);
      if (profilePatch) {
        try {
          await updateProfile(profilePatch, { throwOnError: true });
        } catch (e) {
          logger.warn(
            "[useProgram] weekSchedule backfill failed; continuing with stale shape",
            e
          );
        }
      }

      const ref = doc(db, "users", user.uid, "programState", PROGRAM_DOC);

      // Cache-first paint. Firestore persistence is enabled (firebase.ts),
      // but a plain getDoc is server-first when online — it only falls back
      // to IndexedDB when offline. So on every cold open a returning user
      // waits a full network round-trip even though a fresh copy is already
      // cached locally. Read that cached copy first and paint it immediately
      // while the authoritative server read below runs and reconciles.
      //
      // Safe by construction: normalize/migrate are pure (no writes), the
      // whole block is wrapped so a cache miss (first-ever load, eviction,
      // or persistence unavailable) just falls through to the server read
      // exactly as before, and the server path below remains the sole writer
      // and source of truth — it overwrites this paint within the same load.
      // `cancelled` guards against a superseded run (e.g. account switch)
      // flashing stale cached state after the effect re-ran.
      try {
        const cachedSnap = await getDocFromCache(ref);
        if (!cancelled && cachedSnap.exists()) {
          const cachedNorm = normalizeProgramState(
            cachedSnap.data() as ProgramState,
            { primaryGoal: profile.primaryGoal }
          );
          setProgramState(migrateProgramState(cachedNorm, localWeekKey()));
          setLoading(false);
        }
      } catch {
        // Cache miss / persistence unavailable — fall through to the
        // server read. No regression: this is the pre-cache-first path.
      }

      const snap = await getDoc(ref);

      if (snap.exists()) {
        const raw = snap.data() as ProgramState;
        let next = migrateProgramState(
          normalizeProgramState(raw, {
            primaryGoal: profile.primaryGoal,
          }),
          localWeekKey()
        );
        const today = localDateString();
        const thisWeek = localWeekKey();
        const weekSchedule = profile.weekSchedule ?? [];
        const runTarget = getWeeklyRunTarget(profile) || 3;
        if (starterWeekNeedsBuilding(next, profile)) {
          // A starter goal just begun: its first week, from today, at the
          // first stage. Its later weeks are the rollover's.
          next = {
            ...next,
            ...starterWeekFrom({ weekSchedule, stage: 1, today }),
          };
        } else if (
          profile.raceGoal &&
          // Earlier weeks belong to auto-rollover, which archives their
          // history. Only this week's runs are built here, inline with load,
          // so a second effect cannot race the rollover writer, or next
          // week's when none of this week's run days is left (Run19,
          // `raceWeekFromToday`).
          raceWeekNeedsBuilding(next, profile, today)
        ) {
          // A cold load must use the same returning-runner evidence as rollover.
          const read = await recentRunsFor(user.uid, today);
          if (cancelled || auth.currentUser?.uid !== user.uid) return;
          const runs = regenerateRacePlan({
            record: next,
            recentLayoff: read.layoff,
            recentRuns: read.runs,
            profile,
            raceGoal: profile.raceGoal,
            weekSchedule,
            weeklyRunDays: runTarget,
            currentDate: today,
            weekStart: thisWeek,
            // Run19: no run before today; the week's own days stay.
            plannedFrom: today,
            carry: next.runPlan
              ? {
                  currentWeek: next.runPlan.currentWeek,
                  totalWeeks: next.runPlan.totalWeeks,
                  leadInWeek: next.runPlan.leadInWeek,
                  blockInputs: next.runPlan.blockInputs,
                  shortBase: next.runPlan.shortBase,
                  startedOn: racePlanStartedOn(next.runPlan, today),
                  completedRaces: next.runPlan.completedRaces,
                }
              : undefined,
            prior: next.runDays
              ? {
                  runDays: next.runDays,
                  manualCompletions: next.manualCompletions,
                }
              : undefined,
          });
          next = {
            ...next,
            runDays: runs.runDays,
            runPlan: runs.runPlan,
            ...(runs.manualCompletions
              ? { manualCompletions: runs.manualCompletions }
              : {}),
          };
        }
        next = repairRunPrescriptions(next, profile, today);
        if (cancelled || auth.currentUser?.uid !== user.uid) return;
        if (!sameStoredValue(next, raw)) {
          try {
            next = await commitProgramTransition(db, user.uid, raw, next);
          } catch (error) {
            if (!(error instanceof ProgrammeConflictError)) throw error;
            // A user action won the race. Paint that state; never retry an old
            // migration or generation over it.
            const latest = await getDoc(ref);
            if (!latest.exists()) return;
            // Raw, not re-normalised: the winner's state IS the store, and
            // the base every later write commits against must equal it.
            next = latest.data() as ProgramState;
          }
        }
        if (!cancelled && auth.currentUser?.uid === user.uid)
          setProgramState(next);
      } else {
        const goal = profile.program?.goal ?? "recomp";
        const weeklyTarget = profile.weeklyWorkoutsTarget ?? 4;
        // Generate run schedule only for an active race plan or a starter
        // goal. PR-0b-ii: V2 writers. Free running gets no auto-assigned
        // runDays.
        let runDays: ScheduledRunDay[] | undefined;
        let runPlan: ProgramState["runPlan"];
        if (profile.runMode === "starter") {
          // A starter goal's first week, from today, at the first stage.
          ({ runDays, runPlan } = starterWeekFrom({
            weekSchedule: profile.weekSchedule ?? [],
            stage: 1,
            today: localDateString(),
          }));
        } else if (profile.runMode === "race_prep" && profile.raceGoal) {
          const weekSchedule = profile.weekSchedule ?? [];
          const runTarget = getWeeklyRunTarget(profile) || 3;
          const weekStart = localWeekKey();
          const today = localDateString();
          // A returner's first week has no strides, so even a first plan
          // waits for the read.
          const read = await recentRunsFor(user.uid, today);
          if (cancelled || auth.currentUser?.uid !== user.uid) return;
          ({ runDays, runPlan } = regenerateRacePlan({
            record: null,
            recentLayoff: read.layoff,
            recentRuns: read.runs,
            profile,
            raceGoal: profile.raceGoal,
            weekSchedule,
            weeklyRunDays: runTarget,
            currentDate: today,
            weekStart,
            // Run19: a plan made mid-week plans no run before today.
            plannedFrom: today,
          }));
        }

        // A lift the first plan builds starts from the person's last
        // session of it where there is one (owner, 29 November 2026): an
        // account that logged sessions before it had a plan started its
        // bench at 61% of what it lifted.
        const lastSets = await fetchLastSets(user.uid);
        if (cancelled || auth.currentUser?.uid !== user.uid) return;
        const unit = loadContextFrom(profile)?.unit ?? "kg";
        // Thread primaryGoal through so the procedural engine reps track
        // what the user asked for. Pre-W1a this call dropped primaryGoal
        // entirely and hypertrophy-rep defaults leaked into every goal.
        const { splitType, workouts } = generateProgram(
          weeklyTarget,
          undefined,
          profile.primaryGoal,
          loadContextFrom(profile),
          // Backlog #10 (M6): the week's SHAPE, so back-to-back days aren't
          // the two that load the same lower back. Read-only — this does not
          // date-pin lifts (ADR-0002).
          profile.weekSchedule,
          toExperience(profile.experience),
          sessionMinutesFor(profile.liftTimeBudgetMinutes),
          // Lift4 (11): the person's equipment and injuries, as a plan
          // built from settings honours them.
          {
            equipment: profile.equipment,
            injuries: profile.injuries,
            barbellAtHome: profile.barbellAtHome,
            pullUpBar: profile.pullUpBar,
            pullUps: profile.pullUps,
          },
          // Run27 (19): an ultra's back-to-back day, kept as the long
          // run's is.
          weekendHoldsBackToBacks(profile.runMode, profile.raceGoal),
          // The first week's real quality runs, so the lift order keeps
          // leg work off their eves where it can (Pgm9 STATUS).
          plannedQualityRunDays(runDays),
          lastSets
            ? (exercise, reps) => lastLoadFor(exercise, reps, lastSets, unit)
            : undefined
        );

        const initial: ProgramState = {
          goal,
          // Persist primaryGoal alongside the engine-derived workouts.
          // Loading already backfills via normalizeProgramState (see
          // line ~80) but the initial doc should write the field
          // explicitly so the persisted shape matches reads.
          ...(profile.primaryGoal !== undefined && {
            primaryGoal: profile.primaryGoal,
          }),
          // Lift4 (5): the session length the workouts were fitted to.
          sessionMinutes: sessionMinutesFor(profile.liftTimeBudgetMinutes),
          currentPhase: "base",
          weekNumber: 1,
          splitType,
          workouts,
          updatedAt: Date.now(),
          settings: DEFAULT_PROGRAM_SETTINGS,
          weekHistory: [],
          // PR-0b-ii: explicit schema version on initial creation so
          // PR-0b-i's shape-aware migration sees a current doc on
          // next read. Without this, the doc would migrate (no-op)
          // on every cold open until the next saveProgram.
          programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
          // The week it was built in, as a rebuild names it.
          liftWeekKey: localWeekKey(),
          ...(runDays !== undefined && { runDays }),
          ...(runPlan !== undefined && { runPlan }),
        };

        if (cancelled || auth.currentUser?.uid !== user.uid) return;
        try {
          const saved = await commitProgramTransition(
            db,
            user.uid,
            null,
            initial
          );
          if (!cancelled) setProgramState(saved);
        } catch (error) {
          if (!(error instanceof ProgrammeConflictError)) throw error;
          const latest = await getDoc(ref);
          if (!cancelled && latest.exists())
            setProgramState(
              migrateProgramState(
                normalizeProgramState(latest.data() as ProgramState),
                localWeekKey()
              )
            );
        }
      }

      if (!cancelled) setMirrorReady(true);
      setLoading(false);
    };

    loadProgram().catch((err) => {
      logger.error("Failed to load program:", err);
      if (!cancelled) setLoadFailed(true);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
    // updateProfile is intentionally omitted: it's a stable
    // function reference from useAuth's context and including it
    // would force a re-run on every render that recreates it.
    // The PR-0b-i profilePatch call uses updateProfile inside the
    // effect body — same call style as elsewhere in the file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, profile]);

  // The load effect above reads the document ONCE, and that read is the
  // `base` every user action commits against. Anything else moving the
  // document — the auto-rollover below, `onRunCreated`'s recovery entry,
  // the daily race sweep, a second device — left this client stale for as
  // long as the user stayed on the page, and the next overlapping action
  // failed `mergeChangedFields` with "Your programme changed while you
  // were editing." They were not editing. Pinned in
  // useProgramWriters.test.ts: one out-of-band change to `runDays`, and
  // the very next `realignRacePlan` must commit rather than be refused.
  //
  // Mirror server-acknowledged changes into `programState`. Deliberately a
  // MIRROR, not a second loader: the load effect stays the sole writer
  // (migration, regeneration, initial creation) and this never writes.
  // `fromCache` snapshots are skipped because the load effect owns the
  // cache-first paint, and `hasPendingWrites` ones because a local write
  // not yet acknowledged is not a state to build a base on. `mirrorReady`
  // gates the subscription so it cannot interleave with the load's own
  // migration commit — see its declaration for why `loading` could not;
  // `sameStoredValue` keeps a same-state echo from re-rendering.
  //
  // The snapshot is set RAW, not normalised — and that is load-bearing.
  // Every writer commits with `programState` as its `base`, and
  // `mergeChangedFields` refuses when a key it changes differs between
  // base and store. `normalizeProgramState` adds defaults the store need
  // not carry (`skipped: false` on a workout day, for one), so a
  // normalised mirror left base ≠ store on `workouts` and the very next
  // rollover conflicted, refetched, re-normalised, and conflicted again —
  // 442 times in one test. The loader can normalise because it COMMITS
  // the normalised form; a mirror cannot write, so it must hold exactly
  // what the store holds, which is also what `setProgramState(saved)`
  // after every write already does.
  //
  // What this alone does not close: a user action that starts while the
  // rollover's own transaction is in flight is a closure over the
  // pre-rollover state, so its proposal was computed from it. That half
  // is `saveProgram`'s updater form, which computes the proposal inside
  // the transaction from the live document.
  // `refetchProgramState` and both conflict paints hold this same
  // invariant by setting raw too.
  useEffect(() => {
    if (!user || !mirrorReady) return;
    const uid = user.uid;
    const ref = doc(db, "users", uid, "programState", PROGRAM_DOC);
    const unsubscribe = onSnapshot(
      ref,
      // A write it skipped as pending (another tab's, say) is confirmed by
      // a change to metadata alone, which Firestore delivers only to a
      // listener that asks for metadata changes; without it the mirror
      // kept the state from before that write until the next one.
      { includeMetadataChanges: true },
      (snap) => {
        if (auth.currentUser?.uid !== uid) return;
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        if (!snap.exists()) return;
        const next = snap.data() as ProgramState;
        setProgramState((prev) =>
          prev && sameStoredValue(prev, next) ? prev : next
        );
      },
      (err) => {
        logger.warn(
          "[useProgram] programme mirror failed; base may go stale until the next load",
          err
        );
      }
    );
    return unsubscribe;
  }, [user, mirrorReady]);

  // Save program to Firestore.
  //
  // Two forms. A plain state is a proposal built from the `programState`
  // the caller rendered, committed against it as the base, and refused
  // when the store has moved on a key it changes: the form for a plan
  // made from nothing. An updater is a proposal built INSIDE the
  // transaction from what the store holds now: the form for a user action
  // and for the week's rollovers. Each is computed from a copy that can be
  // a write behind the store by the time it commits: the rollover's own
  // transaction still in flight, a server trigger, a second device, an
  // app back from the background before its listener has caught up.
  // Committed plain, a user action was refused with "Your programme
  // changed while you were editing" for an edit the user never made, and
  // a rollover that left a key alone took the store's copy of it: last
  // week's sessions, finished elsewhere, came into the new week as done.
  // Computed live, each lands on top of the change.
  //
  // Resolves to the store's state afterwards, or null when the updater
  // declined and nothing was written — the caller decides what a decline
  // means for its own toast. `quiet` is for the saves nobody asked for
  // (the rollovers): a failure is logged, never shown.
  const saveProgram = useCallback(
    async (
      proposal: ProgramState | ProgramUpdater,
      profilePatch?: Partial<UserProfile>,
      options?: { quiet?: boolean }
    ): Promise<ProgramState | null> => {
      if (!user) throw new Error("Sign in again to save your programme.");
      try {
        const profileChange = profilePatch
          ? { base: profile ?? {}, patch: profilePatch }
          : undefined;
        const { state: saved, written } =
          typeof proposal === "function"
            ? await commitProgramUpdate(db, user.uid, proposal, profileChange)
            : {
                state: await commitProgramTransition(
                  db,
                  user.uid,
                  programState,
                  proposal,
                  profileChange
                ),
                written: true,
              };
        if (auth.currentUser?.uid === user.uid) setProgramState(saved);
        if (profilePatch && written) {
          try {
            // Until the read shows the patch: straight after the commit it
            // can still come from before it (`profileRefresh.ts`).
            await refreshProfile?.({
              until: (data) =>
                profileShowsPatch(
                  data,
                  profilePatch as Record<string, unknown>
                ),
            });
          } catch (error) {
            logger.warn("[Program] Saved; profile refresh failed", error);
            window.location.reload();
          }
        }
        return written ? saved : null;
      } catch (error) {
        logger.error("[Program] Save failed:", error);
        if (error instanceof ProgrammeConflictError) {
          const latest = await getDoc(
            doc(db, "users", user.uid, "programState", PROGRAM_DOC)
          ).catch(() => null);
          // Raw — see refetchProgramState. A normalised paint here is what
          // turned one refused rollover into an endless loop of them.
          if (auth.currentUser?.uid === user.uid && latest?.exists())
            setProgramState(latest.data() as ProgramState);
        }
        if (!options?.quiet)
          toast.error(
            error instanceof ProgrammeConflictError
              ? error.message
              : "Couldn’t save your changes. Try again."
          );
        throw error;
      }
    },
    [user, profile, programState, refreshProfile]
  );

  // A cached beginner schedule can arrive while the page stays open. Repair it from
  // the live transaction snapshot, never mutate the raw mirror/base.
  const repairAttempt = useRef<{ state: ProgramState; date: string } | null>(
    null
  );
  useEffect(() => {
    if (
      !mirrorReady ||
      !programState ||
      !profile ||
      (repairAttempt.current?.state === programState &&
        repairAttempt.current.date === today)
    )
      return;
    const repaired = repairRunPrescriptions(programState, profile, today);
    if (sameStoredValue(repaired, programState)) return;
    repairAttempt.current = { state: programState, date: today };
    // Quiet persistence updates state only after the awaited transaction, as
    // with the existing rollover effects below, never synchronously here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void saveProgram(
      (base) => {
        const next = repairRunPrescriptions(base, profile, today);
        return sameStoredValue(next, base) ? null : next;
      },
      undefined,
      { quiet: true }
    ).catch((error) => {
      logger.warn("[useProgram] run prescription repair deferred", error);
    });
  }, [mirrorReady, programState, profile, today, saveProgram]);

  /**
   * Re-read the authoritative programme document.
   *
   * Every command path needs this and for the same reason: the server may have
   * applied more than the client modelled, so re-deriving the result locally is
   * the tested-copy-vs-running-copy mistake. Extracted once three callers
   * wanted it — success, a rejected remove/add, and the deload command.
   *
   * Returns what it read (undefined when there was nothing to read). It is
   * NOT a way to see what a command just committed: the mirror below
   * listens to this document, so the read can answer from the mirror's
   * copy, which may still be the version before the command. A caller that
   * must act on the committed document waits for it (`awaitProgramState`).
   */
  const refetchProgramState = useCallback(async (): Promise<
    ProgramState | undefined
  > => {
    if (!user) return undefined;
    const ref = doc(db, "users", user.uid, "programState", PROGRAM_DOC);
    const snap = await getDoc(ref);
    if (!snap.exists()) return undefined;
    // RAW, for the same reason the mirror is raw: `programState` must be
    // byte-for-byte what the store holds, because it is the `base` every
    // writer commits against. A normalising refetch adds `skipped: false`
    // to a workout day the store does not carry, so the next write that
    // changes `workouts` after ANY applied command finds base ≠ store and
    // is refused. The loader is the one place that may
    // normalise, because it commits what it normalised.
    const raw = snap.data() as ProgramState;
    setProgramState(raw);
    return raw;
  }, [user]);

  /**
   * The programme document once it shows what a command just committed:
   * the first server-confirmed snapshot `committed` accepts, or undefined
   * if none arrives within `timeoutMs`.
   *
   * Watched, not read. `getDocFromServer` looks like the read for this and
   * is not: with the mirror listening to this same document, the SDK hands
   * a new server read the mirror's last snapshot (`eventManagerListen`
   * gives a listener its query's current view, and that view is not from
   * cache) without asking the server. Straight after the callable answers,
   * that view can still be the week before the command, because the
   * callable's reply and the listener's update race. An easier week that
   * had been saved said "Couldn't adjust the week. Try again." and kept
   * its sheet open (the run-coaching capture spec, 2026-11-01).
   */
  const awaitProgramState = useCallback(
    (
      committed: (state: ProgramState) => boolean,
      timeoutMs = 10_000
    ): Promise<ProgramState | undefined> =>
      new Promise((resolve) => {
        if (!user) {
          resolve(undefined);
          return;
        }
        const ref = doc(db, "users", user.uid, "programState", PROGRAM_DOC);
        let done = false;
        // Held in an object: the subscribe call can deliver, and finish,
        // before it has returned the function that ends it.
        const listener: { stop?: () => void } = {};
        const finish = (state: ProgramState | undefined) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          listener.stop?.();
          // RAW, as the refetch above and the mirror keep it.
          if (state) setProgramState(state);
          resolve(state);
        };
        const timer = setTimeout(() => finish(undefined), timeoutMs);
        listener.stop = onSnapshot(
          ref,
          { includeMetadataChanges: true },
          (snap) => {
            if (snap.metadata.fromCache || snap.metadata.hasPendingWrites)
              return;
            if (!snap.exists()) return;
            const state = snap.data() as ProgramState;
            if (committed(state)) finish(state);
          },
          () => finish(undefined)
        );
        if (done) listener.stop();
      }),
    [user]
  );

  /**
   * Run a programme command through the server boundary, optimistically.
   *
   * ── The seam the boundary migration needs (P6) ─────────────────────────
   *
   * There are 32 `saveProgram` call sites against one command-boundary
   * caller, and the reason is not neglect: a `setDoc` rides Firestore's
   * `persistentLocalCache` and replays offline, while a callable does not, and
   * a callable also costs a round trip where `setDoc` resolves from cache
   * instantly. Dragging an exercise and waiting 300ms for the list to settle
   * is a worse app.
   *
   * This closes both gaps at once. The optimistic transform applies locally
   * first, so the UI is as fast as it was; the command goes to the server,
   * which is the sole authority; a transport failure QUEUES the command
   * (`commandOutbox`) and keeps the optimistic state, because the command is
   * durable and will replay; and only a server REJECTION rolls back, because
   * that is the one case where the intent will never be applied.
   *
   * On success it refetches rather than trusting the local transform. The
   * server may have applied more than the client modelled — and re-deriving
   * the result locally is the tested-copy-vs-running-copy mistake.
   *
   * Returns what happened as a `ProgramOutcome`, not a boolean: callers
   * need to tell "declined" from "queued", and a `false` meaning both is the
   * shape that made the first version of this wrong. Writers hand the
   * outcome on, so the screen that asked can tell a refusal from a success.
   *
   * A refusal is handled HERE, whole: the state rolls back, the person is
   * told once (`declinedMessage` plus the server's reason, when it gave one
   * fit to show), and the plan is re-read, because a refusal usually means
   * this phone's copy is stale. Handled in one place, no writer can leave a
   * refused change to undo itself on screen without a word. Pass `null`
   * only for a writer that answers a refusal itself (the reorder writes
   * directly instead).
   */
  const runProgramCommand = useCallback(
    async (
      command: { kind: string; commandId: string } & Record<string, unknown>,
      optimistic: (state: ProgramState) => ProgramState,
      declinedMessage: string | null
    ): Promise<ProgramOutcome> => {
      if (!user || !programState) return FAILED;
      const before = programState;
      setProgramState(withCalfRaiseChoice(before, optimistic(before)));
      try {
        await sendProgramCommand(command, user.uid);
      } catch (err) {
        if (isTransportFailure(err)) {
          // Durable: it replays on reconnect, and the server dedupes on
          // commandId. Keeping the optimistic state is correct — the intent
          // stands, it just has not landed yet.
          if (!enqueueCommand(user.uid, command)) {
            setProgramState(before);
            toast.error("Couldn’t save that change on this device. Try again.");
            return FAILED;
          }
          logger.log(`[useProgram] ${command.kind} queued — offline`);
          return QUEUED;
        }
        // The server considered it and said no. This is the only case where
        // the user's change is genuinely not happening, so it is the only
        // case that rolls back.
        setProgramState(before);
        logger.error(`[useProgram] ${command.kind} rejected`, err);
        const reason = describeRejection(err);
        captureError(
          err instanceof Error ? err : new Error(String(err)),
          "error",
          {
            command: command.kind,
            code: String((err as { code?: unknown })?.code ?? ""),
            reason: reason ?? "",
          }
        );
        if (declinedMessage !== null) rejectedToast(declinedMessage, reason);
        try {
          await refetchProgramState();
        } catch (refetchError) {
          // The rollback above already shows the state before the change.
          logger.warn(
            `[useProgram] ${command.kind}: re-read after refusal failed`,
            refetchError
          );
        }
        return declined(reason);
      }
      await refetchProgramState();
      return APPLIED;
    },
    [user, programState, refetchProgramState]
  );

  /**
   * Refuse a change this phone can already see will not work: the day is
   * gone, or is no longer in a state that allows it (the screen was showing
   * an older copy of the plan). Said once, the plan re-read so the screen
   * catches up, and reported, so nothing announces it as done.
   */
  const declineStale = useCallback(
    async (message: string): Promise<ProgramOutcome> => {
      rejectedToast(message, null);
      try {
        await refetchProgramState();
      } catch (error) {
        logger.warn("[useProgram] re-read after a stale change failed", error);
      }
      return declined(null);
    },
    [refetchProgramState]
  );

  // PR-L L5 — the race-no-show transition (PR-D) and recovery-phase
  // exit (PR-E) effects used to live here as `useEffect`s that wrote
  // to programState. They moved to server-side Cloud Functions per
  // the PR-L plan so non-React clients (Apple Watch, future native)
  // reach the same state without per-client logic.
  //
  // The replacements are:
  //   - Race-no-show: `dailyRaceReconciliationSweep` (Pub/Sub, 04:00
  //     UTC daily). Reads programState + the race-date saved-runs
  //     bucket; writes `runDay.status: race_no_show` when the 3-day
  //     grace has passed and no real race-templated saved-run matched.
  //   - Recovery-exit: same scheduled function. Clears
  //     `runPlan.phase` + `recoveryEndDate` when today is past
  //     `recoveryEndDate + 7d`.
  //   - Recovery-entry: `onRunCreated` extension (`_maybeWriteRecoveryEntry
  //     ForRun`). Writes recovery state when a saved run is a strict
  //     race-day match.
  //
  // No client write path remains for these transitions. The hook is
  // now a pure Firestore reader + UI dispatcher for race-day state.
  // Latency trade-off: recovery hero pops in 3-10s vs <1s pre-L5
  // (next Cloud Function invocation); acceptable per the PR-L scope.

  // Both rollovers below wait while a finished session is still on its way
  // to the server, or one is open on this device: a finish lands only on the
  // week it was started in (`commitWorkoutCompletion`), so rolling first
  // drops its progression and leaves its day undone. They re-run when the
  // queue or the open session changes.
  const queuedWrites = useSyncExternalStore(
    subscribeQueuedWrites,
    queuedWritesVersion,
    queuedWritesVersion
  );
  const openSessions = useSyncExternalStore(
    subscribeLiftSession,
    liftSessionVersion,
    liftSessionVersion
  );
  // A run on this phone from an earlier week holds them too, until it is
  // saved or discarded (`earlierWeeksRunOnPhone`).
  const runClears = useSyncExternalStore(
    subscribeStoredRunClears,
    storedRunClears,
    storedRunClears
  );

  // PR-G: auto week-rollover effect. When the user opens the app
  // and the calendar week has advanced past the week their
  // runDays were generated for, automatically rotate forward to
  // catch up. The only writer of a week's runs moving on: the
  // user-tapped "Start next week" on the Lift tab moves the lifts
  // alone, and this holds them still when they are already in the
  // week it moves into (H21, `rollRunWeek`).
  //
  // Ordering: this effect is declared AFTER PR-D's auto-transition
  // and PR-E's recovery-exit so they run first. Without that
  // ordering, the rollover would archive a planned race-day
  // runDay into weekHistory BEFORE the auto-transition writes
  // `race_no_show` to it, losing the inferred state.
  //
  // Detection: `programState.runDays[0]?.weekKey` is the first day of
  // the week the runDays were last generated for. If that's
  // before `localWeekKey()`, the user is ≥1 week stale.
  //
  // The move itself is `rollRunWeeks` (weekRollover.ts), a pure function
  // a simulator can call too; this effect decides only when the app may
  // write it.
  //
  // Skips: freeform users (no runDays to rotate); users whose
  // runDays is empty (no signal to compare).
  useEffect(() => {
    if (!programState || !profile) return;
    // Not before the loader has read the document from the server and
    // committed what it changed. Until then `programState` can be the
    // cache-first paint, normalised from the cached copy, which the store
    // does not hold: a plan written by `completeOnboarding` has no
    // exercise instanceIds until the loader's first commit adds them. A
    // rollover built on that paint was refused on `workouts` ("Your
    // programme changed while you were editing"), in red, on a new
    // person's first Monday, and its retry from the refetched document
    // was refused again once the loader's commit landed.
    if (!mirrorReady) return;
    // A document the loader has not migrated yet is not one to roll: its
    // week keys are in the OLD vocabulary, and comparing them with today's
    // reads a week that has not passed as one that has. The loader owns
    // migration and commits it; the effect re-runs on the result.
    if (programState.programSchemaVersion !== CURRENT_PROGRAM_SCHEMA_VERSION)
      return;
    // Free running with a plan with no race date rolls as a plan (Run24 (3)).
    if (runModeWithPlan(profile, programState) === "freeform") return;
    // RUN-EV-03: the layoff classification is a REGENERATION DEPENDENCY.
    // The plan paints from the IndexedDB cache in ~ms while
    // fetchRecentLayoff needs the network, so pre-fix this effect rolled a
    // returning runner's stale week forward with recentLayoff "none" —
    // writing a full build week (quality + ramping long run) — and the
    // weekKey guard below then made the wrong week permanent for up to 7
    // days. Wait for the read to resolve for THIS uid (it never rejects —
    // every failure path settles as "none"), and re-run when it lands via
    // the layoffRead dep. Same pattern as the lift rollover's
    // wait-for-migration early-return.
    // And for TODAY's read: an app resumed on a later day still holds the
    // day it was opened on, and a runner who has been away since then would
    // roll into a full week on the old answer.
    // And for a read taken since the last run on this phone went: saved
    // after midnight, last week's run is in that one, not in the first.
    if (
      user &&
      (layoffRead.uid !== user.uid ||
        layoffRead.day !== today ||
        layoffRead.clears !== runClears)
    )
      return;
    if (finishOutstanding(user?.uid, today, programState)) return;

    const rollover = weekRolloverAnchor(programState, profile);
    if (rollover?.side !== "run") return;
    const runDayWeekKey = rollover.weekKey;

    const todayKeyG = localWeekKey();
    // Runs in this week already, the lifts can still be a week behind: a
    // week caught up after its last run day planned next week's runs, and
    // the lifts move into it on the Monday after (`rollRunWeeks`).
    const liftsBehind =
      !!programState.liftWeekKey && programState.liftWeekKey < todayKeyG;
    if (runDayWeekKey >= todayKeyG && !liftsBehind) {
      // A1, A2: a break this week was not built for: its runs again from
      // today.
      if (
        rebuiltOnReturn(programState, profile, today, recentLayoff, recentRuns)
      ) {
        logger.log("[return] rebuilt this week's runs from today");
        // As the rollover's own save, below.
        // eslint-disable-next-line react-hooks/set-state-in-effect -- see below
        saveProgram(
          (stored) =>
            rebuiltOnReturn(stored, profile, today, recentLayoff, recentRuns),
          undefined,
          { quiet: true }
        ).catch((err) => {
          logger.warn("[return] save failed", err);
        });
      }
      return;
    }

    // Moves up to MAX_ROLLOVER_WEEKS weeks without writing; the one
    // saveProgram below writes them all, and a plan further behind moves
    // again when this effect runs on the saved plan. Given the day, not
    // the week: the week reached plans no run before today.
    const {
      state: rolling,
      weeks,
      starterFinishedOn,
      isRaceLetGo,
    } = rollRunWeeks(programState, profile, today, recentLayoff, recentRuns);
    if (weeks === 0) return;

    logger.log(
      `[auto-rollover] advanced ${weeks} week${weeks > 1 ? "s" : ""} (from ${runDayWeekKey} to ${rolling.runDays?.[0]?.weekKey ?? "?"})`
    );

    // Said nothing on purpose (Lift4: silent by default). Train's week row
    // names the week, and a count of the calendar weeks caught up is not the
    // programme's: a week with no training holds the week number.
    //
    // Rolled again in the transaction, from the plan the store holds: this
    // copy can be behind it (see saveProgram), and a decline repaints from
    // the store, where the week has already moved.
    //
    // A starter goal finished in a week moved past goes back to free running
    // in the same write: the profile's goal is kept with its day
    // (`finishStarterGoalPatch`), so the plan and the run mode never
    // disagree. Declined, neither is written.
    //
    // saveProgram sets state only after its awaited write, never
    // synchronously: the rule counts any call that reaches a setter (and
    // reports the effect's first, above).
    saveProgram(
      (stored) => {
        const rolled = rollRunWeeks(
          stored,
          profile,
          today,
          recentLayoff,
          recentRuns
        );
        return rolled.weeks === 0 ? null : rolled.state;
      },
      starterFinishedOn
        ? finishStarterGoalPatch(
            profile.starterGoal ?? { startedOn: starterFinishedOn },
            starterFinishedOn
          )
        : // On the run and walk ladder as their race went by: the plan goes
          // on without it.
          isRaceLetGo
          ? RACE_LET_GO
          : undefined,
      { quiet: true }
    ).catch((err) => {
      logger.warn("[auto-rollover] save failed", err);
      // A finish refused over the profile: the profile held here is behind
      // the stored one, and the next pass would be refused the same way.
      // Read it again, so the next pass plans from what is stored.
      if (
        (starterFinishedOn || isRaceLetGo) &&
        err instanceof ProgrammeConflictError
      )
        void refreshProfile?.();
    });
  }, [
    programState,
    profile,
    refreshProfile,
    saveProgram,
    layoffRead,
    recentLayoff,
    recentRuns,
    user,
    mirrorReady,
    queuedWrites,
    openSessions,
    runClears,
    today,
  ]);

  /**
   * D1 — calendar week rollover for the LIFT side.
   *
   * The effect above only ever ran for users with a run plan: it returns early
   * on freeform and needs `runDays[0].weekKey` as its anchor. A pure lifter has
   * neither, so their only path to a new week was the manual button, which is
   * gated on EVERY day being completed-or-skipped. Miss one Friday, never tap
   * "skip", and the whole weekly tier stopped forever — no deload, no
   * adjustment rule, no mesocycle rotation. Per CLAUDE.md's
   * design-for-the-user-base rule that is the modal lifter, not an edge case,
   * and it made every acceptance criterion in the v8 lifting arc unmeasurable
   * in production.
   *
   * Deliberately a SEPARATE effect rather than a generalisation of the one
   * above. That one carries ordering constraints against PR-D's
   * auto-transition and PR-E's recovery exit, plus three race-plan branches;
   * folding a second anchor into it risks all of that to save a few lines. The
   * two are mutually exclusive by construction — this runs exactly when that
   * one bails — so they can never both write.
   *
   * Unattended days roll over as they stand and are archived into
   * `weekHistory` by `advanceWeek`. That is the same honest-record trade-off
   * the run side already made ("better than zombie planned entries lingering
   * in the current week"): the archive says what actually happened, so the
   * adherence-sensitive readers downstream are not fed a lie.
   */
  /* Resolve the layoff once the user is known, and again on each new day
     the app sees. Bounded one-shot read — see `fetchRecentLayoff` for why
     this is not a subscription. Race-prep only: a freeform runner has no
     plan for a layoff to reshape, so the read is not worth making for
     them. */
  // A plan with no race date is reshaped by a layoff too (Run24 (3)).
  // And a race left as not run is asked again until its week is over, on
  // free running too (`weekAsRaceSaid`).
  const readsLayoff =
    runModeWithPlan(profile, programState) !== "freeform" ||
    !!programState?.raceUnrun;
  useEffect(() => {
    if (!user?.uid) return;
    if (!readsLayoff) return;
    let cancelled = false;
    const uid = user.uid;
    const clears = runClears;
    void recentRunsFor(uid, today).then((read) => {
      if (!cancelled)
        setLayoffRead({
          uid,
          day: today,
          cls: read.layoff,
          runs: read.runs,
          clears,
        });
    });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, readsLayoff, today, recentRunsFor, runClears]);

  useEffect(() => {
    if (!programState || !profile) return;
    // Same waits as the run-side effect: never roll the cache-first paint
    // before the loader's server read, and never an unmigrated document.
    if (!mirrorReady) return;
    if (programState.programSchemaVersion !== CURRENT_PROGRAM_SCHEMA_VERSION)
      return;
    if (finishOutstanding(user?.uid, today, programState)) return;

    // The run-side effect acts on a "run" anchor and this one on a "lift"
    // anchor, so exactly one of the two can act on any given state. No
    // anchor means a pre-D1 document that `migrateProgramState` has not
    // repaired yet. Do nothing — seeding here would race the migration, and
    // treating absent as stale would roll a returning user forward by the
    // whole iteration cap on first open.
    const rollover = weekRolloverAnchor(programState, profile);
    if (rollover?.side !== "lift") return;
    const anchor = rollover.weekKey;

    const todayKey = localWeekKey();
    if (anchor >= todayKey) return;

    // Whether a race was run is read from today's runs (`raceNotRun`), so the
    // week after one waits for them, as the run side does. Free running reads
    // none: the server has marked a race it let go.
    if (
      programState.raceWeek === "race" &&
      readsLayoff &&
      user &&
      (layoffRead.uid !== user.uid ||
        layoffRead.day !== today ||
        layoffRead.clears !== runClears)
    )
      return;

    // As the run side: one write per MAX_ROLLOVER_WEEKS weeks at most.
    const { state: rolling, weeks } = rollLiftWeeks(
      programState,
      profile,
      todayKey,
      recentRuns
    );
    if (weeks === 0) return;

    logger.log(
      `[auto-rollover:lift] advanced ${weeks} week${weeks > 1 ? "s" : ""} (from ${anchor} to ${rolling.liftWeekKey ?? "?"})`
    );

    // As the run rollover above: silent, rolled again from the plan the
    // store holds, and saveProgram sets state after its await.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    saveProgram(
      (stored) => {
        const rolled = rollLiftWeeks(stored, profile, todayKey, recentRuns);
        return rolled.weeks === 0 ? null : rolled.state;
      },
      undefined,
      { quiet: true }
    ).catch((err) => {
      logger.warn("[auto-rollover:lift] save failed", err);
    });
  }, [
    programState,
    profile,
    saveProgram,
    mirrorReady,
    readsLayoff,
    layoffRead,
    recentRuns,
    user,
    queuedWrites,
    openSessions,
    runClears,
    today,
  ]);

  /* The week after a race whose answer changed since its lifts were laid
     (`weekAsRaceSaid`): a run of it saved late, from a watch that hadn't
     synced. The same waits as the rollovers above, today's runs included,
     and after them: a week still to roll over is theirs to move first. */
  useEffect(() => {
    if (!programState || !profile) return;
    if (!mirrorReady) return;
    if (programState.programSchemaVersion !== CURRENT_PROGRAM_SCHEMA_VERSION)
      return;
    if (!programState.raceUnrun && !programState.raceRun) return;
    if (
      user &&
      (layoffRead.uid !== user.uid ||
        layoffRead.day !== today ||
        layoffRead.clears !== runClears)
    )
      return;
    if (finishOutstanding(user?.uid, today, programState)) return;
    const rollover = weekRolloverAnchor(programState, profile);
    if (rollover && rollover.weekKey < localWeekKey()) return;
    const asSaid = (state: ProgramState) =>
      weekAsRaceSaid(state, recentRuns, today, profile.weekSchedule ?? []);
    if (!asSaid(programState)) return;
    // As the rollovers' own saves: state only after the awaited write.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    saveProgram(asSaid, undefined, { quiet: true }).catch((err) => {
      logger.warn("[late-race] save failed", err);
    });
  }, [
    programState,
    profile,
    saveProgram,
    mirrorReady,
    layoffRead,
    recentRuns,
    user,
    queuedWrites,
    openSessions,
    runClears,
    today,
  ]);

  /* The race's rest days (Lift4 (10)): from two days before a race, and on
     race day, a lift session not done yet is skipped (`raceRestSkips`), so
     race week's session is at least three days before the race. Through
     the same command as a skip the person makes, one session per run (the
     optimistic skip re-runs this for the next), and silently: Train's
     banner says why. Each session is tried once, so a refusal can't loop.
     The same waits as the rollovers above, and after them: a week still to
     roll over is theirs to move first. */
  const raceRestTried = useRef(new Set<string>());
  useEffect(() => {
    if (!programState || !profile) return;
    if (!mirrorReady) return;
    if (programState.programSchemaVersion !== CURRENT_PROGRAM_SCHEMA_VERSION)
      return;
    if (finishOutstanding(user?.uid, today, programState)) return;
    const rollover = weekRolloverAnchor(programState, profile);
    if (rollover && rollover.weekKey < localWeekKey()) return;
    for (const dayIndex of raceRestSkips(programState, localDateString())) {
      const precondition = workoutDayPrecondition(programState, dayIndex);
      if (!precondition) continue;
      const key = `${precondition.expectedWeekNumber}:${dayIndex}:${precondition.expectedDaySignature}`;
      if (raceRestTried.current.has(key)) continue;
      raceRestTried.current.add(key);
      void runProgramCommand(
        {
          kind: "skipWorkoutDay",
          commandId: generateInstanceId(),
          ...precondition,
        },
        (state) => ({
          ...state,
          workouts: state.workouts.map((d, i) =>
            i === dayIndex ? { ...d, skipped: true } : d
          ),
        }),
        null
      );
      return;
    }
  }, [
    programState,
    profile,
    mirrorReady,
    user,
    queuedWrites,
    openSessions,
    runClears,
    runProgramCommand,
    today,
  ]);

  /* The light legs before a race early in the week (batch 5): the days are
     counted from the day a session can be done on, so the week before race
     week is laid again each day it is opened (`relaidBeforeRace`), a session
     missed or not. Silent, and a write only where a weight changes. The same
     waits as above. */
  useEffect(() => {
    if (!programState || !profile || !mirrorReady) return;
    if (programState.programSchemaVersion !== CURRENT_PROGRAM_SCHEMA_VERSION)
      return;
    if (finishOutstanding(user?.uid, today, programState)) return;
    const relaid = (state: ProgramState) =>
      relaidBeforeRace(state, profile.weekSchedule, today);
    if (!relaid(programState)) return;
    // As the rollovers above: silent, laid again from the plan the store
    // holds, and saveProgram sets state after its await.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    saveProgram(
      (stored) => {
        const workouts = relaid(stored);
        return workouts ? { ...stored, workouts } : null;
      },
      undefined,
      { quiet: true }
    ).catch((err) => {
      logger.warn("[light legs before the race] save failed", err);
    });
  }, [
    programState,
    profile,
    saveProgram,
    mirrorReady,
    user,
    queuedWrites,
    openSessions,
    runClears,
    today,
  ]);

  // Mark a workout day as completed (does NOT auto-advance week)
  // Also writes to workouts collection so Home stats can see it.
  //
  // `sessionData` (optional) carries the wall-clock duration and per-set
  // completion state from an active WorkoutSession. When supplied, the saved
  // record reflects actual execution; otherwise we fall back to planned data
  // (every set assumed completed at `ex.lastAttemptedWeight || ex.weight`).
  const completeWorkoutDay = useCallback(
    async (dayIndex: number, sessionData: CompletedSessionData) => {
      // Fail CLOSED — returning silently here would let the session UI clear
      // its draft as if the workout persisted. The caller surfaces the throw.
      if (!programState || !user || auth.currentUser?.uid !== user.uid) {
        throw new Error(
          "Cannot complete a workout without an active programme and user."
        );
      }
      const day = programState.workouts[dayIndex];
      if (!day) {
        throw new Error("Cannot complete a programme day that does not exist.");
      }
      if (!sessionData?.completionId) {
        throw new Error("Workout completion is missing its idempotency key.");
      }

      const workoutId = liftWorkoutId("programme", sessionData.completionId);

      // The exercises the session ran: its prescription, or (a day marked
      // done without one) the day's, at the baseline this completion's
      // progression started from.
      const ran =
        sessionData.prescription?.exercises ??
        day.exercises.map((ex) =>
          ex.sessionProgression?.id === sessionData.completionId
            ? ex.sessionProgression.baseline
            : ex
        );

      const dayIdentity = workoutCompletionDayIdentity(day);
      const savedContext =
        sessionData.programmeContext ??
        (dayIdentity
          ? {
              weekNumber: programState.weekNumber,
              dayIndex,
              dayIdentity,
              trainingBlockId: programState.trainingBlock?.id,
              ...(programState.liftWeekKey
                ? { liftWeekKey: programState.liftWeekKey }
                : {}),
            }
          : undefined);
      const progression = toSessionProgression({
        ...sessionData,
        date: liftSessionDay(sessionData.startedAt),
      });
      const completionContext = savedContext
        ? { ...savedContext, ...(progression ? { progression } : {}) }
        : undefined;
      const matchesCurrentDay =
        !!completionContext &&
        completionContext.dayIndex === dayIndex &&
        completionLandsOn(programState, completionContext, workoutId);
      // The plan as the save's transaction leaves it: the session's
      // progression, then the day marked done.
      let committedState: ProgramState | null = matchesCurrentDay
        ? markDayDone(
            completionContext?.progression
              ? applySessionProgression(
                  programState,
                  dayIndex,
                  completionContext.progression
                )
              : programState,
            dayIndex,
            workoutId
          )
        : programState;

      // Soc15: the week of a plan with a set length that this lift
      // finished, for its post. Only for the day the plan has in hand: a
      // lift saved against a week that has moved on finishes none.
      const plan = matchesCurrentDay
        ? liftPlanFacts(
            programState,
            committedState,
            liftSessionDay(sessionData.startedAt)
          )
        : null;

      // ── CORE persistence boundary: the workout and the plan in one
      // transaction (`commitWorkoutCompletion`, through `completeLift`).
      // Pre-packet-15 the plan was saved and the workout written after it
      // inside a log-only catch, so a failed workout write left the day
      // done with no workout behind it. The id is deterministic
      // (programme-<completionId>), so a retried Finish writes the same
      // workout rather than a second one. A failure throws to the workout
      // screen, which keeps the session and says so.
      const { committed, ...receipt } = await completeLift({
        uid: user.uid,
        author: {
          displayName: profile?.displayName,
          photoURL: profile?.photoURL,
        },
        liftUnit: resolveLiftUnit(profile?.liftingWeightUnit),
        source: "programme",
        completionId: sessionData.completionId,
        startedAt: sessionData.startedAt,
        ran,
        setLogs: sessionData.setLogs,
        exerciseNotes: sessionData.exerciseNotes,
        supersets: sessionData.prescription?.supersets,
        planned: sessionData.prescription?.progressionBaseline,
        durationMinutes: sessionData.durationMinutes,
        bodyweightKg: profile?.weightKg ?? 0,
        title: day.dayName,
        notes: `${sessionData.prescription?.dayName ?? day.dayName} — Programme Week ${sessionData.programmeContext?.weekNumber ?? programState.weekNumber}`,
        extra: {
          sessionVariant: sessionData.sessionVariant,
          ...(sessionData.afterHardRun ? { afterHardRun: true } : {}),
          // D2: session-level provenance for any per-set RPE. Helms p139
          // keeps novices on %1RM rather than RPE for their first month,
          // and p73 claims accuracy only for lifters who are advanced AND
          // RPE-familiar AND near failure, so a later reader must be able
          // to tell whose number it holds. Once per session: it cannot
          // vary within one.
          rpeProvenance: {
            experience: profile?.experience,
            shownByDefault: showsRpeByDefault(
              toExperience(profile?.experience)
            ),
          },
        },
        completion: completionContext,
        moments: { ...sessionData.moments, plan },
      });
      if (receipt.syncStatus === "synced") committedState = committed ?? null;
      else
        void receipt.sync.then((status) => {
          if (status === "failed" && auth.currentUser?.uid === user.uid)
            void refetchProgramState();
        });
      // Optimistic while offline; the receipt carries the difference.
      if (auth.currentUser?.uid === user.uid) {
        if (committedState) setProgramState(committedState);
        else await refetchProgramState();
      }
      return receipt;
    },
    [programState, user, profile, refetchProgramState]
  );

  // Skip a workout day (no stats, no social post)
  const skipWorkoutDay = useCallback(
    async (dayIndex: number): Promise<ProgramOutcome> => {
      if (!programState || !user) return FAILED;
      // P6: through the boundary. Equivalent — the reducer sets the same one
      // flag on the same day.
      const skipPrecondition = workoutDayPrecondition(programState, dayIndex);
      if (!skipPrecondition) return declineStale("Couldn’t skip that session.");
      return runProgramCommand(
        {
          kind: "skipWorkoutDay",
          commandId: generateInstanceId(),
          ...skipPrecondition,
        },
        (state) => ({
          ...state,
          workouts: state.workouts.map((d, i) =>
            i === dayIndex ? { ...d, skipped: true } : d
          ),
        }),
        "Couldn’t skip that session."
      );
    },
    [programState, user, runProgramCommand, declineStale]
  );

  // Set a specific day as the next workout (override default progression),
  // or null to follow programme order again. PROGRAM-SESSION-ORDER-01: a
  // cursor change only — layout, loads, history and fatigue are untouched.
  // The writer accepts only an in-range, unfinished day; terminal or
  // malformed selections are refused, with the plan re-read (the derive-time
  // guard in Program.tsx already falls back, but a bad override must not
  // persist either).
  // `undefined` is stripped by the guarded write path, so a reset removes
  // the field rather than storing a stale value.
  const setNextWorkout = useCallback(
    async (dayIndex: number | null): Promise<ProgramOutcome> => {
      if (!programState) return FAILED;
      // P6: BOTH branches go through the boundary. The clear needed its own
      // kind — `setNextWorkout`'s `dayIndex` is part of the day precondition,
      // so it cannot express "no day" — and adding it is what let this migrate
      // whole rather than leaving set and reset on two write paths.
      if (dayIndex === null) {
        if (programState.nextWorkoutOverride == null) return APPLIED;
        return runProgramCommand(
          { kind: "clearNextWorkout", commandId: generateInstanceId() },
          (state) => {
            const { nextWorkoutOverride: _cleared, ...rest } = state;
            return rest as ProgramState;
          },
          "Couldn’t go back to programme order."
        );
      }
      const day = programState.workouts[dayIndex];
      const nextPrecondition =
        Number.isInteger(dayIndex) && day && !day.completed && !day.skipped
          ? workoutDayPrecondition(programState, dayIndex)
          : null;
      if (!nextPrecondition)
        return declineStale("Couldn’t make that your next session.");
      return runProgramCommand(
        {
          kind: "setNextWorkout",
          commandId: generateInstanceId(),
          ...nextPrecondition,
        },
        (state) => ({ ...state, nextWorkoutOverride: dayIndex }),
        "Couldn’t make that your next session."
      );
    },
    [programState, runProgramCommand, declineStale]
  );

  // Manually advance to next week (called from UI)
  const advanceToNextWeek = useCallback(async () => {
    if (!programState) return;
    if (!canStartNextWeek(programState)) return;

    // Backlog #8: the deload recipe follows training age (Helms H4).
    // Backlog #9: plus the joint plateau x recovery adjustment rule.
    // D1 (revised 2026-08-04): stamp the NEXT calendar week, so a manual
    // advance BUYS a week rather than borrowing the rest of this one.
    //
    // The original stamped `localWeekKey()` — the current week — reasoning
    // that a user finishing early is still inside it. But the rollover fires
    // on `anchor < localWeekKey()`, so the current-week anchor is already
    // stale at the next week rollover: advance on Wednesday and the automatic
    // rollover fires four days later, on top of the advance the user just
    // asked for. The new week got four days instead of seven, and for anyone
    // who habitually finishes early the whole periodization compresses —
    // deloads arriving every ~2 calendar weeks instead of every 4th
    // programme week, which is a training defect, not a display one.
    //
    // Anchoring to the next week key means the automatic rollover stays
    // quiet through that week and fires at the following rollover, so the week the
    // user just advanced into is never silently cut short. If they finish
    // early again they simply advance again — which is the whole point of
    // the button.
    //
    // H21: the lifts only. Runs are pinned to dates and lifts to the
    // split's order (ADR-0002), so this week's runs still to come stay on
    // their days, and the run plan moves on Monday, when the run rollover
    // holds the lifts still because they are already in that week
    // (`rollRunWeek`'s `liftsAhead`). Writing next week's runs here
    // deleted this week's from Thursday on, moved the run plan a week
    // further on each tap in the same week (a race's taper a week early, a
    // plan with no race date a week of its climb gone), and dropped a
    // starter's finish, whose profile half only the rollover writes.
    //
    // Next week's runs are still worked out, from today's layoff, waited
    // for: the lifts read from them where a race plan's block lands and
    // which days hold quality runs. Nothing of them is written.
    const runsPlanned = runModeWithPlan(profile, programState) !== "freeform";
    const read = runsPlanned ? await resolveLayoff() : NOTHING_READ;
    // Built against the live document, with the gate re-checked there: an
    // advance that overlaps the rollover's own transaction — which has just
    // advanced the week — declines rather than advancing a second time.
    const saved = await saveProgram((base) => {
      if (!canStartNextWeek(base)) return null;
      // The run side of the week the lifts move into, read and never
      // written: from the plan as stored, which stays in its own week, so
      // a second tap in the same week reads the same week ahead. Runs
      // already in that week (a week whose run days were all gone planned
      // next week's, Run19) are it, as the rollover's lifts find them on
      // the Monday (`rollRunWeeks`); otherwise it is the week the Monday
      // rollover will move into (`nextRunWeek`).
      const nextRunDate = addLocalDays(new Date(), 7);
      const nextWeekKey = localWeekKey(nextRunDate);
      const runWeek = runWeekKeyOf(base);
      const runs =
        !runsPlanned || !profile
          ? null
          : runWeek && runWeek >= nextWeekKey
            ? {
                runDays: base.runDays ?? [],
                raceBlock: raceBlockWeek(base.runPlan),
              }
            : nextRunWeek(
                base,
                { weekStart: nextWeekKey, date: localDateString(nextRunDate) },
                profile,
                read.layoff,
                read.runs
              );
      return advanceWeek(
        base,
        profile?.experience,
        nextWeekKey,
        runs?.raceBlock ?? null,
        {
          raceLegTrim: profile?.raceLegTrim === true,
          primaryGoal: profile?.primaryGoal,
          weekSchedule: profile?.weekSchedule,
          backToBacks: weekendHoldsBackToBacks(
            profile?.runMode,
            profile?.raceGoal
          ),
          nextRunDays: runs?.runDays,
          recentRuns: read.runs,
        }
      );
    });
    if (!saved) return;

    if (saved.currentPhase === "deload") {
      toast.info(lighterWeekStarted(saved));
    } else {
      toast.success(`Week ${saved.weekNumber} started`);
    }
  }, [programState, profile, saveProgram, resolveLayoff]);

  /**
   * "Ease back in" on Home's Welcome back sheet (Lift4 (11)): the plan's
   * loads `share` lighter, a set fewer this week and the miss counts reset
   * (`easeBackIn`). Built against the live document, as the rollover is:
   * lowering a lift reads its equipment's steps, which `functions/` has no
   * copy of (ADR-0011). Resolves whether it was saved; a failed save has
   * said so already (`saveProgram`).
   */
  const easeBackInAfterBreak = useCallback(
    async (share: number): Promise<boolean> => {
      try {
        const saved = await saveProgram((base) =>
          base.workouts.length > 0 ? easeBackIn(base, share) : null
        );
        return saved !== null;
      } catch {
        return false;
      }
    },
    [saveProgram]
  );

  // P0-6: Mark a run day as completed.
  //
  // Accepts either a v2 ScheduledRunDay.id (string) for precise
  // by-id completion, or a legacy dayIndex (number) for the
  // pre-v2 path that's still wired elsewhere in the UI. When the
  // id path resolves, status transitions via `transitionStatus`
  // (planned → completed_exact). The runtime `completed: true`
  // flag is set on both paths for back-compat — the in-app
  // `runDays.find(d => !d.completed)` lookups still work.
  //
  // The transition validation is a soft guard: a no-op (status
  // already terminal) logs a warning and falls through without
  // writing — completing the same scheduled run twice shouldn't
  // double-fire the "ready for next week" toast.
  /**
   * PR-J Q2 (a'''') — Manual mark-complete writer.
   *
   * Records explicit user intent to mark a runDay slot complete
   * via `programState.manualCompletions[runDayId]`. The derivation
   * (Q2 P27) reads the map alongside saved-run claims + legacy
   * status to surface the ✅ in UI. NO synthetic saved-run write —
   * gamification (streaks, PI, badges, challenges) only consumes
   * real activity per Q2 P25.
   *
   * Behavior pins inherited from the lock:
   * - P20 (skipped → planned → map): when target is `skipped`,
   *   first transitions back to `planned` then writes the map key.
   * - P21 (race-day UI suppression): caller responsibility — this
   *   writer doesn't enforce it because the writer is the lower
   *   layer. DayActionSheet hides the button on race-day slots.
   *
   * Q1 P9 + linkedRunId: not written (the field is dropped from
   * the type by this PR).
   *
   * Eng2 call 2: `savedRunId` pairs the mark with a run done earlier in
   * the week ("Count Monday's run for this"), which then fills the
   * planned run and is counted once. `ranAll` is the answer to "Did you run
   * all of it?", which a run-walk session's mark counts by
   * (`countsForLadder`).
   */
  const markManualComplete = useCallback(
    async (runDayId: string, mark?: ManualMark): Promise<ProgramOutcome> => {
      if (!programState?.runDays || !user) return FAILED;
      const targetIndex = programState.runDays.findIndex(
        (rd) => rd.id === runDayId
      );
      if (targetIndex === -1) {
        logger.warn(
          `[markManualComplete] no runDay matched id=${runDayId}; skipping`
        );
        return declineStale("Couldn’t mark that complete.");
      }
      const targetDay = programState.runDays[targetIndex];

      // RUN-RACE-GUARD-01: a race completes only via a logged run
      // (RunSummary reconciliation), never a manual mark — otherwise a
      // race overridden to easy + manual-completed silently erases the
      // race. Gate on the immutable race identity. Said, not just logged:
      // the run finish screen offers this on an off-plan save and reports
      // whatever comes back.
      if (isScheduledRaceRunDay(targetDay)) {
        logger.warn(
          `[markManualComplete] refusing to manually complete a scheduled race (id=${targetDay.id}); a race completes via a logged run`
        );
        return declineWithReason(
          "Couldn’t mark that complete.",
          "A race is complete once you log it as a run."
        );
      }

      // P20: skipped → planned two-step. The transition gate uses
      // the updated LEGAL_TRANSITIONS table that now permits
      // skipped → planned (Q1 P7).
      let updatedDays = programState.runDays;
      const fromStatus = getScheduledRunStatus(targetDay);
      if (fromStatus === "skipped") {
        if (!transitionStatus(fromStatus, "planned")) {
          logger.warn(
            `[markManualComplete] invalid transition ${fromStatus} → planned for runDay ${targetDay.id}; skipping`
          );
          return declineStale("Couldn’t mark that complete.");
        }
        updatedDays = programState.runDays.slice();
        updatedDays[targetIndex] = plannedAgain(targetDay);
      }

      const updatedMap: Record<string, ManualCompletion> = {
        ...(programState.manualCompletions ?? {}),
        [runDayId]: {
          completedAt: new Date(),
          ...mark,
        },
      };

      return runProgramCommand(
        {
          kind: "setManualRunCompletion",
          commandId: generateInstanceId(),
          runDayId,
          completed: true,
          ...mark,
        },
        (state) => ({
          ...state,
          runDays: updatedDays,
          manualCompletions: updatedMap,
        }),
        "Couldn’t mark that complete."
      );
    },
    [programState, user, runProgramCommand, declineStale]
  );

  /**
   * PR-J Q2 P11 — Undo a manual mark-complete.
   *
   * Drops the map key. Per Q7 P96 the UI surfaces a separate toast
   * ("Marked as planned again") from the saved-run-deletion toast
   * — DayActionSheet wires the copy.
   */
  const unmarkManualComplete = useCallback(
    async (runDayId: string): Promise<ProgramOutcome> => {
      if (!programState || !user) return FAILED;
      // Not marked: nothing to undo.
      if (
        !programState.manualCompletions ||
        !(runDayId in programState.manualCompletions)
      )
        return APPLIED;
      const next = { ...programState.manualCompletions };
      delete next[runDayId];

      return runProgramCommand(
        {
          kind: "setManualRunCompletion",
          commandId: generateInstanceId(),
          runDayId,
          completed: false,
        },
        (state) => ({ ...state, manualCompletions: next }),
        "Couldn’t undo that."
      );
    },
    [programState, user, runProgramCommand]
  );

  // P1-3: Skip a run day (planned → skipped). Same id-or-index
  // overload as completeRunDay so the Week tab's overflow menu can
  // dispatch either way. Transition is gated by transitionStatus,
  // so a no-op call against a terminal-state runDay logs and exits
  // without writing.
  const skipRunDay = useCallback(
    async (idOrDayIndex: string | number): Promise<ProgramOutcome> => {
      if (!programState?.runDays || !user) return FAILED;

      const targetIndex =
        typeof idOrDayIndex === "string"
          ? programState.runDays.findIndex((rd) => rd.id === idOrDayIndex)
          : programState.runDays.findIndex(
              (rd) => rd.dayIndex === idOrDayIndex
            );
      if (targetIndex === -1) {
        logger.warn(
          `[skipRunDay] no runDay matched ${typeof idOrDayIndex === "string" ? "id" : "dayIndex"}=${idOrDayIndex}; skipping`
        );
        return declineStale("Couldn’t skip that run.");
      }
      const targetDay = programState.runDays[targetIndex];
      // PR-0b-iii: legacy-completed-aware status read via the
      // central helper. A pre-status doc with completed: true +
      // status: undefined resolves to "completed_exact" (not
      // "planned"), so transitionStatus refuses the
      // completed_exact → completed_exact illegal transition and
      // we skip + log instead of double-completing.
      const fromStatus = getScheduledRunStatus(targetDay);
      const toStatus: ScheduledRunStatus = "skipped";
      if (!transitionStatus(fromStatus, toStatus)) {
        logger.warn(
          `[skipRunDay] invalid transition ${fromStatus} → ${toStatus} for runDay ${targetDay.id ?? targetDay.dayIndex}; skipping`
        );
        return declineStale("Couldn’t skip that run.");
      }

      // The command addresses the slot by STABLE ID, so the dayIndex overload
      // has to resolve to one first. It always can: `migrateRunDay` assigns
      // `id` on read and the load path persists the repaired doc, so a
      // legacy id-less runDay is healed before any command runs.
      if (!targetDay.id) {
        logger.warn(
          `[skipRunDay] runDay at dayIndex=${targetDay.dayIndex} has no stable id; skipping`
        );
        return declineStale("Couldn’t skip that run.");
      }

      const updatedDays = programState.runDays.slice();
      updatedDays[targetIndex] = {
        ...targetDay,
        // `completed` stays false — skipped is distinct from
        // completed. The Week tab + status-derived analytics need
        // to tell the two states apart.
        status: toStatus,
      };
      return runProgramCommand(
        {
          kind: "transitionRunDay",
          commandId: generateInstanceId(),
          runDayId: targetDay.id,
          to: toStatus,
        },
        (state) => ({ ...state, runDays: updatedDays }),
        "Couldn’t skip that run."
      );
    },
    [programState, user, runProgramCommand, declineStale]
  );

  // SESSION-RESTORE-01: a skip is a reversible decision. Restore a
  // skipped run slot (or a race_no_show) back to `planned` — a pure
  // status reversal, NOT a completion or an implicit start. It creates
  // no activity record, progression stimulus, streak day, share, Circle
  // event, or manual-completion key. Template, date, stable id, override,
  // race identity (`type`), move metadata, and the manualCompletions map
  // are all untouched. The transition gate (`skipped → planned`,
  // `race_no_show → planned`) is the sole legality check — any other
  // status (planned / completed_*) is refused with a log, so a
  // completed run can never be silently reopened.
  const restoreRunDay = useCallback(
    async (idOrDayIndex: string | number): Promise<ProgramOutcome> => {
      if (!programState?.runDays || !user) return FAILED;
      const targetIndex =
        typeof idOrDayIndex === "string"
          ? programState.runDays.findIndex((rd) => rd.id === idOrDayIndex)
          : programState.runDays.findIndex(
              (rd) => rd.dayIndex === idOrDayIndex
            );
      if (targetIndex === -1) {
        logger.warn(
          `[restoreRunDay] no runDay matched ${typeof idOrDayIndex === "string" ? "id" : "dayIndex"}=${idOrDayIndex}; skipping`
        );
        return declineStale("Couldn’t restore that run.");
      }
      const targetDay = programState.runDays[targetIndex];
      const fromStatus = getScheduledRunStatus(targetDay);
      // Only skipped / race_no_show restore to planned; the gate refuses
      // planned (nothing to restore) and terminal completed_* states.
      if (!transitionStatus(fromStatus, "planned")) {
        logger.warn(
          `[restoreRunDay] invalid transition ${fromStatus} → planned for runDay ${targetDay.id ?? targetDay.dayIndex}; skipping`
        );
        return declineStale("Couldn’t restore that run.");
      }
      if (!targetDay.id) {
        logger.warn(
          `[restoreRunDay] runDay at dayIndex=${targetDay.dayIndex} has no stable id; skipping`
        );
        return declineStale("Couldn’t restore that run.");
      }

      const updatedDays = programState.runDays.slice();
      updatedDays[targetIndex] = plannedAgain(targetDay);
      return runProgramCommand(
        {
          kind: "transitionRunDay",
          commandId: generateInstanceId(),
          runDayId: targetDay.id,
          to: "planned",
        },
        (state) => ({ ...state, runDays: updatedDays }),
        "Couldn’t restore that run."
      );
    },
    [programState, user, runProgramCommand, declineStale]
  );

  // SESSION-RESTORE-01 (lift half): clear `skipped` on a lift day,
  // reversing a skip back to a plannable session. Only reverses a
  // genuine skip on a NON-completed day — a completed day is never
  // reopened, and a non-skipped day is a no-op. No stats, streak, or
  // social side effect (mirrors skipWorkoutDay's write shape).
  const restoreWorkoutDay = useCallback(
    async (dayIndex: number): Promise<ProgramOutcome> => {
      if (!programState || !user) return FAILED;
      const day = programState.workouts[dayIndex];
      // A planned day has nothing to restore.
      if (day && !day.skipped && !day.completed) return APPLIED;
      const precondition =
        day && !day.completed
          ? workoutDayPrecondition(programState, dayIndex)
          : null;
      if (!precondition) return declineStale("Couldn’t restore that session.");
      return runProgramCommand(
        {
          kind: "restoreWorkoutDay",
          commandId: generateInstanceId(),
          ...precondition,
        },
        (state) => ({
          ...state,
          workouts: state.workouts.map((d, i) =>
            i === dayIndex ? { ...d, skipped: false } : d
          ),
        }),
        "Couldn’t restore that session."
      );
    },
    [programState, user, runProgramCommand, declineStale]
  );

  // RUN-RESCHEDULE-01: one-off move of a planned run to another day WITHIN
  // its generated week. Moves the plan, not the goalposts — the
  // stable id, template, override, status, completion truth, race identity,
  // and manualCompletions map all survive; only `date`/`dayIndex` and the
  // truthful clash metadata change (see runReschedule.computeRunMove).
  // Guards mirror overrideRunDay: a race is immovable (its date is the
  // event, RUN-RACE-GUARD-01) and only an editable/planned slot moves.
  // `weekSchedule` isn't mutated, and the plan isn't regenerated.
  const moveRunDay = useCallback(
    async (
      idOrDayIndex: string | number,
      targetDayIndex: number,
      expected?: RunMovePrecondition
    ): Promise<ProgramOutcome> => {
      if (!programState?.runDays || !user) return FAILED;
      const target = programState.runDays.find((rd) =>
        typeof idOrDayIndex === "string"
          ? rd.id === idOrDayIndex
          : rd.dayIndex === idOrDayIndex
      );
      if (!target) {
        logger.warn(
          `[moveRunDay] no runDay matched ${typeof idOrDayIndex === "string" ? "id" : "dayIndex"}=${idOrDayIndex}; skipping`
        );
        return declineStale("Couldn’t move that run.");
      }
      // Read local storage at invocation time: a sheet can stay open while
      // another tab starts a run after its in-flight snapshot was rendered.
      const held = moveHeldByStoredRun(user.uid, target.id);
      if (held) return declineStale(held);
      if (
        !canRescheduleRun(target) ||
        programState.manualCompletions?.[target.id ?? ""]
      ) {
        logger.warn(
          `[moveRunDay] runDay ${target.id ?? target.dayIndex} is not reschedulable (race or non-planned); skipping`
        );
        return declineStale("Couldn’t move that run.");
      }
      if (
        expected &&
        expected.sourceSignature !== runMoveSourceSignature(target)
      ) {
        return declineStale("Your plan changed. Review the latest week.");
      }
      if (expected && expected.todayKey !== localDateString(new Date())) {
        return declineWithReason(
          "Couldn’t move that run.",
          "The day changed while this was open. Review the latest week."
        );
      }
      if (targetDayIndex === target.dayIndex) return APPLIED; // same day
      // The picker's own rules, which name the run a swap changes places
      // with (D4), so two runs never share a day. A review is held to all of
      // them; a plain move came through the picker, and the server judges
      // its dates.
      const option = resolveRunMoveOptions({
        source: target,
        runDays: programState.runDays,
        weekSchedule: profile?.weekSchedule ?? [],
        todayKey: expected?.todayKey ?? localDateString(new Date()),
      }).find((o) => o.dayIndex === targetDayIndex);
      const swapWith = option?.swapWith;
      if (
        (expected
          ? !option?.available
          : option?.blockReason === "occupied" ||
            option?.blockReason === "race") ||
        (swapWith?.id && programState.manualCompletions?.[swapWith.id])
      ) {
        return declineStale(
          expected
            ? "That day is no longer available. Review the latest week."
            : "Couldn’t move that run."
        );
      }
      if (!target.id) {
        logger.warn(
          `[moveRunDay] runDay at dayIndex=${target.dayIndex} has no stable id; skipping`
        );
        return declineStale("Couldn’t move that run.");
      }
      // Computed here for the OPTIMISTIC paint only. The command sends just
      // the run ids and the target day: the dates, the move markers and the
      // clash flags are all re-derived server-side from each run's own week
      // anchor, so a client cannot place a run outside its week. Same shared
      // rule both sides, pinned by runReschedule.cross.test.ts.
      const moved = (runDays: ScheduledRunDay[]) =>
        runDaysAfterMove(
          runDays,
          target,
          targetDayIndex,
          profile?.weekSchedule ?? [],
          swapWith
        );
      if (!moved(programState.runDays)) {
        logger.warn(
          `[moveRunDay] could not resolve a date for dayIndex=${targetDayIndex}; skipping`
        );
        return declineStale("Couldn’t move that run.");
      }
      const targetId = target.id;
      // The server judges "today" in this zone: the profile's is saved once
      // a session, and is stale for anyone who has travelled since.
      const timeZone = getDeviceTimezone();
      return runProgramCommand(
        {
          kind: "moveRunDay",
          commandId: generateInstanceId(),
          runDayId: targetId,
          targetDayIndex,
          ...(swapWith?.id ? { swapWithId: swapWith.id } : {}),
          ...(timeZone ? { timeZone } : {}),
          ...(expected ? { expected } : {}),
        },
        (state) => ({
          ...state,
          runDays: moved(state.runDays ?? []) ?? state.runDays,
        }),
        "Couldn’t move that run."
      );
    },
    [programState, user, profile?.weekSchedule, runProgramCommand, declineStale]
  );

  /**
   * D4: Sunday's long run on the Monday after, or back on its Sunday
   * (`carriedRun.ts`). The server works out both days from the run's own
   * date and the person's today, by the same rule.
   */
  const changeCarriedRun = useCallback(
    async (
      kind: "carryRunToMonday" | "undoCarriedRun",
      runDayId: string
    ): Promise<ProgramOutcome> => {
      if (!programState || !user) return FAILED;
      const held = moveHeldByStoredRun(user.uid, runDayId);
      if (held) return declineStale(held);
      const today = localDateString(new Date());
      const weekSchedule = profile?.weekSchedule ?? [];
      // On the Monday, what the week gives up for it. On the Sunday the week
      // isn't built, and the rollover works it out.
      const runSwaps =
        kind === "carryRunToMonday" && localWeekKey() === today
          ? lighterAfterCarry(programState, today)
          : [];
      // And its lifts open with one that leaves the legs alone, or go back
      // to the plan's order, but not under a session open on this phone or
      // one not saved yet.
      const movesLifts =
        localWeekKey() === today && !liftUnderWay(user.uid, programState);
      const apply = (state: ProgramState) =>
        kind === "carryRunToMonday"
          ? carriedToMonday(
              state,
              runDayId,
              today,
              weekSchedule,
              runSwaps,
              movesLifts
            )
          : carryUndone(state, runDayId, today, weekSchedule, movesLifts);
      if (!apply(programState)) return declineStale("Couldn’t move that run.");
      const timeZone = getDeviceTimezone();
      return runProgramCommand(
        {
          kind,
          commandId: generateInstanceId(),
          runDayId,
          ...(runSwaps.length > 0 ? { runSwaps } : {}),
          ...(movesLifts ? { movesLifts } : {}),
          ...(timeZone ? { timeZone } : {}),
        },
        (state) => apply(state) ?? state,
        "Couldn’t move that run."
      );
    },
    [programState, user, profile?.weekSchedule, runProgramCommand, declineStale]
  );
  const carryRunToMonday = useCallback(
    (runDayId: string) => changeCarriedRun("carryRunToMonday", runDayId),
    [changeCarriedRun]
  );
  const undoCarriedRun = useCallback(
    (runDayId: string) => changeCarriedRun("undoCarriedRun", runDayId),
    [changeCarriedRun]
  );

  // Override a run day template. Refuses to write when the target
  // runDay is already in a terminal status (completed_*, skipped,
  // race_no_show) — the UI is expected to disable the template
  // dropdown in those cases, and this is the defence-in-depth gate
  // for any caller that slips past. Without this, swapping a
  // template on a skipped/completed runDay would silently update
  // the dropdown but leave the day terminal, surfacing as "the
  // change didn't take" from the user's perspective.
  //
  // The "re-engage a skipped run" use case isn't covered here on
  // purpose — that requires an explicit status reset and the
  // current state-machine map (P0-A) treats `skipped` as terminal.
  // If product wants un-skip, add `skipped → planned` to
  // LEGAL_TRANSITIONS and surface an "un-skip" button in the
  // Week tab overflow instead of overloading override semantics.
  // PR-1: id-preferring overload. Same shape as completeRunDay /
  // skipRunDay — string = runDay.id, number = legacy dayIndex.
  // V2 docs have stable IDs (PR-0b-i); future surfaces (Home
  // DayActionSheet) need to address a specific runDay across weeks,
  // not "whichever runDay happens to match this dayIndex". The
  // dayIndex fallback stays for legacy callers (Programme Run tab
  // row select, Week-tab template select) that still pass dow.
  const overrideRunDay = useCallback(
    /* Returns whether the swap actually landed. AdjustWeekSheet applies a
       whole week of these at once and has to tell the athlete the truth
       about how many took — it used to fire them unawaited and claim
       success unconditionally. DayActionSheet ignores the value; a
       single swap already reports itself through the UI. */
    async (
      idOrDayIndex: string | number,
      templateId: string
    ): Promise<boolean> => {
      if (!programState?.runDays) return false;
      const target =
        typeof idOrDayIndex === "string"
          ? programState.runDays.find((rd) => rd.id === idOrDayIndex)
          : programState.runDays.find((rd) => rd.dayIndex === idOrDayIndex);
      if (!target) {
        logger.warn(
          `[overrideRunDay] no runDay matched ${typeof idOrDayIndex === "string" ? "id" : "dayIndex"}=${idOrDayIndex}; skipping`
        );
        return false;
      }
      // RUN-RACE-GUARD-01: a scheduled race's identity is immutable.
      // Swapping its template to an easy run (then completing it as an
      // ordinary run) would erase the race — refuse by the immutable
      // `type: "race"` signal, which an override never changes.
      if (isScheduledRaceRunDay(target)) {
        logger.warn(
          `[overrideRunDay] refusing to swap a scheduled race (id=${target.id ?? target.dayIndex}); race identity is immutable`
        );
        return false;
      }

      // PR-0b-iii: editability gate via the central helper.
      // Only `planned` qualifies for in-place template swap.
      // race_completed_unlinked (reconciliation) is now excluded
      // — its only outgoing path is via a future linking UI, not
      // the shared template editor.
      const status = getScheduledRunStatus(target);
      if (!isScheduledRunEditable(status)) {
        logger.warn(
          `[overrideRunDay] refusing to swap template on non-editable runDay (status="${status}", id=${target.id ?? target.dayIndex}); use Configure Plan to rebuild instead`
        );
        return false;
      }

      if (!target.id) {
        logger.warn(
          `[overrideRunDay] runDay at dayIndex=${target.dayIndex} has no stable id; skipping`
        );
        return false;
      }

      // Match against the resolved target's id — the dayIndex fallback that
      // used to sit here is gone with the id guard above, and it was the
      // riskier branch anyway (a multi-week V2 runDays array can hold several
      // rows with the same dayIndex, so it could double-overwrite).
      const targetId = target.id;
      const outcome = await runProgramCommand(
        {
          kind: "overrideRunDay",
          commandId: generateInstanceId(),
          runDayId: targetId,
          templateId,
        },
        (state) => ({
          ...state,
          runDays: (state.runDays ?? []).map((rd) =>
            rd.id === targetId
              ? { ...rd, templateId, userOverride: templateId }
              : rd
          ),
        }),
        "Couldn’t change that run."
      );
      // No success toast — the schedule UI shows the new run-day state.
      return changeStands(outcome);
    },
    [programState, runProgramCommand]
  );

  /* `updateExercise` (manual sets/reps/weight override) was DELETED here
   * rather than migrated. It had zero consumers: defined, returned from the
   * hook, and referenced by no component, page or test anywhere in `src`.
   * Migrating it would have been work to make dead code go through the
   * boundary, and the boundary's own reachability gate can't see it — the
   * symbol gate checks module exports, and this was a property of the hook's
   * return object. Same call as `epley1RM` in P4.
   *
   * The server's `updateExercise` command KIND stays. It is a validated
   * branch inside `applyProgramCommand`, not a separately-deployed endpoint,
   * so the "stale container still serving" hazard that retired
   * `askGeminiText` does not apply — and a manual-override UI is a plausible
   * future caller for it. It now has no client caller; that is the note, not
   * a defect.
   */

  // Update settings
  const updateSettings = useCallback(
    async (
      updates: Partial<ProgramSettings>,
      declinedMessage: string | null = "Couldn’t save that setting."
    ): Promise<ProgramOutcome> => {
      if (!programState) return FAILED;
      const current = programState.settings ?? DEFAULT_PROGRAM_SETTINGS;
      const newSettings = { ...current, ...updates };
      // P6: the MERGE stays client-side and the full result is sent: the
      // validator requires auto-progression, and the reducer writes both.
      return runProgramCommand(
        {
          kind: "setProgramSettings",
          commandId: generateInstanceId(),
          // The server takes all three: a plan stored without the small
          // plates answer or the unit sends what it reads as (off, kg).
          settings: {
            autoProgression: newSettings.autoProgression,
            smallPlates: newSettings.smallPlates === true,
            loadUnit: newSettings.loadUnit ?? "kg",
          },
        },
        // Small plates put away bring the plan's weights onto the plates
        // left, as the server's reducer does (engine audit, S13).
        (state) => withProgramSettings(state, newSettings),
        declinedMessage
      );
    },
    [programState, runProgramCommand]
  );

  /* Lift18: the engine rounds to `settings.loadUnit`, its copy of the
     profile's `liftingWeightUnit` (the STATUS line on the Lift18 row says
     why there are two). Whenever the two differ, the copy is put right
     from the profile: a switch in Settings, or a write that landed on one
     and not the other. Missing reads kg on both sides, so a plan that has
     never seen the setting is never written. Silent, as a background write
     should be. A refused write is not retried for the same unit while
     this screen is open, so it can't loop; the next open tries again. */
  const loadUnitHealing = useRef<LiftUnit | null>(null);
  useEffect(() => {
    if (!programState || !profile) return;
    if (!mirrorReady) return;
    if (programState.programSchemaVersion !== CURRENT_PROGRAM_SCHEMA_VERSION)
      return;
    const want = resolveLiftUnit(profile.liftingWeightUnit);
    if ((programState.settings?.loadUnit ?? "kg") === want) return;
    // Not cleared when the two agree: a refusal rolls the optimistic copy
    // back, and a cleared guard would send it again.
    if (loadUnitHealing.current === want) return;
    loadUnitHealing.current = want;
    void updateSettings({ loadUnit: want }, null);
  }, [programState, profile, mirrorReady, updateSettings]);

  // Regenerate program (goal or split change).
  //
  // `overrides` lets callers pass FRESH state directly instead of
  // relying on `profile` having already round-tripped through the
  // hook. Settings → Apply schedule changes used to call
  // `regenerateProgram(undefined, pendingLiftDays)` and then
  // `updateProfile({ weekSchedule: ... })` — so the regenerate ran
  // against the OLD schedule (liftIndices were computed from
  // `profile.weekSchedule` before the new schedule was saved). The
  // resulting run schedule didn't reflect the layout the user just
  // confirmed. Passing schedule + run target via `overrides` makes
  // the regenerate correct on the first call.
  const regenerateProgram = useCallback(
    async (
      goalOverride?: string,
      weeklyTargetOverride?: number,
      overrides?: {
        weekSchedule?: ScheduleDay[];
        weeklyRunDaysTarget?: number;
        profileUpdates?: Partial<UserProfile>;
      }
    ) => {
      if (!profile) return;
      // Null before the server has answered means the programme has not
      // loaded, not that there is none. Rebuilt from nothing then, the
      // plan was committed against no document while one exists, and
      // refused as a conflict: the weekly-layout sheet's restructure
      // reached it from Settings while the programme loaded. Refused here
      // as `refreshRunSchedule` refuses. Once `mirrorReady`, null does
      // mean there is none, and the rebuild below creates it.
      if (!programState && !mirrorReady)
        throw new Error("Wait for your programme to load, then try again.");

      const goal = (goalOverride ??
        programState?.goal ??
        profile.program?.goal ??
        "recomp") as ProgramState["goal"];
      const weeklyTarget =
        weeklyTargetOverride ?? profile.weeklyWorkoutsTarget ?? 4;
      // Every plan with runs, as `refreshRunSchedule` reads them: a starter's
      // finished run was lost, and asked for again, without them.
      const read =
        runModeWithPlan(profile, programState) !== "freeform"
          ? await resolveLayoff()
          : NOTHING_READ;
      // Each lift's last session, for the lifts the reset builds with no
      // history of their own (owner, 29 November 2026).
      const lastSets = await fetchLastSets(user?.uid);
      // Loaded here: only a rebuild needs the plan builder it reads, and this
      // hook is Home's too.
      const { withKeptOnReset } = await import("./resetKeeps");
      // Prefer programState's persisted primaryGoal (set at onboarding),
      // falling back to the profile value. Regenerate with goal-aware reps.
      const build = (base: ProgramState | null): ProgramState => {
        const primaryGoal = base?.primaryGoal ?? profile.primaryGoal;
        // The runs, laid on the new layout as the layout's own save lays
        // them (`layoutRunWeek`): a change of lift days and Reset programme
        // rebuild the lifts and keep the run plan where it is (H9).
        let runDays: ScheduledRunDay[] | undefined;
        let runPlan: ProgramState["runPlan"];
        const runs = layoutRunWeek({
          base,
          profile,
          weekSchedule: overrides?.weekSchedule ?? profile.weekSchedule ?? [],
          weeklyRunDays:
            overrides?.weeklyRunDaysTarget ??
            (getWeeklyRunTarget(profile) || 3),
          today: localDateString(),
          weekStart: localWeekKey(),
          recentLayoff: read.layoff,
          recentRuns: read.runs,
        });
        // Free running with no plan has no runs, and `saveProgram` replaces
        // the document, so neither field is written.
        if (runs.runPlan || runs.runDays.length > 0)
          ({ runDays, runPlan } = runs);

        const schedule = overrides?.weekSchedule ?? profile.weekSchedule;
        const { splitType, workouts } = generateProgram(
          weeklyTarget,
          // From the plan's own numbers, not a lighter week's.
          base?.workouts && resetToBaseSets(base.workouts),
          primaryGoal,
          loadContextFrom(profile),
          schedule,
          toExperience(profile.experience),
          sessionMinutesFor(profile.liftTimeBudgetMinutes),
          // Lift4 (11): a reset keeps the person's equipment and injuries.
          {
            equipment: profile.equipment,
            injuries: profile.injuries,
            barbellAtHome: profile.barbellAtHome,
            pullUpBar: profile.pullUpBar,
            pullUps: profile.pullUps,
          },
          // Run27 (19): an ultra's back-to-back day, kept as the long
          // run's is.
          weekendHoldsBackToBacks(profile.runMode, profile.raceGoal),
          // The rebuilt week's real quality runs (Pgm9 STATUS).
          plannedQualityRunDays(runDays),
          // A lift the reset builds with no history starts from the
          // person's last session of it (owner, 29 November 2026), or where
          // it has climbed to since a race or a break.
          (exercise, reps) => {
            const unit =
              base?.settings?.loadUnit ??
              loadContextFrom(profile)?.unit ??
              "kg";
            return (
              climbingLoadFor(exercise, reps, base?.workouts, unit) ??
              (lastSets ? lastLoadFor(exercise, reps, lastSets, unit) : null)
            );
          },
          { tookOut: tookOutCalfRaise(base) }
        );

        const rebuilt: ProgramState = {
          goal,
          // Persist primaryGoal across regenerate. Without this, the
          // engine USED primaryGoal to pick rep ranges when generating
          // the new workouts (line above), but the saved state lost
          // the field — so Train named the general focus after every
          // Goal change / Refresh, even for a hypertrophy or strength
          // user.
          ...(primaryGoal !== undefined && { primaryGoal }),
          // Lift4 (5): the session length the workouts were fitted to.
          sessionMinutes: sessionMinutesFor(profile.liftTimeBudgetMinutes),
          currentPhase: "base",
          weekNumber: 1,
          splitType,
          workouts,
          updatedAt: Date.now(),
          settings: base?.settings ?? DEFAULT_PROGRAM_SETTINGS,
          weekHistory: [],
          // PR-0b-ii: explicit schema version on regenerate so the
          // freshly-rebuilt state matches the current contract. Pre-
          // PR-0b-ii this was inherited from the prior doc (or
          // missing), which is exactly the V1-shape-in-current-
          // version footgun PR-0b-i's shape-aware migration repairs.
          programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
          // D1: `saveProgram` is a no-merge full replace, so a field this
          // literal does not name is DELETED — the trap that has already cost
          // this codebase the training block once. A regenerate resets to week 1,
          // so the honest anchor is the current calendar week: the rebuilt
          // programme belongs to the week the user is standing in.
          liftWeekKey: localWeekKey(),
          ...(runDays !== undefined && { runDays }),
          ...(runPlan !== undefined && { runPlan }),
        };
        // Blk2 / H1: `saveProgram` replaces the document, so what the reset
        // keeps of the plan is named there: a training block, and the light
        // legs of race week and the weeks after a long race.
        const kept = withKeptOnReset(base, rebuilt, {
          today: localDateString(),
          schedule: schedule ?? [],
          recentRuns: read.runs,
        });
        // D4: a long run still to do on this Monday keeps its lift.
        return withLiftsAroundTodaysCarried(
          kept,
          localDateString(),
          schedule ?? []
        );
      };

      const profilePatch = {
        ...overrides?.profileUpdates,
        program: {
          goal,
          currentPhase: "base",
        },
      };
      // The goal, weekly layout and generated programme become visible
      // together. Built against the live document when there is one — a
      // regenerate moves `workouts`, the key the rollover moves too, so it
      // is the write most likely to overlap one. A first-ever programme has
      // nothing to read, and creates.
      await saveProgram(programState ? build : build(null), profilePatch);
      setViewingHistoryIndex(null);
      // Each caller says what it did: "Programme reset", "Programme rebuilt".
    },
    [profile, programState, mirrorReady, saveProgram, resolveLayoff, user]
  );

  // Refresh run schedule without resetting program (called when
  // weekSchedule changes). PR-0b-ii: V2 writers + optional
  // overrides to avoid stale-closure reads of profile.weekSchedule.
  // Editor apply path passes the freshly-confirmed schedule
  // through explicitly so we never use the pre-`updateProfile`
  // value.
  const refreshRunSchedule = useCallback(
    async (overrides?: RefreshRunScheduleOverrides) => {
      if (!programState || !profile) {
        if (overrides?.profileUpdates)
          throw new Error("Wait for your programme to load, then try again.");
        return;
      }
      // Run24 (3): free running with a plan with no race date is refreshed
      // as a plan; free running with none has only the lifts of the week
      // after a race to lay again.
      const noRunPlan = runModeWithPlan(profile, programState) === "freeform";
      if (noRunPlan && programState.raceWeek !== "after") return;

      const weekSchedule =
        overrides?.weekSchedule ?? profile.weekSchedule ?? [];
      // Loaded here, as the reset does: only this week needs the builder.
      const relaidAfterRace =
        programState.raceWeek === "after"
          ? (await import("./planBuilder")).relaidAfterRace
          : null;
      const lifts = (base: ProgramState) =>
        relaidAfterRace?.(
          {
            existingState: base,
            preserveHistory: true,
            currentDate: localDateString(),
            previousWeekSchedule: profile.weekSchedule,
            recentRuns: read?.runs,
          },
          base.workouts,
          weekSchedule
        ) ?? base.workouts;
      const runTarget =
        overrides?.weeklyRunDaysTarget ?? (getWeeklyRunTarget(profile) || 3);
      const weekStart = localWeekKey();
      const read = noRunPlan ? null : await resolveLayoff();
      // Built against the live document: the overrides snapshot, the
      // recovery check and the carried week position all read the state
      // the store holds at commit, not the render the tap happened on.
      await saveProgram(
        (base) => ({
          ...base,
          workouts: lifts(base),
          // The run plan where it is, its week laid again on the layout
          // (`layoutRunWeek`, which a change of lift days builds with too).
          ...(read &&
            layoutRunWeek({
              base,
              profile,
              weekSchedule,
              weeklyRunDays: runTarget,
              today: localDateString(),
              weekStart,
              recentLayoff: read.layoff,
              recentRuns: read.runs,
              tuning: overrides?.tuning,
            })),
        }),
        overrides?.profileUpdates
      );
    },
    [programState, profile, saveProgram, resolveLayoff]
  );

  // PR-C: skip-recovery-early writer. Atomic phase clear + mode
  // flip + run-schedule regenerate. Called from the post-race
  // card when the user opts out of the soft window. Race is past,
  // raceGoal preserved (R1 GATED), but the user wants normal
  // training back NOW instead of waiting for the 7-day grace to
  // elapse and the recovery-exit effect to fire.
  //
  // Why a dedicated writer instead of composing skipRecovery +
  // handleModeChange + refresh: refreshRunSchedule reads
  // `programState.runPlan.phase` from its closure. If we cleared
  // phase via saveProgram and then called refresh, the closure
  // would lag and refresh would still emit easy_30. By doing the
  // whole transition in one saveProgram call, we sidestep the
  // closure-lag problem.
  const skipRecoveryEarly = useCallback(async (): Promise<ProgramOutcome> => {
    if (!programState || !profile) return FAILED;
    // Already out of recovery: nothing to end.
    if (programState.runPlan?.phase !== "recovery") return APPLIED;

    // P6: ONE command, replacing `Promise.all([updateProfile, saveProgram])`.
    //
    // That pair was two independent writes to two documents, and either could
    // land without the other — leaving `profile.runMode` disagreeing with
    // `runPlan.phase`, which is precisely the invariant the code above it
    // claimed to protect. The reducer now resolves the exit and writes both
    // halves inside one transaction, so they commit together or not at all.
    //
    // The command carries NO payload: `resolveRecoveryExit` runs server-side
    // over the transaction-current profile and runPlan, so who the user
    // returns to is never something this client asserts. The optimistic patch
    // below therefore has to reproduce the same decision locally, and it does
    // it by calling the same shared function.
    const completedRaceGoal =
      programState.runPlan?.raceGoal ?? profile.raceGoal ?? null;
    const exit = resolveRecoveryExit({
      currentRaceGoal: profile.raceGoal ?? null,
      completedRaceGoal,
    });

    const outcome = await runProgramCommand(
      { kind: "skipRecoveryEarly", commandId: generateInstanceId() },
      (state) => {
        // Eng3 call 3 (L1): a goal with no race date waiting on the
        // recovery keeps its plan, and starts at its opening the Monday
        // after, as the server's reducer does.
        if (state.runPlan?.mode === "rolling") {
          const nextRunPlan = { ...state.runPlan };
          delete nextRunPlan.phase;
          delete nextRunPlan.recoveryEndDate;
          return { ...state, runPlan: nextRunPlan };
        }
        if (exit.runMode === "freeform") {
          const next = { ...state, runDays: [] };
          delete next.runPlan;
          return keepingOffRecord(state, next, localDateString());
        }
        const nextRunPlan = { ...state.runPlan } as Record<string, unknown>;
        delete nextRunPlan.phase;
        delete nextRunPlan.recoveryEndDate;
        return { ...state, runPlan: nextRunPlan as unknown as RunPlan };
      },
      "Couldn’t end recovery."
    );

    if (!changeStands(outcome)) return outcome;
    // The profile half landed SERVER-side, so the local copy is stale until
    // it is re-read. Without this the recovery hero would linger on a plan
    // that no longer has a recovery phase.
    await refreshProfile();
    logger.log(`[skipRecoveryEarly] exited recovery → ${exit.runMode}`);
    return outcome;
  }, [programState, profile, runProgramCommand, refreshProfile]);

  // ── Run9 phase-3 (Slice DE): one-tap Realign ─────────────────
  //
  // The pre-Run9 fell-behind sheet offered three actions (shift +7d /
  // compress / skip). The redesign collapses the two plan-changing actions
  // into ONE primary "Realign" (keep the race date, re-plan the remaining
  // weeks from today) plus a "my race moved →" route to /settings/run-plan
  // (a UI navigate, not a writer — the +7d auto-shift guess is retired). The
  // skip path stays as `dismissFellBehindPrompt` above.

  /** Q24 (i) — dismiss the prompt without changing the plan. */
  const dismissFellBehindPrompt =
    useCallback(async (): Promise<ProgramOutcome> => {
      if (!programState) return FAILED;
      if (!programState.pendingFellBehindPrompt) return APPLIED;
      logger.log("[fellBehind] dismissed without plan change");
      return runProgramCommand(
        { kind: "dismissFellBehindPrompt", commandId: generateInstanceId() },
        (state) => {
          const next = { ...state };
          delete next.pendingFellBehindPrompt;
          return next;
        },
        "Couldn’t dismiss that."
      );
    }, [programState, runProgramCommand]);

  /**
   * Reorder one day's exercises through the command boundary — the first
   * writer migrated off `saveProgram` (P6).
   *
   * Chosen first because it is the only exercise edit that is PROVABLY
   * equivalent to its server reducer: a pure permutation by `instanceId`, no
   * load calibration, no catalog rebuild, no undo partner. The reducer refuses
   * anything but an exact permutation of the day's current ids, so a stale
   * client cannot silently drop or duplicate a slot.
   *
   * ── The legacy-document case, and why the obvious guard does not work ──
   *
   * `instanceId` is assigned LAZILY by `normalizeExercise` on READ, so a
   * document written before the field existed carries none until some save
   * rewrites it. The first version of this checked "do all the exercises have
   * ids?" before sending — which is DEAD, because normalisation has already
   * filled them in by the time any of this runs. The client always sees ids;
   * the server's copy is what may not have them, and the client cannot see
   * that. A test caught the guard never firing.
   *
   * So the fallback is on the REJECTION instead: if the reducer refuses the
   * permutation, write directly, which both honours the reorder and persists
   * the ids so the next one goes through the boundary. It self-heals in one
   * use.
   *
   * The cost is honest and bounded: a genuinely stale client also lands here
   * and gets last-write-wins, which is the pre-boundary behaviour for this
   * exact operation rather than a new hazard. A reorder is a permutation of
   * slots the user is looking at, so the blast radius is one day's ordering —
   * not the load-bearing state the boundary exists to protect.
   */
  const reorderDayExercises = useCallback(
    async (
      dayIndex: number,
      orderedInstanceIds: string[]
    ): Promise<boolean> => {
      if (!programState) return false;
      const day = programState.workouts[dayIndex];
      if (!day || orderedInstanceIds.length !== day.exercises.length) {
        return false;
      }

      const permute = (state: ProgramState): ProgramState => {
        const target = state.workouts[dayIndex];
        if (!target) return state;
        const byId = new Map(
          target.exercises.map((ex) => [ex.instanceId, ex] as const)
        );
        const reordered = orderedInstanceIds.map((id) => byId.get(id));
        if (reordered.some((ex) => ex === undefined)) return state;
        return {
          ...state,
          workouts: state.workouts.map((d, i) =>
            i === dayIndex
              ? { ...d, exercises: reordered as ProgramExercise[] }
              : d
          ),
        };
      };

      const precondition = workoutDayPrecondition(programState, dayIndex);
      if (!precondition) return false;
      // No decline message: a refusal here is answered with the direct write
      // below, not a toast.
      const outcome = await runProgramCommand(
        {
          kind: "reorderExercises",
          commandId: generateInstanceId(),
          ...precondition,
          orderedInstanceIds,
        },
        permute,
        null
      );

      if (outcome.status === "declined") {
        logger.log(
          "[useProgram] reorder rejected — writing directly, which also persists the instanceIds"
        );
        await saveProgram((base) => {
          const next = permute(base);
          return next === base ? null : next;
        });
      }
      // Applied, queued, or written directly — the user's reorder stuck in all
      // three. Only a bail (nothing loaded, signed out) returns false.
      return outcome.status !== "failed";
    },
    [programState, runProgramCommand, saveProgram]
  );

  /**
   * Remove one exercise from a day, through the boundary.
   *
   * Migrated because it is equivalent: the reducer is a pure removal by
   * `instanceId`, exactly what the client did by index. Note this is the
   * remove with NO undo partner — the other one offers an undo that
   * re-inserts the exercise WITH its history and load, and the server's
   * `addExercises` rebuilds from the catalog and can restore neither, so
   * migrating that half while its undo stays a direct write would leave
   * precisely the mixed-mode clobbering the boundary exists to remove.
   *
   * A rejection here means "it is already gone" — the client's view is stale,
   * so it REFETCHES rather than rolling back to a state now known to be wrong.
   * That is a different recovery from the reorder's, and deliberately so: you
   * cannot repair a stale removal by forcing it.
   */
  const removeExerciseFromDay = useCallback(
    async (dayIndex: number, instanceId: string): Promise<boolean> => {
      if (!programState) return false;
      const precondition = workoutDayPrecondition(programState, dayIndex);
      if (!precondition) return false;
      const outcome = await runProgramCommand(
        {
          kind: "removeExercise",
          commandId: generateInstanceId(),
          ...precondition,
          exerciseInstanceId: instanceId,
        },
        (state) => ({
          ...state,
          workouts: state.workouts.map((d, i) =>
            i === dayIndex
              ? {
                  ...d,
                  exercises: d.exercises.filter(
                    (ex) => ex.instanceId !== instanceId
                  ),
                }
              : d
          ),
        }),
        "Couldn’t remove that."
      );
      return changeStands(outcome);
    },
    [programState, runProgramCommand]
  );

  /**
   * Append exercises to a day, through the boundary.
   *
   * An added lift starts at a first weight, as Replace's does: the client
   * takes it from the person's last session of the lift, else seeds it
   * against the profile (`addedLiftWeight`), and sends it, and
   * the reducer takes `weight` as sent, defaulting to 0 only when it is
   * absent. A loaded lift at 0 kg can't be ticked, so an unseeded add would
   * be a lift the person has to type a weight into before the first set.
   *
   * The server derives the name and category from the catalog rather than
   * trusting a client-supplied exercise object, which is the boundary's whole
   * security stance, so only ids and the weight cross the wire.
   */
  const addExercisesToDayCmd = useCallback(
    async (
      dayIndex: number,
      exerciseIds: string[],
      /** Each lift's last session (`lastSetsByExercise` over the saved
       *  workouts Train reads): an added lift starts from it where the
       *  person has one, as an exercise added in a session does
       *  (`addedLiftWeight`, owner 29 November 2026). */
      lastSets?: LastSetsMap
    ): Promise<boolean> => {
      if (!programState || exerciseIds.length === 0) return false;
      const commandId = generateInstanceId();
      const precondition = workoutDayPrecondition(programState, dayIndex);
      if (!precondition) return false;
      const ctx = loadContextFrom(profile);
      // Last time's weight is read at the reps the role gives the lift on
      // this day (engine audit S4), as the reducer's role move then holds.
      const weights = exerciseIds.map((exerciseId) =>
        addedLiftWeight(exerciseId, {
          ...(lastSets ? { lastSets } : {}),
          ...(ctx ? { loadContext: ctx } : {}),
          // The kit the reducer's role move rounds to (Lift18).
          ...(programState.settings?.loadUnit
            ? { unit: programState.settings.loadUnit }
            : {}),
          reps: addedLiftReps(
            exerciseId,
            programState.workouts,
            dayIndex,
            programState.primaryGoal ?? "general",
            toExperience(profile?.experience)
          ),
        })
      );
      const outcome = await runProgramCommand(
        {
          kind: "addExercises",
          commandId,
          ...precondition,
          exercises: exerciseIds.map((exerciseId, n) => ({
            exerciseId,
            weight: weights[n],
          })),
        },
        (state) => {
          const added = state.workouts.map((d, i) =>
            i === dayIndex
              ? {
                  ...d,
                  exercises: [
                    ...d.exercises,
                    ...exerciseIds.map((exerciseId, n) => {
                      const repUnit = repUnitForExerciseId(exerciseId);
                      return normalizeExercise({
                        name: getExerciseById(exerciseId)?.name ?? exerciseId,
                        exerciseId,
                        // Mirror the reducer's deterministic ids so the
                        // optimistic rows and the refetched ones are the same
                        // rows — otherwise React remounts every added item.
                        instanceId: `cmd-${commandId}-${n}`,
                        sets: 3,
                        reps: repUnit === "seconds" ? 30 : ADDED_LIFT_REPS,
                        weight: weights[n],
                        ...(repUnit !== undefined ? { repUnit } : {}),
                      });
                    }),
                  ],
                }
              : d
          );
          // Lift5: each added lift takes its role's numbers, as the reducer
          // gives them.
          return {
            ...state,
            workouts: exerciseIds.reduce(
              (workouts, _id, n) =>
                withRoleNumbers(
                  workouts,
                  dayIndex,
                  `cmd-${commandId}-${n}`,
                  state.primaryGoal ?? "general",
                  toExperience(profile?.experience),
                  undefined,
                  state.settings?.loadUnit,
                  state.settings?.smallPlates === true
                ),
              added
            ),
          };
        },
        "Couldn’t add that."
      );
      return changeStands(outcome);
    },
    [programState, profile, runProgramCommand]
  );

  /**
   * Undo the last removal, through the boundary (P6).
   *
   * Carries no payload beyond the precondition: WHAT to restore is server
   * state. That is the point of the soft delete — the client cannot rebuild a
   * removed exercise's logged history or calibrated load, so an undo that
   * reconstructed it from the catalog would hand back a different exercise
   * wearing the same name. The reducer stashed the original verbatim.
   *
   * No optimistic transform. Restoring locally would mean reconstructing the
   * exercise the client just dropped — exactly the thing it cannot do
   * faithfully — so this one waits for the refetch. An undo tap is rare and
   * deliberate, unlike a drag.
   */
  const restoreRemovedExercise = useCallback(
    async (dayIndex: number): Promise<boolean> => {
      if (!programState) return false;
      const precondition = workoutDayPrecondition(programState, dayIndex);
      if (!precondition) return false;
      const outcome = await runProgramCommand(
        {
          kind: "restoreExercise",
          commandId: generateInstanceId(),
          ...precondition,
        },
        (state) => state,
        "Couldn’t undo that."
      );
      return changeStands(outcome);
    },
    [programState, runProgramCommand]
  );

  /**
   * Swap one exercise for another, through the boundary.
   *
   * The load is calibrated HERE and sent as a bounded scalar. That is the
   * decision that unblocked this site: the reducer previously hard-coded
   * `weight: 0` because it has no profile context, so routing the swap through
   * the boundary would have silently downgraded every replacement to
   * uncalibrated. The alternative was a 15th TS↔JS mirror carrying the
   * variation bank's loadFactor table — data edited twice in this arc alone.
   * The reducer's own note records the reasoning in full.
   *
   * Only the load crosses as a number. The replacement's NAME and CATEGORY are
   * still derived server-side from the catalog, which is the part the
   * boundary's security stance is actually about.
   *
   * A rejection refetches rather than rolling back: "that exercise is no longer
   * in this workout" means the client's view is stale, and re-reading is the
   * only honest answer to that.
   */
  const replaceExerciseInDay = useCallback(
    async (
      dayIndex: number,
      oldInstanceId: string,
      replacementExerciseId: string
    ): Promise<boolean> => {
      if (!programState) return false;
      const day = programState.workouts[dayIndex];
      const old = day?.exercises.find((ex) => ex.instanceId === oldInstanceId);
      if (!old) return false;

      const calibrated = weightAfterExerciseSwap(
        { ...old, weight: planWeightOf(old) },
        replacementExerciseId,
        loadContextFrom(profile)
      );
      const commandId = generateInstanceId();
      const replacementRepUnit = repUnitForExerciseId(replacementExerciseId);
      const unitChanged =
        (old.repUnit === "seconds") !== (replacementRepUnit === "seconds");
      const replacementReps = unitChanged
        ? replacementRepUnit === "seconds"
          ? 30
          : 10
        : old.reps;
      // As light as the slot is this week, with the plan's weight behind it.
      const loads = standInLoads(
        old,
        {
          exerciseId: replacementExerciseId,
          reps: replacementReps,
          movementCategory: calibrated.movementCategory,
        },
        calibrated.weight,
        programState.settings?.smallPlates === true,
        programState.settings?.loadUnit ?? "kg"
      );

      const precondition = workoutDayPrecondition(programState, dayIndex);
      if (!precondition) return false;
      const outcome = await runProgramCommand(
        {
          kind: "replaceExercise",
          commandId,
          ...precondition,
          oldInstanceId,
          replacementExerciseId,
          ...replacementLoads(loads),
        },
        (state) => {
          const replaced = state.workouts.map((d, i) =>
            i === dayIndex
              ? {
                  ...d,
                  exercises: d.exercises.map((ex) =>
                    ex.instanceId === oldInstanceId
                      ? normalizeExercise({
                          name:
                            getExerciseById(replacementExerciseId)?.name ??
                            replacementExerciseId,
                          exerciseId: replacementExerciseId,
                          // The reducer's deterministic id, so the refetch does
                          // not remount the row.
                          instanceId: `cmd-${commandId}`,
                          sets: old.sets,
                          reps: replacementReps,
                          ...loads,
                          movementCategory: calibrated.movementCategory,
                          baseReps: unitChanged
                            ? replacementReps
                            : old.baseReps,
                          progressionType: old.progressionType,
                          ...(!unitChanged && old.repRangeMax !== undefined
                            ? { repRangeMax: old.repRangeMax }
                            : {}),
                          ...(replacementRepUnit !== undefined
                            ? { repUnit: replacementRepUnit }
                            : {}),
                          ...(old.baseSets !== undefined
                            ? { baseSets: old.baseSets }
                            : {}),
                          ...(old.restSeconds !== undefined
                            ? { restSeconds: old.restSeconds }
                            : {}),
                          ...(old.isAccessory !== undefined
                            ? { isAccessory: old.isAccessory }
                            : {}),
                        })
                      : ex
                  ),
                }
              : d
          );
          // Lift5: within a role the slot's numbers stay, but for the
          // replacement's own floors (`withinRoleNumbers`); across one the
          // replacement takes its role's, no more sets than the slot had.
          const replacement = replaced[dayIndex].exercises.find(
            (ex) => ex.instanceId === `cmd-${commandId}`
          );
          const sameRoleFloored =
            replacement && exerciseRole(old) === exerciseRole(replacement)
              ? replaced.map((d, i) =>
                  i !== dayIndex
                    ? d
                    : {
                        ...d,
                        exercises: d.exercises.map((ex) =>
                          ex.instanceId === replacement.instanceId
                            ? withinRoleNumbers(ex)
                            : ex
                        ),
                      }
                )
              : replaced;
          return {
            ...state,
            workouts:
              replacement && exerciseRole(old) !== exerciseRole(replacement)
                ? withRoleNumbers(
                    replaced,
                    dayIndex,
                    `cmd-${commandId}`,
                    state.primaryGoal ?? "general",
                    toExperience(profile?.experience),
                    old.sets,
                    state.settings?.loadUnit,
                    state.settings?.smallPlates === true
                  )
                : sameRoleFloored,
          };
        },
        "Couldn’t swap that."
      );
      return changeStands(outcome);
    },
    [programState, profile, runProgramCommand]
  );

  /** PROGRAM-DELOAD-01 — apply/revert the deload week via the server
   *  `applyProgramCommand` transaction (the packet-18 command boundary;
   *  these are its first client consumers). The server owns the
   *  mutation — the deload transform, the not-already-deloaded /
   *  snapshot-present preconditions, and the receipt-based idempotency
   *  all run in one transaction — so on success we REFETCH the
   *  authoritative doc rather than re-deriving locally (the
   *  tested-copy-vs-running-copy rule). Requires network: unlike the
   *  offline-queued setDocGuarded writers, a callable can't replay,
   *  and a week-load mutation is not something to apply blind. */
  const sendDeloadCommand = useCallback(
    async (kind: "applyDeloadWeek" | "revertDeloadWeek"): Promise<boolean> => {
      if (!user || !programState) return false;
      /**
       * P1d pin 1 — the run half, computed HERE because the template
       * ladders live in RUN_TEMPLATES and `functions/` cannot import it
       * (`raceTemplateIds.js` says so outright). The same division already
       * governs `overrideRunDay`. The server re-checks everything that
       * matters: the day exists, is editable, and is not a race.
       *
       * Sent only on apply — revert restores from the snapshot and needs
       * no payload. Omitted entirely when there is nothing to step down
       * (lift-only users, or a week already at the ladder floors), which
       * is also the shape an older client sends.
       */
      const runSwaps =
        kind === "applyDeloadWeek"
          ? planDeloadWeek(
              programState.runDays ?? [],
              localDateString(new Date())
            ).map((s: DeloadSwap) => ({
              runDayId: String(s.key),
              templateId: s.toTemplateId,
            }))
          : [];
      // M31c: the lift week it is for, as well as its number. Queued
      // offline, a lighter week replayed after a week with no lift trained
      // (which holds the number) would otherwise lighten the next calendar
      // week; the server refuses it (`reductionWeek.ts`). The review's
      // Undo sends the same. The server requires the week; a plan stored
      // with none is held to the number there, so this week's stands in.
      const command = {
        kind,
        // Reuses the bounded safe-alphabet id generator (UUID with a
        // non-crypto fallback) — both shapes satisfy the callable's
        // COMMAND_ID_RE.
        commandId: generateInstanceId(),
        expectedWeekNumber: programState.weekNumber,
        expectedWeekKey: deloadWeekKey(programState) ?? localWeekKey(),
        ...(runSwaps.length > 0 ? { runSwaps } : {}),
      };
      try {
        await sendProgramCommand(command, user.uid);
        const ref = doc(db, "users", user.uid, "programState", PROGRAM_DOC);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const normalized = normalizeProgramState(
            snap.data() as ProgramState,
            { primaryGoal: profile?.primaryGoal }
          );
          setProgramState(migrateProgramState(normalized, localWeekKey()));
        }
        return true;
      } catch (err) {
        // P6: a transport failure is queued for replay rather than lost. The
        // server dedupes on `commandId` inside the transaction, so a command
        // that actually landed before the timeout cannot double-apply on
        // reconnect — which is the property that makes queuing safe at all.
        //
        // A SERVER rejection is not queued: it would fail identically on every
        // flush forever. `failed-precondition` is the live case here — the week
        // may already be deloaded by the time the queue drains.
        if (isTransportFailure(err)) {
          if (enqueueCommand(user.uid, command)) {
            logger.log(`[useProgram] ${kind} queued — offline`);
          } else {
            toast.error("Couldn’t save that change on this device. Try again.");
          }
        } else {
          logger.error(`[useProgram] ${kind} failed`, err);
        }
        return false;
      }
    },
    [user, profile, programState]
  );

  /**
   * RUN-EASE-01 — apply the easier week as ONE command, and report how many
   * runs it actually changed.
   *
   * This was N sequential `overrideRunDay` calls from AdjustWeekSheet. Two
   * problems, both fixed by making it one command: a half-eased week was a
   * reachable state, and there was no route back after the 8-second toast,
   * because that reducer overwrites `templateId` as well as `userOverride`
   * — the client's in-memory list was the only surviving record of what
   * each day had been. `applyEaseWeek` snapshots the pre-ease `runDays`
   * server-side instead, so Undo survives a reload, a sign-out, and a
   * second device.
   *
   * The count is DERIVED from the refetched document rather than assumed
   * from the payload, because the server silently skips a day that has
   * become a race, been completed, or been skipped since the client planned
   * against its cached week. Counting the request would overstate exactly
   * when the athlete is least able to check.
   *
   * Returns the number of runs eased, or null if the command failed (the
   * caller has nothing truthful to say in that case).
   */
  const applyEaseWeek = useCallback(
    async (
      swaps: ReadonlyArray<{ key: string | number; toTemplateId: string }>
    ): Promise<number | null> => {
      if (!user || !programState || swaps.length === 0) return null;
      // The run week it is for: the server holds the easier week, its Undo
      // and its refusal of a second to it (`reductionWeek.ts`). A plan
      // stored with no week is held to the number there, so this week's
      // stands in.
      const weekKey = easeWeekKey(programState) ?? localWeekKey();
      const command = {
        kind: "applyEaseWeek" as const,
        commandId: generateInstanceId(),
        expectedWeekNumber: programState.weekNumber,
        expectedWeekKey: weekKey,
        runSwaps: swaps.map((s) => ({
          runDayId: String(s.key),
          templateId: s.toTemplateId,
        })),
      };
      try {
        await sendProgramCommand(command, user.uid);
        // The server stores the exact pre-ease days in easeSnapshot, so both
        // sides of this count come from one committed document rather than
        // a possibly stale client render. A read straight after the callable
        // can still be the week before it (`awaitProgramState`), so this
        // waits for the document that carries this week's snapshot.
        const next = await awaitProgramState((state) =>
          isSnapshotOfWeek(state.easeSnapshot, {
            key: weekKey,
            number: command.expectedWeekNumber,
          })
        );
        if (!next?.easeSnapshot) return null;
        const after = next.runDays ?? [];
        const before = next.easeSnapshot.runDays;
        // `runDayId` is the id when present and dayIndex otherwise — the
        // same key `applyDeloadRunSwaps` builds its map from.
        const byKey = new Map(
          after.map((rd) => [
            rd.id != null ? String(rd.id) : String(rd.dayIndex),
            rd,
          ])
        );
        const wasByKey = new Map(
          before.map((rd) => [
            rd.id != null ? String(rd.id) : String(rd.dayIndex),
            rd,
          ])
        );
        let landed = 0;
        for (const s of command.runSwaps) {
          const now = byKey.get(s.runDayId);
          const was = wasByKey.get(s.runDayId);
          if (
            now?.templateId === s.templateId &&
            was?.templateId !== s.templateId
          ) {
            landed += 1;
          }
        }
        return landed;
      } catch (err) {
        // Deliberately NOT queued for replay, unlike the deload commands.
        // An easier week is planned against the week the athlete is looking
        // at; replaying it after a rollover would step down a week they
        // never asked about, and the server's week-cursor guard would only
        // catch that once the week number had actually moved.
        logger.error("[useProgram] applyEaseWeek failed", err);
        return null;
      }
    },
    [user, programState, awaitProgramState]
  );

  /**
   * D1 — "My week is crowded": the runs that don't fit come out of the week
   * in one command, skipped with `skipReason: "crowded"`. Queued offline,
   * unlike the easier week: it changes a status and no session, and the
   * server refuses it once the week it was made for has ended.
   */
  const applyCrowdedWeek = useCallback(
    async (runDayIds: readonly string[]): Promise<ProgramOutcome> => {
      if (!programState || runDayIds.length === 0) return FAILED;
      const out = new Set(runDayIds);
      return runProgramCommand(
        {
          kind: "applyCrowdedWeek",
          commandId: generateInstanceId(),
          expectedWeekNumber: programState.weekNumber,
          expectedWeekKey: easeWeekKey(programState) ?? localWeekKey(),
          runDayIds: [...runDayIds],
        },
        (state) => ({
          ...state,
          runDays: cutCrowdedRuns(state.runDays ?? [], out),
        }),
        "Couldn’t change this week."
      );
    },
    [programState, runProgramCommand]
  );

  /** D1 — the runs taken out of a crowded week, put back on their days. */
  const revertCrowdedWeek = useCallback(async (): Promise<ProgramOutcome> => {
    if (!programState) return FAILED;
    return runProgramCommand(
      {
        kind: "revertCrowdedWeek",
        commandId: generateInstanceId(),
        expectedWeekNumber: programState.weekNumber,
        expectedWeekKey: easeWeekKey(programState) ?? localWeekKey(),
      },
      (state) => ({
        ...state,
        runDays: restoreCrowdedRuns(state.runDays ?? []),
      }),
      "Couldn’t put those runs back."
    );
  }, [programState, runProgramCommand]);

  /** RUN-EASE-01 — restore the pre-ease week from the server snapshot. */
  const revertEaseWeek = useCallback(async (): Promise<{
    ok: boolean;
    message?: string;
  }> => {
    if (!user || !programState) return { ok: false };
    try {
      await sendProgramCommand(
        {
          kind: "revertEaseWeek" as const,
          commandId: generateInstanceId(),
          expectedWeekNumber: programState.weekNumber,
          expectedWeekKey: easeWeekKey(programState) ?? localWeekKey(),
        },
        user.uid
      );
      await refetchProgramState();
      return { ok: true };
    } catch (err) {
      logger.error("[useProgram] revertEaseWeek failed", err);
      /* Hand the server's own sentence back, when it wrote one.
         `failed-precondition` here is not a fault — it is the ordering
         rule declining a step and saying which one to take instead
         ("Undo the deload week first, then the easier week."). Reporting
         that as a generic "couldn't undo" would hide the one piece of
         information that makes the refusal actionable, which is the same
         dishonest-copy failure the rest of this feature exists to remove.
         Every other failure keeps the caller's generic message. */
      const code = (err as { code?: string } | null)?.code;
      const message = (err as { message?: string } | null)?.message;
      if (
        typeof code === "string" &&
        code.endsWith("failed-precondition") &&
        typeof message === "string" &&
        message.trim().length > 0
      ) {
        return { ok: false, message: stripCallablePrefix(message) };
      }
      return { ok: false };
    }
  }, [user, programState, refetchProgramState]);

  /* ─── Training blocks (Blk2) ─────────────────────────────────────
     A block owns the lift prescription for its duration. Start and
     release are ONE `saveProgram` each, because the block, the focus and
     the workouts all live on the same document — Firestore's own
     single-document guarantee replaces a transaction, and two active
     blocks are structurally impossible rather than merely guarded.

     Neither writer touches the profile. `profile.primaryGoal` holds the
     user's STANDING focus, which is what `goalBefore` restores from — so
     the mirror rule is satisfied by having no mirror to go stale, not by
     keeping two copies in step. And neither writes
     `profile.weeklyWorkoutsTarget`: it feeds `expectedDayCount`, so a
     block target of 2 on a 4-day plan would send the user's next
     unrelated settings save down the REBUILD branch with
     `liftDaysChanged` false, silently regenerating a 2-day programme
     with no loss-disclosing confirm. ── */

  const startTrainingBlock = useCallback(
    async (input: {
      focus: PrimaryGoal;
      pace: BlockPace;
      durationWeeks: BlockDurationWeeks;
      startDate: string;
      anchorExerciseIds?: string[];
      why?: string;
    }): Promise<boolean> => {
      if (!programState || programState.trainingBlock) return false;
      // A run-only athlete has no prescription for a block to own.
      if (programState.workouts.length === 0) return false;
      // P6: through the boundary. Only the user's actual CHOICES cross the
      // wire — the block's id, `goalBefore`, amnesty counter,
      // `weeklyLiftTarget` and `createdAt` are all derived by the reducer
      // from server-read state, so a client cannot grant itself amnesty
      // weeks or claim a `goalBefore` that was never its focus. The
      // represcribe runs server-side too (functions/lib/represcribe.js,
      // pinned by represcribe.cross.test.ts) — sending the represcribed
      // workouts would be the whole-document write the boundary refuses.
      const outcome = await runProgramCommand(
        {
          kind: "startTrainingBlock",
          commandId: generateInstanceId(),
          focus: input.focus,
          pace: input.pace,
          durationWeeks: input.durationWeeks,
          startDate: input.startDate,
          ...(input.anchorExerciseIds?.length
            ? { anchorExerciseIds: input.anchorExerciseIds.slice(0, 3) }
            : {}),
          ...(input.why === undefined ? {} : { why: input.why }),
        },
        // Optimistic: the same transform, from the same shared rule. The
        // block object itself is left to the refetch — its id embeds the
        // server's `now`, and inventing a local one would show a value that
        // is about to be replaced. A block with the focus the week already
        // has changes nothing (Lift4), as in the reducer.
        (state) => ({
          ...state,
          primaryGoal: input.focus,
          workouts:
            input.focus === (state.primaryGoal ?? "general")
              ? state.workouts
              : represcribeWorkouts(
                  state.workouts,
                  input.focus,
                  toExperience(profile?.experience),
                  state.settings?.loadUnit,
                  state.settings?.smallPlates === true
                ),
        }),
        "Couldn’t start that block."
      );
      return changeStands(outcome);
    },
    [programState, profile, runProgramCommand]
  );

  /**
   * End the active block and hand the prescription back to the user's
   * standing focus. Applying the same transform with `goalBefore` IS the
   * inverse — there is no snapshot to restore, so a slot added, removed or
   * swapped mid-block needs no special case.
   *
   * Loads are deliberately NOT rewound. By release the progression engine
   * has been climbing from the stepped-down weight for weeks, so the
   * current load is the truth; `scaleLoadForReps` re-applies only if the
   * restored target is HIGHER.
   */
  const releaseTrainingBlock = useCallback(async (): Promise<boolean> => {
    const block = programState?.trainingBlock;
    if (!programState || !block) return false;
    const outcome = await runProgramCommand(
      { kind: "releaseTrainingBlock", commandId: generateInstanceId() },
      // Applying the same transform with `goalBefore` IS the inverse, which
      // is why there is no snapshot to restore. A legacy un-owned block
      // never represcribed anything, so releasing it must not retroactively
      // rewrite a prescription it never owned, and a block that hands back
      // the focus it had changes nothing.
      (state) => {
        const next = {
          ...state,
          primaryGoal: block.goalBefore,
          workouts:
            block.owned &&
            block.goalBefore !== (state.primaryGoal ?? block.focus)
              ? represcribeWorkouts(
                  state.workouts,
                  block.goalBefore,
                  toExperience(profile?.experience),
                  state.settings?.loadUnit,
                  state.settings?.smallPlates === true
                )
              : state.workouts,
        };
        delete next.trainingBlock;
        return next;
      },
      "Couldn’t end that block."
    );
    return changeStands(outcome);
  }, [programState, profile, runProgramCommand]);

  /**
   * End the block but KEEP its focus as the user's programme focus — the
   * review's "keep this focus, no block" outcome. The prescription stays
   * exactly as the block left it, so there is nothing to re-derive.
   *
   * The focus becomes the person's own on the profile too (H22): a Lift
   * plan save builds from `profile.primaryGoal` (`savedLiftPlan`), so with
   * the focus from before the block left there, the next save, even a
   * kit-only one, wrote it back, and nutrition's lift phase with it. The
   * server writes the profile in the command's own transaction; the app's
   * copy takes it here, as the plan's does, and offline the write waits on
   * the device beside the queued command.
   */
  const keepTrainingBlockFocus = useCallback(async (): Promise<boolean> => {
    const block = programState?.trainingBlock;
    if (!block) return false;
    const outcome = await runProgramCommand(
      { kind: "endTrainingBlockKeepingFocus", commandId: generateInstanceId() },
      (state) => {
        const next = { ...state, primaryGoal: block.focus };
        delete next.trainingBlock;
        return next;
      },
      "Couldn’t end that block."
    );
    if (!changeStands(outcome)) return false;
    if (profile?.primaryGoal !== block.focus)
      await updateProfile({ primaryGoal: block.focus });
    return true;
  }, [programState, profile, runProgramCommand, updateProfile]);

  /**
   * Adopt a pre-Blk2 block that was still open when Blk2 shipped.
   *
   * Idempotent by construction: gated on there being no live block, so a
   * second call after the first write is a no-op. Writes `owned: false`,
   * which is what stops the adopted block ever represcribing anything —
   * on adoption or on release.
   */
  const adoptLegacyTrainingBlock = useCallback(
    async (legacy: TrainingBlock): Promise<boolean> => {
      if (!programState || programState.trainingBlock) return false;
      if (programState.workouts.length === 0) return false;
      try {
        const saved = await saveProgram((base) => {
          if (base.trainingBlock || base.workouts.length === 0) return null;
          return {
            ...base,
            trainingBlock: legacyToActiveBlock(
              legacy,
              base.primaryGoal ?? profile?.primaryGoal ?? "general"
            ),
          };
        });
        return saved !== null;
      } catch {
        return false;
      }
    },
    [programState, profile, saveProgram]
  );

  const applyDeloadWeek = useCallback(
    () => sendDeloadCommand("applyDeloadWeek"),
    [sendDeloadCommand]
  );

  const revertDeloadWeek = useCallback(
    () => sendDeloadCommand("revertDeloadWeek"),
    [sendDeloadCommand]
  );

  /** Run9 phase-3 (Slice DE) — re-anchor the race plan to today, keeping the
   *  race date. Regenerates from today so the weeks-to-race delta (shrinking
   *  as time passes) drives the generator: a tight gap yields `compressed`,
   *  below the taper-safe floor it yields the finish-safely shape (belowFloor).
   *  Plans no run before today and keeps the week's own days before it, and
   *  its done, moved and swapped days, as the save does (Run19,
   *  `planWeekFromToday`), so the current week's completions survive the
   *  regen. Clears the server-written fell-behind flag if present — but
   *  works WITHOUT it too, since the in-tab Realign banner can be triggered
   *  any time the user feels behind.
   *
   *  Returns what happened. When it landed, the timing + weeks left, so the
   *  caller can toast the right copy; a refusal is said here, once, and the
   *  caller says nothing. A refusal carries no timing, so no screen can
   *  announce it as a realigned plan. */
  const realignRacePlan = useCallback(async (): Promise<RealignOutcome> => {
    const refuse = (reason: string): RealignOutcome => {
      rejectedToast("Couldn’t realign your plan.", reason);
      return { status: "declined", reason };
    };
    if (!programState || !profile) return { status: "failed" };
    if (profile.runMode !== "race_prep" || !profile.raceGoal)
      return refuse("There’s no race on your plan.");
    // RUN-H1: realign re-plans race-training weeks; it is meaningless during an
    // active recovery window (the race is done) and would regenerate a race
    // plan that drops the recovery phase. The fell-behind prompt that triggers
    // realign is already suppressed during recovery, but guard explicitly so
    // recovery exit stays a deliberate decision (resolveRecoveryExit).
    const inRecovery = "You’re in recovery after your race.";
    if (isInRecoveryOn(programState.runPlan, localDateString())) {
      return refuse(inRecovery);
    }
    // R3: a race that has already passed (recovery ended, raceGoal not yet
    // server-cleared at recoveryEndDate + 7d) must not be realigned —
    // regenerating would produce a phantom plan dated in the past. Leave it for
    // the race's own ending, as refreshRunSchedule and the rollovers do.
    if (localDateString() > profile.raceGoal.targetDate) {
      return refuse("Your race date has passed.");
    }
    // Built against the live document. A realign is a re-anchor to today,
    // and the week position it carries must be the store's: computed from
    // the render it was tapped on, a realign that overlapped the rollover
    // was refused, and repaired only by tapping again.
    const raceGoal = profile.raceGoal;
    const read = await resolveLayoff();
    let planned: ProgramState["runPlan"];
    let saved: ProgramState | null;
    try {
      saved = await saveProgram((base) => {
        const today = localDateString();
        if (isInRecoveryOn(base.runPlan, today)) return null;
        // The week a return from a break rebuilds by itself, too
        // (`rebuiltOnReturn`).
        const rebuilt = rebuiltFromToday(
          base,
          { ...profile, raceGoal },
          today,
          read.layoff,
          read.runs
        );
        if (!rebuilt) return null;
        planned = rebuilt.runPlan;
        const next = { ...rebuilt };
        delete next.pendingFellBehindPrompt;
        return next;
      });
    } catch {
      // saveProgram has already said what went wrong.
      return { status: "failed" };
    }
    // Not written: the live plan went into recovery since this screen drew.
    if (!saved || !planned) return refuse(inRecovery);
    const timing: RaceTiming = planned.belowFloor
      ? "below-floor"
      : // B4: a runner ready for the few weeks runs the ordinary plan in them.
        planned.compressed && !planned.blockInputs?.readyShort
        ? "compressible"
        : "healthy";
    logger.log(
      `[realign] re-anchored race plan from today — timing=${timing}, ` +
        `totalWeeks=${planned.totalWeeks}, belowFloor=${!!planned.belowFloor}`
    );
    return {
      status: "applied",
      timing,
      weeksLeft: raceTrainingWeeks({
        currentDate: localDateString(),
        targetDate: raceGoal.targetDate,
      }),
    };
  }, [programState, profile, saveProgram, resolveLayoff]);

  /**
   * D2: "Something hurts", "I'm ill", "Better", "The same" and "Worse", in
   * one save on the live plan (`changedPause`). A health detail, so it is
   * written only for an account that has agreed to those being stored
   * (docs/data-model.md). Never queued: offline, the save fails and says so.
   */
  const changeRunPause = useCallback(
    async (change: RunPauseChange): Promise<PauseOutcome> => {
      const refuse = (reason: string) =>
        declineWithReason("Couldn’t change your runs.", reason) as PauseOutcome;
      if (!programState || !profile) return { status: "failed" };
      if (!hasCurrentHealthConsent(profile.healthDataConsent))
        return refuse(PAUSE_REFUSED.consent);
      const read = await resolveLayoff();
      if (change.kind === "better" && !read.runs)
        return refuse(PAUSE_REFUSED.noRuns);
      const today = localDateString();
      let before = programState;
      let saved: ProgramState | null;
      try {
        saved = await saveProgram((base) => {
          before = base;
          return changedPause(base, profile, change, {
            today,
            recentLayoff: read.layoff,
            recentRuns: read.runs,
          });
        });
      } catch {
        // saveProgram has already said what went wrong.
        return { status: "failed" };
      }
      return saved
        ? {
            status: "applied",
            saved: pauseSavedAs(change, before, saved, today),
          }
        : refuse(PAUSE_REFUSED.notNow);
    },
    [programState, profile, saveProgram, resolveLayoff]
  );

  /**
   * D3: say the race ahead will be run easy, or take that back
   * (`easyRace.ts`). Choosing it answers the weekly check's prompt too, so
   * both land in one save. Held to the race on the profile: with none, there
   * is nothing to run easy.
   */
  const setRaceEasy = useCallback(
    async (easy: boolean): Promise<ProgramOutcome> => {
      const raceDate =
        profile?.runMode === "race_prep" ? profile.raceGoal?.targetDate : null;
      if (!programState || !raceDate) return FAILED;
      try {
        const saved = await saveProgram((base) => {
          const next = { ...base };
          delete next.easyRaceOn;
          if (!easy) return next;
          delete next.pendingFellBehindPrompt;
          return { ...next, easyRaceOn: raceDate };
        });
        return saved ? APPLIED : FAILED;
      } catch {
        // saveProgram has already said what went wrong.
        return FAILED;
      }
    },
    [programState, profile, saveProgram]
  );

  /**
   * E2: do this week again, or take that back. The week's runs stay as they
   * are; the rollover holds the next one (`ladderChoice.ts`).
   */
  const repeatRunWeek = useCallback(
    async (repeat: boolean): Promise<ProgramOutcome> => {
      if (!programState || !profile) return FAILED;
      try {
        const saved = await saveProgram((base) =>
          withWeekRepeated(base, profile, localDateString(), repeat)
        );
        return saved
          ? APPLIED
          : declineWithReason(
              "Couldn’t repeat this week.",
              "Open your plan again, then try once more."
            );
      } catch {
        // saveProgram has already said what went wrong.
        return FAILED;
      }
    },
    [programState, profile, saveProgram]
  );

  /**
   * E2: after three weeks away, start a few stages back or where they left
   * off, this week's runs built again from today (`ladderReturn.ts`).
   */
  const returnToStage = useCallback(
    async (choice: ReturnStage, daysAway: number): Promise<ProgramOutcome> => {
      if (!programState || !profile) return FAILED;
      const read = await resolveLayoff();
      try {
        const saved = await saveProgram((base) =>
          withReturnStage(base, profile, choice, daysAway, {
            today: localDateString(),
            recentLayoff: read.layoff,
            recentRuns: read.runs,
          })
        );
        return saved
          ? APPLIED
          : declineWithReason(
              "Couldn’t change your stage.",
              "Open your plan again, then try once more."
            );
      } catch {
        // saveProgram has already said what went wrong.
        return FAILED;
      }
    },
    [programState, profile, saveProgram, resolveLayoff]
  );

  // Week navigation
  const viewWeek = useCallback((historyIndex: number | null) => {
    setViewingHistoryIndex(historyIndex);
  }, []);

  const viewedWorkouts =
    viewingHistoryIndex !== null
      ? (programState?.weekHistory?.[viewingHistoryIndex]?.workouts ?? null)
      : null;

  const viewedWeekNumber =
    viewingHistoryIndex !== null
      ? (programState?.weekHistory?.[viewingHistoryIndex]?.weekNumber ?? null)
      : null;

  const prescription = programState
    ? generateWeekPrescription(programState.weekNumber)
    : null;

  // The plan as it is drawn and a session opens on it: one object until
  // something in it changes, as the stored one is.
  const drawn = useMemo(
    () =>
      programState && profile
        ? withLegsBeforeRace(
            repairRunPrescriptions(programState, profile, today),
            profile.weekSchedule,
            today
          )
        : programState,
    [programState, profile, today]
  );

  return {
    programState: drawn,
    prescription,
    loading,
    /** Refresh canonical state after a queued command is replayed. */
    refreshProgram: refetchProgramState,
    /** Whether the plan can be acted on. `loading` turns false on the
     *  cached copy, which is right to show but can be behind the server, so
     *  a write built on it may be refused. "ready" once the server's copy
     *  has been read and migrated for this account (`mirrorReady`, which
     *  the week rollovers wait on too); "failed" if that read failed. */
    readiness: (mirrorReady
      ? "ready"
      : loadFailed
        ? "failed"
        : "pending") as ProgramReadiness,
    completeWorkoutDay,
    skipWorkoutDay,
    setNextWorkout,
    advanceToNextWeek,
    easeBackIn: easeBackInAfterBreak,
    updateSettings,
    regenerateProgram,
    saveProgram,
    reorderDayExercises,
    removeExerciseFromDay,
    addExercisesToDayCmd,
    replaceExerciseInDay,
    restoreRemovedExercise,
    markManualComplete,
    unmarkManualComplete,
    skipRunDay,
    restoreRunDay,
    restoreWorkoutDay,
    moveRunDay,
    carryRunToMonday,
    undoCarriedRun,
    overrideRunDay,
    refreshRunSchedule,
    skipRecoveryEarly,
    dismissFellBehindPrompt,
    startTrainingBlock,
    adoptLegacyTrainingBlock,
    releaseTrainingBlock,
    keepTrainingBlockFocus,
    applyDeloadWeek,
    revertDeloadWeek,
    applyEaseWeek,
    revertEaseWeek,
    applyCrowdedWeek,
    revertCrowdedWeek,
    changeRunPause,
    setRaceEasy,
    repeatRunWeek,
    returnToStage,
    realignRacePlan,
    /** Run15 packet — exposed so the FellBehindSheet copy can match the
     *  plan realign will actually produce (the answer to the same read
     *  every rebuild waits for; never a second read). */
    recentLayoff,
    /** The recent runs that read found, for the race plan's weeks ahead. */
    recentRuns,
    viewWeek,
    viewingHistoryIndex,
    viewedWorkouts,
    viewedWeekNumber,
  };
}
