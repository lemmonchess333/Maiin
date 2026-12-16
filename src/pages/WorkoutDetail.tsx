/**
 * `/workout/:workoutId` — a saved lift session you can return to.
 *
 * Runs have had `/run/:runId` since the run surface shipped. Lifts had
 * nothing: History's lifting section is aggregates only (volume chart, heat
 * map, two stat cards), the per-entry list was removed by product call on
 * 2026-07-04, and Home's day card taps through for runs but not for lifts.
 * So no surface in Tropos showed you one saved lift session.
 *
 * That gap had a second, sharper consequence. Sharing a workout was a
 * ONE-SHOT: the post-completion screen was the only surface that could do
 * it, so missing that moment made a session unshareable forever. That
 * matters most to a user whose saved default is "never": nothing of theirs
 * is posted automatically, and this page is how they post one old session
 * later. It is what makes that default safe to pick.
 *
 * It also removes the reason two share controls used to sit on the
 * completion screen BEFORE the save ran: "Share to circle" published a
 * `session_completed` event and "Share Workout" exported a card, while
 * "Save Workout" was a different button entirely. Share to circle → Close
 * without saving left a Circle post claiming a session with no record
 * behind it. Sharing from a record that already exists cannot do that.
 *
 * Fetch mirrors `RunDetail` exactly (useParams + one-shot getDoc) rather
 * than reading `useWorkouts()`'s in-memory list, which holds only the newest
 * 50 and would 404 on an older session or on a cold deep-link before the
 * snapshot resolves.
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { Link, useParams, useNavigate, useLocation } from "react-router-dom";
import { trainingHistoryReturnTo } from "@/lib/trainingHistory";
import { goBackOr } from "@/lib/backNavigation";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Bookmark,
  Share2,
  Users,
  Check,
  Dumbbell,
  RotateCcw,
} from "lucide-react";

import { useAuth, useUid } from "@/lib/auth";
import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { parseLocalDate } from "@/lib/dateHelpers";
import {
  countFigure,
  durationFigure,
  setsFigure,
  workFigure,
} from "@/lib/liftFigures";
import {
  SET_TYPE_COPY,
  asSetType,
  setBadge,
  setName,
} from "@/features/program/setLabels";
import { EMPTY_WORKOUT_PATH } from "@/features/program/emptyWorkout";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import Collapse from "@/components/ui/Collapse";
import { IconButton } from "@/components/ui/IconButton";
import { EmptyState } from "@/components/ui/EmptyState";
import SectionHeading from "@/components/ui/SectionHeading";
import StatFigure from "@/components/ui/StatFigure";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import CircuitRecord from "@/components/circuit/CircuitRecord";
import { workoutCircuit } from "@/features/circuit/savedCircuit";
import SetTypeChip from "@/components/workout/SetTypeChip";
import SupersetTag from "@/components/workout/SupersetTag";
import SessionMuscleMapCard from "@/components/workout/SessionMuscleMapCard";
import { buildSessionMuscleMap } from "@/lib/sessionMuscleMap";
import type { WorkoutExerciseComparison } from "@/lib/workoutBests";

import SessionLoadState from "@/components/session/SessionLoadState";
import { useSessionDoc } from "@/hooks/useSessionDoc";
import DeleteSessionAction from "@/components/session/DeleteSessionAction";
import { workoutExercisesToRoutine } from "@/lib/savedRoutines";

import { useLiftUnit } from "@/hooks/useLiftUnit";
import { liftUnitLabel, loadIn, type LiftUnit } from "@/lib/liftLoad";
import { formatKitLoad } from "@/features/program/loadSteps";
import { isBodyweightExerciseId } from "@/lib/exercises";
import { useCustomExercises } from "@/lib/customExercises";
import {
  workoutTonnageKg,
  workoutTitle,
  type Workout,
} from "@/hooks/useWorkouts";

/* Secondary sheets load only when opened: most visits to this page only read it. */
const CorrectWorkoutSheet = lazyRetry(
  () => import("@/components/workout/CorrectWorkoutSheet")
);
const ShareCardSheet = lazyRetry(
  () => import("@/components/share/ShareCardSheet")
);
const CircleShareSheet = lazyRetry(
  () => import("@/components/social/CircleShareSheet")
);
const WorkoutFeedShareSheet = lazyRetry(
  () => import("@/components/workout/WorkoutFeedShareSheet")
);
const SaveRoutineSheet = lazyRetry(
  () => import("@/components/social/SaveRoutineSheet")
);

/** Working sets only. Warm-ups are logged on the same list but are not the
 *  session's work, and counting them inflates every set total on the page —
 *  the same filter `SessionCompleteScreen` applies to its sets figure. A set
 *  saved before set types were recorded is a working set, as the export
 *  has always read it. */
function workingSets(ex: Workout["exercises"][number]) {
  return (ex.sets ?? [])
    .filter((s) => s.type !== "warmup")
    .map((s) => ({ ...s, type: s.type ?? "working" }));
}

function warmupSets(ex: Workout["exercises"][number]) {
  return (ex.sets ?? []).filter((s) => s.type === "warmup");
}

/** What a set did, as the workout screen writes it: "60 kg × 8", "+10 kg × 8"
 *  for weighted bodyweight, a hold's seconds, or a bodyweight set's reps. */
function setResult(
  set: { reps: number; weightKg: number },
  timed: boolean,
  unit: LiftUnit,
  exerciseId: string | undefined
): { shown: string; spoken: string } {
  const reps = set.reps || 0;
  if (timed) return { shown: `${reps} s`, spoken: `${reps} seconds` };
  const repWord = reps === 1 ? "rep" : "reps";
  if (!(set.weightKg > 0)) {
    return { shown: `${reps} ${repWord}`, spoken: `${reps} ${repWord}` };
  }
  const added = isBodyweightExerciseId(exerciseId) ? "+" : "";
  const load = formatKitLoad(set.weightKg, unit, exerciseId);
  return {
    shown: `${added}${load} × ${reps}`,
    spoken: `${added ? "plus " : ""}${load}, ${reps} ${repWord}`,
  };
}

function formatComparisonDelta(
  cmp: WorkoutExerciseComparison,
  unit: LiftUnit
): string {
  if (cmp.timed) {
    if (cmp.repsDelta > 0) return `+${cmp.repsDelta} s vs last`;
    if (cmp.repsDelta < 0) return `−${Math.abs(cmp.repsDelta)} s vs last`;
    return "Matched last session";
  }
  if (cmp.currentTopWeightKg > 0 && cmp.previousTopWeightKg > 0) {
    if (cmp.weightDeltaKg !== 0) {
      const displayDelta =
        Math.round(loadIn(Math.abs(cmp.weightDeltaKg), unit) * 10) / 10;
      const sign = cmp.weightDeltaKg > 0 ? "+" : "−";
      return `${sign}${displayDelta} ${liftUnitLabel(unit)} top set vs last`;
    }
    if (cmp.repsDelta > 0) {
      return `+${cmp.repsDelta} ${cmp.repsDelta === 1 ? "rep" : "reps"} vs last`;
    }
    if (cmp.repsDelta < 0) {
      const abs = Math.abs(cmp.repsDelta);
      return `−${abs} ${abs === 1 ? "rep" : "reps"} vs last`;
    }
    return "Matched last session";
  }
  if (cmp.repsDelta > 0) {
    return `+${cmp.repsDelta} ${cmp.repsDelta === 1 ? "rep" : "reps"} vs last`;
  }
  if (cmp.repsDelta < 0) {
    const abs = Math.abs(cmp.repsDelta);
    return `−${abs} ${abs === 1 ? "rep" : "reps"} vs last`;
  }
  return "Matched last session";
}

/** One exercise of the saved session: its drawing and name, then each set
 *  with the badge the workout screen gave it, so a drop set reads "D" here
 *  as it did there (setLabels). */
function ExerciseRecord({
  exercise,
  bests,
  comparison,
  muscleGroup,
  highlighted = false,
  onToggleHighlight,
}: {
  exercise: Workout["exercises"][number];
  /** Its sets that were new bests, by their place in the list below. */
  bests?: ReadonlySet<number>;
  /** Top-set comparison against the previous session that included this lift. */
  comparison?: WorkoutExerciseComparison;
  /** Resolved muscle group for cross-highlighting on the dual body figure. */
  muscleGroup?: string;
  highlighted?: boolean;
  onToggleHighlight?: () => void;
}) {
  const sets = workingSets(exercise);
  const warmups = warmupSets(exercise);
  const [showWarmups, setShowWarmups] = useState(false);
  const timed = exercise.repUnit === "seconds";
  const liftUnit = useLiftUnit();
  const hasBest = Boolean(bests && bests.size > 0);
  return (
    <Card
      padded={false}
      tone="flat"
      className={cn(
        "@container overflow-hidden transition-shadow",
        highlighted && "ring-2 ring-lifting"
      )}
    >
      {/* At larger text sizes the drawing gives way to the exercise name.
          A long one-word name
          breaks rather than running out of the card. Wide-first. The row
          opens the exercise's own history, as an exercise name does
          wherever else it is listed. */}
      <Link
        to={`/history/exercise/${encodeURIComponent(exercise.exerciseName)}`}
        className="flex items-center gap-3 p-3 transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <ExerciseThumb
          exerciseId={exercise.exerciseId}
          size="sm"
          className="@max-[12rem]:hidden"
        />
        <div className="min-w-0 flex-1">
          {exercise.superset !== undefined && (
            <SupersetTag group={exercise.superset} className="mb-0.5" />
          )}
          <h3 className="text-base font-semibold text-foreground text-balance break-words hyphens-auto">
            {exercise.exerciseName}
          </h3>
          <p className="text-sm text-muted-foreground font-mono tabular-nums">
            {sets.length} {sets.length === 1 ? "set" : "sets"}
          </p>
        </div>
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      </Link>
      {(comparison || (muscleGroup && onToggleHighlight)) && (
        <div className="border-t border-border/40 px-3 py-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {comparison ? (
              <p
                data-testid="exercise-comparison-line"
                className={cn(
                  "text-xs font-medium font-mono tabular-nums",
                  hasBest ? "text-achievement-strong" : "text-muted-foreground"
                )}
              >
                {formatComparisonDelta(comparison, liftUnit)}
              </p>
            ) : (
              <span />
            )}
            {muscleGroup && onToggleHighlight && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={highlighted}
                aria-label={`Highlight ${muscleGroup} on muscle map`}
                onClick={() => {
                  haptic("select");
                  onToggleHighlight();
                }}
                className={cn(
                  "-my-2 min-h-[44px] gap-1.5 rounded-lg px-2 text-xs font-semibold",
                  highlighted
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full",
                    highlighted ? "bg-lifting" : "bg-lifting/60"
                  )}
                />
                {muscleGroup}
              </Button>
            )}
          </div>
          {comparison && (
            <div
              aria-hidden="true"
              className="relative h-1.5 w-full rounded-full track-cut overflow-hidden"
            >
              <div
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  hasBest ? "bg-achievement" : "bg-lifting"
                )}
                style={{ width: `${comparison.currentPct}%` }}
              />
              <div
                className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground/60"
                style={{ left: `${comparison.previousPct}%` }}
              />
            </div>
          )}
        </div>
      )}
      {warmups.length > 0 && (
        <div className="border-t border-border/40 px-3 py-1">
          <Button
            type="button"
            variant="ghost"
            size="md"
            aria-expanded={showWarmups}
            onClick={() => setShowWarmups((open) => !open)}
            className="-ml-2 min-h-11 px-2 text-xs text-muted-foreground"
            rightIcon={
              <ChevronDown
                aria-hidden="true"
                className={`size-3.5 transition-transform ${showWarmups ? "rotate-180" : ""}`}
              />
            }
          >
            {showWarmups
              ? "Hide warm-ups"
              : `Show ${warmups.length} ${warmups.length === 1 ? "warm-up" : "warm-ups"}`}
          </Button>
          <Collapse open={showWarmups}>
            <ol className="mt-1 space-y-1 pb-1.5">
              {warmups.map((set, i) => {
                const result = setResult(
                  set,
                  timed,
                  liftUnit,
                  exercise.exerciseId
                );
                return (
                  <li
                    key={i}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 text-muted-foreground"
                  >
                    <SetTypeChip type="warmup" label="W" />
                    <span
                      aria-hidden="true"
                      className="text-sm font-medium font-mono tabular-nums"
                    >
                      {result.shown}
                    </span>
                    <span className="sr-only">
                      {`Warm-up ${i + 1}: ${result.spoken}`}
                    </span>
                  </li>
                );
              })}
            </ol>
          </Collapse>
        </div>
      )}
      {sets.length > 0 && (
        <ol className="border-t border-border/40">
          {sets.map((set, i) => {
            const type = asSetType(set.type);
            const result = setResult(set, timed, liftUnit, exercise.exerciseId);
            const kind =
              type === "dropset" || type === "failure"
                ? `, ${SET_TYPE_COPY[type].name.toLowerCase()}`
                : "";
            const rpe =
              typeof set.rpe === "number" &&
              Number.isFinite(set.rpe) &&
              set.rpe > 0
                ? Number.isInteger(set.rpe)
                  ? String(set.rpe)
                  : set.rpe.toFixed(1)
                : null;
            return (
              /* The result drops under the set's badge when the two no
                 longer fit (larger text), and wraps at its spaces, rather
                 than stacking "60 kg × 8" a piece a line beside it. */
              <li
                key={i}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/40 px-3 py-1.5 last:border-b-0"
              >
                <SetTypeChip type={type} label={setBadge(sets, i)} />
                <span
                  aria-hidden="true"
                  className="text-base font-semibold font-mono tabular-nums text-foreground"
                >
                  {result.shown}
                </span>
                {rpe && (
                  <span
                    aria-hidden="true"
                    className="text-xs font-medium font-mono tabular-nums text-muted-foreground"
                  >
                    RPE {rpe}
                  </span>
                )}
                <span className="sr-only">
                  {`${setName(sets, i)}${kind}: ${result.spoken}${rpe ? `, RPE ${rpe}` : ""}${bests?.has(i) ? ", a new best" : ""}`}
                </span>
                {/* Gold means a new best and nothing else (DS3), marked
                    as the workout screen's tick marks it. */}
                {bests?.has(i) && (
                  <span
                    aria-hidden="true"
                    className="ml-auto text-micro font-semibold text-achievement-strong"
                  >
                    Best
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {/* The note the lifter typed during the session. This is the point
          of keeping it: "Level 8, 6.0 incline" is the machine setting they
          want back next time, and until now it was discarded on Finish.
          Absent on every session logged before notes were persisted, so
          the row simply does not render rather than showing an empty
          label. */}
      {exercise.notes && (
        <p className="border-t border-border/40 px-3 py-2 text-sm text-muted-foreground">
          {exercise.notes}
        </p>
      )}
    </Card>
  );
}

export default function WorkoutDetail() {
  const { workoutId } = useParams<{ workoutId: string }>();
  const uid = useUid();
  // A route/account change must clear the prior record and its share state
  // immediately, including while the next read is pending or fails.
  return (
    <WorkoutDetailContent key={JSON.stringify([uid ?? undefined, workoutId])} />
  );
}

function WorkoutDetailContent() {
  const { workoutId } = useParams<{ workoutId: string }>();
  const navigate = useNavigate();
  const historyReturnTo = trainingHistoryReturnTo(useLocation().state);
  const { user, profile } = useAuth();
  useCustomExercises(user?.uid);
  const liftUnit = useLiftUnit();

  const {
    status,
    data: workout,
    retry,
  } = useSessionDoc<Workout & { id: string }>(user?.uid, "workouts", workoutId);
  const [cardOpen, setCardOpen] = useState(false);
  const [circleOpen, setCircleOpen] = useState(false);
  const [feedOpen, setFeedOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [routineOpen, setRoutineOpen] = useState(false);
  /** Set optimistically once a feed post lands so the button flips to its
   *  "shared" state without a refetch. It belongs to the loaded doc it was
   *  set against: a fresh read (a retry, a correction) supersedes it and the
   *  doc's own `sharedActivityId` shows again, so no effect has to re-seed
   *  it. */
  /* The sets that were new bests and top-set comparisons against the last
     session for each lift (`loadWorkoutInsights`), from the single history
     read. Kept against the doc they were worked out for. */
  const [insights, setInsights] = useState<{
    doc: Workout & { id: string };
    sets: Map<number, Set<number>>;
    comparisons: Map<number, WorkoutExerciseComparison>;
  } | null>(null);
  const [selectedMuscleGroup, setSelectedMuscleGroup] = useState<string | null>(
    null
  );
  const [highlightedExerciseIdx, setHighlightedExerciseIdx] = useState<
    number | null
  >(null);
  const uid = user?.uid;
  useEffect(() => {
    if (!uid || !workout) return;
    let live = true;
    import("@/lib/workoutBests")
      .then(({ loadWorkoutInsights }) => loadWorkoutInsights(uid, workout))
      .then(({ bests, comparisons }) => {
        if (live) setInsights({ doc: workout, sets: bests, comparisons });
      })
      // Unread, no set is marked: the sets themselves are all still there.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [uid, workout]);
  const [sharedOverride, setSharedOverride] = useState<{
    doc: Workout & { id: string };
    id: string;
  } | null>(null);
  const sharedActivityId =
    workout && sharedOverride?.doc === workout
      ? sharedOverride.id
      : (workout?.sharedActivityId ?? null);

  const circuit = workout ? workoutCircuit(workout) : null;
  const bestsForDoc = insights?.doc === workout ? insights.sets : null;
  const comparisonsForDoc =
    insights?.doc === workout ? insights.comparisons : null;

  const muscleModel = useMemo(() => {
    if (!workout || circuit) return null;
    return buildSessionMuscleMap(
      (workout.exercises ?? []).map((ex, i) => ({
        name: ex.exerciseName,
        exerciseId: ex.exerciseId,
        movementCategory: ex.category,
        repUnit: ex.repUnit,
        sets: ex.sets ?? [],
        hasBest: Boolean(bestsForDoc?.get(i)?.size),
      }))
    );
  }, [workout, circuit, bestsForDoc]);

  /* A failed read is no longer reported as a missing workout. The old
     catch dropped the error and fell through to "not found", so a dropped
     connection told the user their session may have been deleted or that
     the link was someone else's — two claims, both false, one of them
     about their own data. */
  if (status !== "ready" || !workout) {
    return (
      <SessionLoadState
        status={status}
        icon={Dumbbell}
        loadingLabel="Loading workout"
        missingHeadline="Workout not found"
        missingSub="It may have been deleted, or the link belongs to another account."
        failedHeadline="Couldn’t load this workout"
        failedSub="Check your connection and try again. Nothing has been changed."
        onRetry={retry}
        backHref={historyReturnTo ?? "/history"}
        backLabel="History"
      />
    );
  }

  const tonnage = workoutTonnageKg(workout);
  const exercises = workout.exercises ?? [];
  const totalSets = exercises.reduce((n, ex) => n + workingSets(ex).length, 0);
  // Holds count toward neither weight nor reps: their `reps` are seconds.
  const totalReps = exercises.reduce(
    (n, ex) =>
      ex.repUnit === "seconds"
        ? n
        : n + workingSets(ex).reduce((t, set) => t + (set.reps || 0), 0),
    0
  );
  /* The finish screen's three figures, written by the same rule
     (`liftFigures`), so the page you come back to says what it said. */
  const figures = circuit
    ? [
        durationFigure(workout.durationMinutes ?? 0),
        countFigure(circuit.roundsDone, "round", "rounds"),
        countFigure(circuit.moves.length, "move", "moves"),
      ]
    : [
        durationFigure(workout.durationMinutes ?? 0),
        workFigure(tonnage, totalReps, liftUnit),
        setsFigure(totalSets),
      ];

  const title = workoutTitle(workout);
  const routineExercises = workoutExercisesToRoutine(exercises);
  const totalBestSets = bestsForDoc
    ? Array.from(bestsForDoc.values()).reduce((sum, s) => sum + s.size, 0)
    : 0;

  const activeMuscleGroup =
    selectedMuscleGroup &&
    muscleModel?.groups.some((g) => g.group === selectedMuscleGroup)
      ? selectedMuscleGroup
      : null;
  const highlightedGroup =
    !activeMuscleGroup && highlightedExerciseIdx !== null && muscleModel
      ? (muscleModel.exerciseGroupByIndex[highlightedExerciseIdx] ?? null)
      : null;
  const highlightedExerciseName =
    highlightedGroup && highlightedExerciseIdx !== null
      ? (exercises[highlightedExerciseIdx]?.exerciseName ?? null)
      : null;

  const displayedExercises = exercises
    .map((ex, i) => ({
      ex,
      index: i,
      group: muscleModel?.exerciseGroupByIndex[i],
    }))
    .filter(({ group }) => !activeMuscleGroup || group === activeMuscleGroup);

  /* The day it started (Lift3), the day every count holds it on. The
     save's own time is no date for it: a session that ran past midnight,
     one saved later offline, or one whose start was said to be earlier on
     the finish screen (Mob2 call 12) is saved on a later day. */
  const dateObj = parseLocalDate(workout.date);
  const dateStr = dateObj.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const shortDate = dateObj.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="pt-2 space-y-4">
        <IconButton
          icon={<ChevronLeft className="size-5" />}
          aria-label="Back"
          variant="ghost"
          onClick={() => {
            haptic("light");
            goBackOr(navigate, historyReturnTo ?? "/history");
          }}
        />

        {/* Header (DS3), as RunDetail's: the sport, the session's name, when. */}
        <div className="@container">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
            <div className="min-w-[min(100%,10rem)] flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-lifting-strong">
                  {circuit ? "Circuit" : "Lift"}
                </p>
                {totalBestSets > 0 && (
                  <span className="inline-flex items-center rounded-full bg-achievement/15 px-2 py-0.5 text-micro font-semibold font-mono tabular-nums text-achievement-strong">
                    {totalBestSets}{" "}
                    {totalBestSets === 1 ? "new best" : "new bests"}
                  </span>
                )}
              </div>
              <h1 className="mt-1 text-h1 font-extrabold leading-tight text-foreground text-balance break-words hyphens-auto">
                {title}
              </h1>
            </div>
            {!circuit && (
              <Button
                variant="secondary"
                onClick={() => setCardOpen(true)}
                leftIcon={<Share2 className="size-4" aria-hidden="true" />}
                className="ml-auto shrink-0"
              >
                Share
              </Button>
            )}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{dateStr}</p>
        </div>

        {/* As on the finish screen, stack the figures when a row cannot
            hold their values and units at the current text size. */}
        <div className="@container">
          <div className="grid grid-cols-3 divide-x divide-border @max-[20rem]:grid-cols-1 @max-[20rem]:gap-y-3 @max-[20rem]:divide-x-0">
            {figures.map((figure) => (
              <StatFigure
                key={figure.unit}
                value={figure.format(figure.to)}
                unit={figure.unit}
              />
            ))}
          </div>
        </div>

        {/* Dual Front + Back Interactive Muscle-Map Session Replay */}
        {!circuit && muscleModel && muscleModel.groups.length > 0 && (
          <SessionMuscleMapCard
            model={muscleModel}
            selectedGroup={activeMuscleGroup}
            onSelectGroup={(group) => {
              setSelectedMuscleGroup(group);
              setHighlightedExerciseIdx(null);
            }}
            highlightedGroup={highlightedGroup}
            highlightedExerciseName={highlightedExerciseName}
            chipFormat="count"
          />
        )}

        {/* The session's sets — the thing no other surface shows. A
            circuit's moves stand in their place. */}
        {circuit ? (
          <CircuitRecord circuit={circuit} />
        ) : (
          <section aria-labelledby="workout-exercises" className="space-y-2">
            <SectionHeading
              id="workout-exercises"
              action={
                activeMuscleGroup ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setSelectedMuscleGroup(null)}
                    className="-mr-2 text-xs font-semibold text-foreground"
                  >
                    Show all ({exercises.length})
                  </Button>
                ) : undefined
              }
            >
              {activeMuscleGroup
                ? `${activeMuscleGroup} exercises`
                : "Exercises"}
            </SectionHeading>
            {exercises.length === 0 ? (
              <EmptyState
                compact
                icon={Dumbbell}
                headline="No exercises recorded"
                sub="This session was saved without any logged sets."
              />
            ) : (
              displayedExercises.map(({ ex, index, group }) => (
                <ExerciseRecord
                  key={`${ex.exerciseId}-${index}`}
                  exercise={ex}
                  bests={bestsForDoc?.get(index)}
                  comparison={comparisonsForDoc?.get(index)}
                  muscleGroup={
                    muscleModel && muscleModel.groups.length > 0
                      ? group
                      : undefined
                  }
                  highlighted={highlightedExerciseIdx === index}
                  onToggleHighlight={
                    muscleModel && muscleModel.groups.length > 0
                      ? () => {
                          setSelectedMuscleGroup(null);
                          setHighlightedExerciseIdx((cur) =>
                            cur === index ? null : index
                          );
                        }
                      : undefined
                  }
                />
              ))
            )}
          </section>
        )}

        {/* Primary repeat CTA + compact paired secondary actions. Keeping
            every destination named and directly reachable while cutting the
            vertical button stack in half. */}
        <div className="space-y-2 pt-1">
          {user && !circuit && routineExercises.length > 0 && (
            <Button
              fullWidth
              size="lg"
              variant="neutral"
              leftIcon={<RotateCcw className="size-4 shrink-0" />}
              onClick={() => {
                haptic("light");
                navigate(EMPTY_WORKOUT_PATH, {
                  state: {
                    repeatWorkout: {
                      name: title,
                      exercises: routineExercises,
                    },
                  },
                });
              }}
            >
              Repeat workout
            </Button>
          )}
          {user && (!circuit || routineExercises.length > 0) && (
            <div className="flex flex-wrap gap-2">
              {!circuit && (
                <Button
                  variant="secondary"
                  className="flex-1 min-w-[9rem]"
                  onClick={() => {
                    haptic("light");
                    setEditOpen(true);
                  }}
                >
                  Correct workout
                </Button>
              )}
              {routineExercises.length > 0 && (
                <Button
                  variant="secondary"
                  className="flex-1 min-w-[9rem]"
                  onClick={() => {
                    haptic("light");
                    setRoutineOpen(true);
                  }}
                  leftIcon={<Bookmark className="size-4 shrink-0" />}
                >
                  Save as routine
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {sharedActivityId ? (
              // Already posted — the completion flow's composer or an earlier
              // visit here. Re-posting would create a second activity doc for
              // one session, so this is a state, not a disabled button.
              <div className="flex flex-1 min-w-[9rem] items-center justify-center gap-2 px-4 py-3 rounded-xl bg-muted text-muted-foreground chip-edge">
                <Check
                  className="size-4 shrink-0"
                  style={{ color: THEME.success }}
                />
                <span className="text-sm font-medium">Shared to your feed</span>
              </div>
            ) : (
              <Button
                variant="secondary"
                className="flex-1 min-w-[9rem]"
                onClick={() => {
                  haptic("light");
                  setFeedOpen(true);
                }}
                leftIcon={<Share2 className="size-4 shrink-0" />}
              >
                Share to feed
              </Button>
            )}
            {user && (
              <Button
                variant="secondary"
                className="flex-1 min-w-[9rem]"
                onClick={() => {
                  haptic("light");
                  setCircleOpen(true);
                }}
                leftIcon={<Users className="size-4 shrink-0" />}
              >
                Share to circle
              </Button>
            )}
          </div>
        </div>

        {/* ADR-0012. Last on the page and behind a confirm: a records
            correction for a mis-log, not a primary action. */}
        {user && workoutId && (
          <DeleteSessionAction
            uid={user.uid}
            kind="workout"
            id={workoutId}
            sharedActivityId={sharedActivityId}
          />
        )}
      </div>

      {user && editOpen && (
        <Suspense fallback={null}>
          <CorrectWorkoutSheet
            uid={user.uid}
            workout={workout}
            unit={liftUnit}
            onClose={() => setEditOpen(false)}
            onSaved={() => {
              setEditOpen(false);
              retry();
            }}
          />
        </Suspense>
      )}
      {user && routineOpen && (
        <Suspense fallback={null}>
          <SaveRoutineSheet
            open
            onClose={() => setRoutineOpen(false)}
            defaultName={title}
            {...(sharedActivityId
              ? { sourceActivityId: sharedActivityId }
              : {})}
            sourceAuthorId={user.uid}
            sourceAuthorName={profile?.displayName || "Athlete"}
            sourceWorkoutName={title}
            exercises={routineExercises}
          />
        </Suspense>
      )}
      {cardOpen && (
        <Suspense fallback={null}>
          <ShareCardSheet
            open={cardOpen}
            onOpenChange={setCardOpen}
            data={{
              template: "lift",
              handle: profile?.displayName || "Athlete",
              date: shortDate,
              // Shared to the feed: the card links to the post while public.
              postId: sharedActivityId ?? undefined,
              // Any other card's page goes with the workout (Soc17).
              workoutId,
              totalVolumeKg: tonnage,
              totalReps,
              exerciseCount: exercises.length,
              durationSec: (workout.durationMinutes ?? 0) * 60,
            }}
          />
        </Suspense>
      )}

      {user && circleOpen && (
        <Suspense fallback={null}>
          <CircleShareSheet open onOpenChange={setCircleOpen} uid={user.uid} />
        </Suspense>
      )}

      {user && feedOpen && (
        <Suspense fallback={null}>
          <WorkoutFeedShareSheet
            open
            onOpenChange={setFeedOpen}
            uid={user.uid}
            workout={workout}
            title={title}
            onShared={(id) => setSharedOverride({ doc: workout, id })}
          />
        </Suspense>
      )}
    </div>
  );
}
