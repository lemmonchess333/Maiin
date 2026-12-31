import { EASE_OVERSHOOT } from "@/lib/motion";
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import StartTimeSheet from "@/components/workout/StartTimeSheet";
import RenameWorkoutSheet from "@/components/workout/RenameWorkoutSheet";
import { startLabel } from "@/features/program/sessionStart";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import InlineNumerals from "@/components/ui/InlineNumerals";
import CompletionExtras from "@/components/workout/CompletionExtras";
import RecoveryFoodButton from "@/components/workout/RecoveryFoodButton";
import OptionalSummaryBoundary from "@/components/OptionalSummaryBoundary";
import SessionBadge from "@/components/workout/SessionBadge";
import SectionHeading from "@/components/ui/SectionHeading";
import { Card } from "@/components/ui/Card";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { formArtCutoutUrl, sessionLeadArt } from "@/lib/formArtCutouts";
import MiniMuscleFigure, {
  hasMuscleFigure,
} from "@/components/social/MiniMuscleFigure";
import SessionMuscleMapCard from "@/components/workout/SessionMuscleMapCard";
import {
  buildSessionMuscleMap,
  sessionWeekState,
  type SessionWeekState,
} from "@/lib/sessionMuscleMap";
import { liftDayLine } from "@/lib/liftDayLabel";
import { liftSessionDay } from "@/lib/liftCompletion";
import { sessionWork, setsFigure, workFigure } from "@/lib/liftFigures";
import { Check, ChevronDown, ChevronRight, Share, Trophy } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { m } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { setPRDescription, type SetPR, type RepBucket } from "@/lib/prTracking";
import { formatKitLoad, kitLoadIn } from "@/features/program/loadSteps";
import { getFormArtCutout } from "@/lib/formArtCutouts";
import { liftCardStory } from "@/lib/liftShareCard";
import FinishFigure from "@/components/workout/FinishFigure";
import FirstLiftMedal from "@/components/workout/FirstLiftMedal";
import FinishHero from "@/components/workout/FinishHero";
import FinishWeek from "@/components/workout/FinishWeek";
import { useSessionWeek } from "@/hooks/useSessionWeek";
import {
  finishKicker,
  finishRegister,
  rewardLine,
  rewardSentence,
  summaryLine,
  type RewardLineContext,
} from "@/lib/finishMoment";
import type { PostMoment } from "@/lib/postMoments";
import { liftUnitLabel } from "@/lib/liftLoad";
import { formatDuration } from "@/utils/formatters";
import { useAuth } from "@/lib/auth";
import { lazyRetry } from "@/lib/lazyRetry";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import type { ProgramExercise } from "@/features/program/programTypes";
import { postedActivityId, type SessionShareAction } from "@/lib/sessionPost";

import ShareCardSheet from "@/components/share/ShareCardSheetLazy";
import CircleShareSheet from "@/components/social/CircleShareSheetLazy";
import { loadShareCardSheet } from "@/components/share/loadShareCardSheet";
import { loadCircleShareSheet } from "@/components/social/loadCircleShareSheet";
import { useLoadAhead } from "@/hooks/useLoadAhead";
import { shareCardLifts } from "@/lib/shareCard/liftRows";

/** The two sheets behind Share, fetched once the screen has settled. */
const SHEETS_AHEAD = [loadShareCardSheet, loadCircleShareSheet];

/* What the run's finish has and the lift's lacked (App1 Q30): the props
   prompt, once the session is saved, and the Circle share, whose sheet
   (and its Circle reads) loads only when it is opened. */
const SavedSessionKudos = lazyRetry(
  () => import("@/components/social/SavedSessionKudos"),
  { reloadOnChunkError: false }
);

type SetType = "working" | "warmup" | "dropset" | "failure";

interface SetLog {
  reps: number;
  weight: number;
  completed: boolean;
  type: SetType;
  rpe?: number;
}

interface SessionCompleteScreenProps {
  dayName: string;
  exercises: ProgramExercise[];
  setLogs: SetLog[][];
  firedPRs: Map<string, RepBucket[]>;
  prResults?: Map<string, SetPR>;
  sessionDurationMinutes: number;
  /** PROGRAM-FLEX-01 / PROGRAM-ADAPT-01: acknowledge a reduced
   *  session positively but without pretending it was the full plan. */
  sessionVariant?: "express45" | "express30" | "easier_today" | "time_budget";
  completing: boolean;
  saved?: boolean;
  saveStatus?: "queued" | "sending" | "synced" | "needs-attention";
  planContext?: { next: string };
  /** The saved session's feed post. The finish screen asks once, posts
   *  automatically, or offers the one-off share (`SessionShareRow`). */
  share?: SessionShareAction;
  onFinish: () => void;
  onEdit?: () => void;
  onClose: () => void;
  onViewWorkout?: () => void;
  /** Opens the food log for a recovery meal, once saved (App1 Q30). The
   *  page hosting the session says how it leaves, as for the workout. */
  onLogFood?: () => void;
  /** When the session started, in ms (Lift3 dates the workout by it). */
  startedAt?: number;
  /** Says it started earlier, for a lift recorded late (Mob2 call 12).
   *  Absent once the save is under way. */
  onChangeStart?: (startedAt: number) => void;
  /** The workout ran on long past its last ticked set
   *  (`minutesToLastSet`): its length in minutes as the clock has it, and
   *  to that set. Null when it did not, and once the save is under way. */
  leftOpen?: { minutes: number; toLastSet: number } | null;
  /** Ends it at one of the two. */
  onChangeLength?: (minutes: number) => void;
  /** A programme day: its start stays in the plan's week, and, as a
   *  planned session, it can be shared to a Circle once saved
   *  (CIRCLE-SESSION-01, as a planned run can). */
  planWeek?: boolean;
  /** When the account began, in ms: no start is said to be earlier. */
  accountStart?: number | null;
  /** Names an empty workout (Mob2 call 11). Absent for every other
   *  session, and once the save is under way. */
  onRename?: (name: string) => void;
  /** What the saved session's post says happened (`liftPostMoments`): a
   *  first, a new best, a streak milestone or a finished plan makes the
   *  saved screen the full-screen reward (DS4 call 3). Null until saved. */
  moments?: readonly PostMoment[] | null;
  /** The account's first workout though it has run before
   *  (`isFirstOfSport`): rewarded as a first. */
  firstOfSport?: boolean;
  /** The saved workout's id, once saved: a shared card's page goes with
   *  it (Soc17 call 1). */
  savedWorkoutId?: string;
  /** Optional host-specific post-save slot (e.g. routine template sync). */
  completionExtras?: ReactNode;
}

export default function SessionCompleteScreen({
  dayName,
  exercises,
  setLogs,
  prResults,
  sessionDurationMinutes,
  sessionVariant,
  completing,
  saved = false,
  saveStatus,
  planContext,
  share,
  onFinish,
  onEdit,
  onClose,
  onViewWorkout,
  onLogFood,
  startedAt,
  onChangeStart,
  leftOpen = null,
  onChangeLength,
  planWeek = false,
  accountStart = null,
  onRename,
  moments = null,
  firstOfSport = false,
  savedWorkoutId,
  completionExtras,
}: SessionCompleteScreenProps) {
  const today = useLocalDateKey();
  /* The detail being changed: when it started, or its name. */
  const [changing, setChanging] = useState<"start" | "name" | null>(null);
  const liftUnit = useLiftUnit();
  const { user, profile } = useAuth();
  const [shareOpen, setShareOpen] = useState(false);
  useLoadAhead(SHEETS_AHEAD);
  const [circleShareOpen, setCircleShareOpen] = useState(false);
  // The day as Train and the workout screen name it ("Legs B"), handed
  // down by the workout screen. A routine's own name is itself.
  const dayLabel = liftDayLine(dayName);
  /* Saved, the screen is the session done ("Pull A done"): a save's
     confirmation never heads it (CODING_STANDARDS' words rules); the
     save's state is the line under Done. */
  const heading = saved ? `${dayLabel} done` : "Review workout";
  const reduce = useReducedMotion();
  /* When the screen opened: the end of the kicker's time range. */
  const [openedAt] = useState(() => Date.now());

  const status = completing
    ? "Saving workout…"
    : saveStatus === "queued"
      ? "Waiting to sync"
      : saveStatus === "sending"
        ? "Saved on this phone · syncing"
        : saveStatus === "needs-attention"
          ? "Needs attention · your session is here to retry"
          : saved
            ? "Saved"
            : "Not saved yet";

  const scrollRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [detailsToggled, setDetailsToggled] = useState<boolean | null>(null);
  const detailsOpen = detailsToggled ?? saved;

  /* The screen moves focus to its heading as the review opens, so
     VoiceOver says the workout is not saved yet and reads on from there,
     and again once it is saved, when Save gives way to Done, pinned at the
     bottom (Pol1). Saved, it also scrolls to the top, so the celebration
     hero lands cleanly below the status bar. Focus went to Done, which read
     "Done" before the result and drew a black double ring round the button
     of every finish. */
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (saved && typeof scrollRef.current?.scrollTo === "function") {
      scrollRef.current.scrollTo({ top: 0 });
    }
    const active = document.activeElement;
    const title = titleRef.current;
    if (active && active !== document.body && active !== title) return;
    // A heading that already has the focus says nothing when it changes.
    title?.blur();
    title?.focus({ preventScroll: true });
  }, [saved]);

  /* The three figures are written by `liftFigures`, the rule the saved
     session's page uses too, so the page you come back to says what the
     finish said. */
  const durationWords = formatDuration(sessionDurationMinutes * 60);
  /* Left open after its last set, and ended there because they said so. */
  const endsAtLastSet = leftOpen?.toLastSet === sessionDurationMinutes;

  /* Timed exercises contribute no tonnage — a hold's `reps` is a
     DURATION, so weight × reps is not a weight moved. Every writer
     applies that rule (`repUnit === "seconds" ? 0 : …`) and so does the
     shared `workoutTonnageKg`, but this stat could not: flattening
     `setLogs` threw away the exercise each set belonged to, and `repUnit`
     lives on the exercise. The association was always here — `setLogs` is
     indexed by exercise, and `exercises` is right there — so the fix is
     to stop discarding it.

     The number is the VOLUME headline the user sees the moment they
     finish, and moments later the writer persists a `totalVolume` that
     DOES exclude holds. One session, two figures: a 20 kg / 60 s plank
     put 1,200 kg between them.

     A bodyweight session's reps take the middle number (`workFigure`).
     Holds count for neither. The live workout's header adds up the same
     sets through the same `sessionWork`, so the figure it grew is this
     one. */
  const { volumeKg: totalVolume, reps: totalReps } = sessionWork(
    setLogs,
    exercises
  );
  // WORKING sets only. This was the one header stat that did not exclude
  // warm-ups, so it counted the auto-generated ramp that VOLUME and the
  // per-exercise "n/m sets" rows both correctly leave out — a session showing
  // "Cable Crunch 2/2 sets" and 240kg reported SETS 4. Three numbers, one
  // session, two different definitions of a set.
  const totalSetsCompleted = setLogs
    .flat()
    .filter((s) => s.completed && s.type !== "warmup").length;
  const sets = setsFigure(totalSetsCompleted);
  // Holds alone lift nothing and have no reps, and "0 kg lifted" over a
  // plank says nothing was done: their sets are the work.
  const work =
    totalVolume > 0 || totalReps > 0
      ? workFigure(totalVolume, totalReps, liftUnit)
      : sets;
  /* Finishing early comes straight here, so the review says what the
     finish leaves out, beside Edit workout, which goes back for it. */
  const unticked = setLogs
    .flat()
    .filter((s) => !s.completed && s.type !== "warmup").length;

  /* New bests (DS3: gold means a personal best and nothing else). A
     "best" beat the exercise's previous best; a "bucket-first" is the
     first set in a rep range, which the screen reports without the gold
     because the exercise's best stands. Keys are `${name}:${bucket}`, so
     the list, and its count, sum the session up: rising sets in one rep
     range are one new best here, shown against the best the lifter came
     in with, though each had its own moment against the set before it. */
  const prRows = [...(prResults ?? new Map<string, SetPR>()).entries()].map(
    ([key, result]) => {
      const name = key.slice(0, key.lastIndexOf(":"));
      return {
        key,
        name,
        exerciseId: exercises.find((ex) => ex.name === name)?.exerciseId,
        result,
      };
    }
  );
  const bests = prRows.filter(({ result }) => result.kind === "best");
  const firsts = prRows.filter(({ result }) => result.kind !== "best");

  /* Muscles worked: working sets per movement category, most first. The
     figure tints the same categories, from the front or the back as the
     session leans. */
  const setsByCategory = new Map<string, number>();
  exercises.forEach((ex, exIdx) => {
    const working = (setLogs[exIdx] ?? []).filter(
      (s) => s.completed && s.type !== "warmup"
    ).length;
    if (working > 0 && ex.movementCategory)
      setsByCategory.set(
        ex.movementCategory,
        (setsByCategory.get(ex.movementCategory) ?? 0) + working
      );
  });
  const muscleRows = [...setsByCategory.entries()].sort((a, b) => b[1] - a[1]);
  const muscleCategories = muscleRows.map(([category]) => category);

  /* Muscles worked (Hist7 call 1): the plan's own muscles, each set
     counted where the plan counts it, main work and helping apart. */
  const muscleModel = useMemo(
    () =>
      buildSessionMuscleMap(
        exercises.map((ex, exIdx) => ({
          exerciseId: ex.exerciseId,
          exerciseName: ex.name,
          sets: (setLogs[exIdx] ?? [])
            .filter((s) => s.completed)
            .map((s) => ({ reps: s.reps, type: s.type })),
        }))
      ),
    [exercises, setLogs]
  );

  /* The card's picture is the session's main lift, drawn, as Train and
     Home picture the day: the first exercise with a drawing that got a
     working set. The muscle figure stands in when none has one. */
  const leadArt = sessionLeadArt(
    exercises.filter((_, exIdx) =>
      (setLogs[exIdx] ?? []).some((s) => s.completed && s.type !== "warmup")
    )
  );

  const exerciseSummary = exercises
    .map((ex, exIdx) => {
      const logs = setLogs[exIdx].filter((s) => s.completed);
      const workingSets = logs.filter((s) => s.type !== "warmup");
      const bestSet =
        workingSets.length > 0
          ? workingSets.reduce((best, s) => {
              // Holds compare duration even when their loads differ.
              // Unweighted rep sets compare reps; loaded rep sets use work.
              const improves =
                ex.repUnit === "seconds" ||
                (s.weight === 0 && best.weight === 0)
                  ? s.reps > best.reps
                  : s.weight * s.reps > best.weight * best.reps;
              return improves ? s : best;
            }, workingSets[0])
          : null;
      return {
        name: ex.name,
        exerciseId: ex.exerciseId,
        repUnit: ex.repUnit,
        setsCompleted: workingSets.length,
        totalSets: ex.sets,
        bestWeight: bestSet?.weight || 0,
        bestReps: bestSet?.reps || 0,
      };
    })
    .filter((e) => e.setsCompleted > 0);

  /* DS4 call 3: a first, a new best, a streak milestone or a finished
     plan makes the saved screen the reward; anything else, and the review
     before the save, is the calm summary (`finishRegister`). */
  const register = saved
    ? finishRegister(moments, "lift", { firstOfSport })
    : ({ register: "summary" } as const);
  const reward = register.register === "reward" ? register : null;
  const rewardPr = reward?.moment.kind === "pr" ? reward.moment : null;
  const rewardPrRow = rewardPr
    ? prRows.find(
        ({ name, result }) =>
          name === rewardPr.exercise &&
          result.kind === "best" &&
          result.weight === rewardPr.weightKg &&
          result.reps === rewardPr.reps
      )
    : undefined;
  const rewardExerciseId = rewardPrRow?.exerciseId;
  const bestBefore = rewardPrRow?.result.bestBeforeSession;
  /* The first screen's line is the reward's one sentence (§14m rule 30),
     so it stays. A session's only best, when that line already says it
     and what it beat, is not listed again under it; from two bests the
     list sums the session up, the one in the line included. */
  const listedBests =
    bests.length === 1 && rewardPrRow?.key === bests[0].key ? [] : bests;
  const lineContext: RewardLineContext = {
    sport: "lift",
    distanceUnit: "km",
    loadIn: (kg) => kitLoadIn(kg, liftUnit, rewardExerciseId),
    loadUnit: liftUnitLabel(liftUnit),
    prBefore: bestBefore
      ? { weightKg: bestBefore.weight, reps: bestBefore.reps }
      : null,
  };
  const line = reward ? rewardLine(reward.moment, lineContext) : null;
  /* The share card's form of it, which names no one ("Rowed …"). */
  const cardLine = reward
    ? rewardSentence(
        rewardLine(reward.moment, { ...lineContext, voice: "card" })
      )
    : undefined;
  /* The week the lift counts for, on the first screen under its line
     (owner, 29 November 2026): the day it started, which a session begun
     on Sunday night keeps past midnight. Read once the session is saved,
     so it is in the week. What comes next is the week's caption; if the
     week cannot be read, the line says it, as before. */
  const sessionDay = liftSessionDay(startedAt);
  const weekRead = useSessionWeek(saved ? sessionDay : null);
  const weekShown = saved && weekRead.status !== "failed";
  /* The muscles' week (Hist7 call 2): this week so far, with this
     session in it. Only once saved, and only with the saved session's id,
     so the week read never counts the session twice. */
  const muscleWeek: SessionWeekState =
    saved && savedWorkoutId
      ? sessionWeekState({
          model: muscleModel,
          read:
            weekRead.status !== "ready" && weekRead.early
              ? { status: "ready", ...weekRead.early }
              : weekRead,
          profile,
          sessionDay,
          sessionId: savedWorkoutId,
          today,
        })
      : { status: "unavailable" };
  /* The routine session's one line: a plan's week done, else what comes
     next when the week is not there to say it. Either way it is said once
     on the screen. */
  const quietLine = saved
    ? (summaryLine(moments) ?? (weekShown ? null : (planContext?.next ?? null)))
    : null;
  /* The first screen's line: a reward's, else the routine one. What comes
     next is said under the week, or below whenever neither said it, so a
     new best or a first never takes it off the screen. */
  const heroLine = line ?? quietLine;
  const variantNote =
    sessionVariant === "easier_today"
      ? "Easier session. Your regular plan stays in place."
      : sessionVariant === "time_budget"
        ? "Session fitted to your time."
        : sessionVariant
          ? `Express ${sessionVariant === "express45" ? "45" : "30"}: the essentials, done.`
          : null;

  /* The object: a new best's own lift when it is drawn, else the day's
     main lift (`sessionLeadArt`), else the muscles it worked. */
  const prCutout =
    rewardPr && rewardExerciseId ? getFormArtCutout(rewardExerciseId) : null;
  const object =
    prCutout && rewardPr && rewardExerciseId
      ? {
          cutout: prCutout,
          exerciseName: rewardPr.exercise,
          exerciseId: rewardExerciseId,
        }
      : leadArt;
  // Only an acknowledged receipt can reveal the first-lift award. The
  // workout save already owns the success haptic. A retry for the same
  // id updates this screen without mounting another ceremony.
  const firstLift = reward?.moment.kind === "firstSession" && !!savedWorkoutId;
  const picture =
    firstLift && saveStatus === "synced" ? (
      <FirstLiftMedal key={savedWorkoutId} celebrate />
    ) : object ? (
      <FinishFigure
        src={formArtCutoutUrl(object.cutout)}
        leadDrawing={object.exerciseName}
        floor={object.cutout}
        className="exercise-drawing"
      />
    ) : hasMuscleFigure(muscleCategories) ? (
      <MiniMuscleFigure
        categories={muscleCategories}
        className="h-[85%] max-h-72 w-auto"
      />
    ) : null;

  /* Its end is its start and the time it took, as the caption counts it;
     without a start, the day the screen opened. */
  const endedAt =
    startedAt !== undefined
      ? startedAt + Math.round(sessionDurationMinutes * 60_000)
      : openedAt;
  const kicker = saved
    ? finishKicker(startedAt, endedAt)
    : `${dayLabel} · ${finishKicker(startedAt, endedAt)}`;

  return (
    <m.div
      /* No fade under Reduce Motion: the screen is there at once, as every
         entrance inside it already is. Keeping `pt-[var(--safe-top)]` on
         the outer non-scrolling shell keeps the iOS status bar / Dynamic
         Island shielded from scrolled content underneath. */
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      role="region"
      aria-label="Session completion"
      className="fixed inset-0 z-50 flex flex-col bg-background pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)]"
    >
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        {/* A column at least the screen's height, so the saved screen's
            Done can sit at the bottom of a short one and stay pinned there
            on a long one. The footer owns the safe area once it shows. */}
        <div
          className={cn(
            "max-w-md md:max-w-lg mx-auto px-4 min-h-full flex flex-col",
            !saved && "pb-[calc(2rem+var(--safe-bottom))]"
          )}
        >
          {/* The first screen (DS4, §14m rule 30): the kicker, the object,
              the session done with its figure, one line, the week with what
              comes next (once saved), then Share and Done pinned under them:
              six blocks at most, since what comes next is the week's caption
              and no longer a line of its own. Saved, it fills the screen
              above the footer (6.25rem) less 4.5rem, so the next section's heading and the top
              of its card peek above Share and Done as the cue that there is
              more (owner, 7 November 2026: no empty band, no seventh block).
              The object's area takes the height the rest leaves. */}
          <div
            className={cn(
              "flex flex-col",
              saved
                ? "pt-6 min-h-[calc(100svh-var(--safe-top)-var(--safe-bottom)-10.75rem)]"
                : "pt-4"
            )}
          >
            <FinishHero
              fill={saved}
              review={!saved}
              kicker={kicker}
              tone={reward?.tone ?? null}
              confetti={!firstLift && (reward?.confetti ?? false)}
              picture={picture}
              title={heading}
              titleRef={titleRef}
              figure={{ to: work.to, format: work.format }}
              caption={`${work.unit} in ${durationWords}`}
              line={heroLine ?? (saved ? null : variantNote)}
              lineIcon={
                reward?.tone === "achievement"
                  ? "trophy"
                  : reward?.moment.kind === "streak"
                    ? "flame"
                    : null
              }
              week={
                weekShown ? (
                  <FinishWeek
                    read={weekRead}
                    sessionDay={sessionDay}
                    next={planContext?.next ?? null}
                  />
                ) : null
              }
            />
          </div>

          <div className="space-y-6 pt-6 pb-6">
            {/* Before saving, the decision comes before the session's
              detail. First what the save says about the session that can
              still be changed: when it started, its length when it was left
              open, and an empty workout's name. */}
            {!saved && (onChangeStart || onRename || leftOpen) && (
              <Card padded={false} tone="flat">
                {onRename && (
                  <DetailRow
                    label="Name"
                    value={dayLabel}
                    action="Rename"
                    disabled={completing}
                    onClick={() => {
                      haptic("light");
                      setChanging("name");
                    }}
                  />
                )}
                {onChangeStart && startedAt !== undefined && (
                  <DetailRow
                    label="Started"
                    value={startLabel(startedAt, today)}
                    action="Change"
                    disabled={completing}
                    onClick={() => {
                      haptic("light");
                      setChanging("start");
                    }}
                  />
                )}
                {leftOpen && onChangeLength && (
                  <DetailRow
                    label="Length"
                    value={
                      endsAtLastSet
                        ? `${durationWords}, to your last set`
                        : `${durationWords}, with your last set at ${formatDuration(leftOpen.toLastSet * 60)}`
                    }
                    action={endsAtLastSet ? "Undo" : "End at last set"}
                    inPlace
                    disabled={completing}
                    onClick={() => {
                      haptic("select");
                      onChangeLength(
                        endsAtLastSet ? leftOpen.minutes : leftOpen.toLastSet
                      );
                    }}
                  />
                )}
              </Card>
            )}
            {changing === "start" &&
              onChangeStart &&
              startedAt !== undefined && (
                <StartTimeSheet
                  startedAt={startedAt}
                  accountStart={accountStart}
                  planWeek={planWeek}
                  onSave={(at) => {
                    haptic("select");
                    onChangeStart(at);
                    setChanging(null);
                  }}
                  onClose={() => setChanging(null)}
                />
              )}
            {changing === "name" && onRename && (
              <RenameWorkoutSheet
                name={dayName}
                onSave={(name) => {
                  haptic("select");
                  onRename(name);
                  setChanging(null);
                }}
                onClose={() => setChanging(null)}
              />
            )}
            {!saved && (
              <div className="space-y-2">
                <p
                  role="status"
                  className="text-center text-sm text-muted-foreground"
                >
                  {status}
                </p>
                {onEdit && unticked > 0 && (
                  <p className="text-center text-sm text-muted-foreground">
                    <InlineNumerals>
                      {`${unticked} ${unticked === 1 ? "set" : "sets"} you haven’t ticked won’t be saved.`}
                    </InlineNumerals>
                  </p>
                )}
                <Button
                  fullWidth
                  size="lg"
                  variant="neutral"
                  aria-label={
                    saveStatus === "needs-attention"
                      ? "Retry sync"
                      : "Save workout"
                  }
                  onClick={() => {
                    haptic("medium");
                    onFinish();
                  }}
                  loading={completing}
                >
                  {saveStatus === "needs-attention"
                    ? "Retry sync"
                    : "Save workout"}
                </Button>
                {onEdit && (
                  <Button
                    fullWidth
                    size="lg"
                    variant="secondary"
                    onClick={() => {
                      haptic("light");
                      onEdit();
                    }}
                    disabled={completing}
                  >
                    Edit workout
                  </Button>
                )}
                <Button
                  fullWidth
                  variant="ghost"
                  onClick={() => {
                    haptic("light");
                    onClose();
                  }}
                  disabled={completing}
                >
                  {saveStatus === "needs-attention"
                    ? "Close"
                    : "Close without saving"}
                </Button>
              </div>
            )}

            {/* Below the first screen: the session's new bests in full, the
              badge it earned, sharing, and the muscles it worked. The week
              is on the first screen, so "Your week so far" no longer
              repeats it here. The bests land a beat after the screen, a
              little large and settling, and their trophy after them
              (Pol1). */}
            {listedBests.length > 0 && (
              <m.section
                aria-labelledby="session-new-bests"
                className="space-y-2 origin-top"
                initial={reduce ? false : { opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{
                  delay: 0.45,
                  duration: 0.46,
                  ease: EASE_OVERSHOOT,
                }}
              >
                <SectionHeading
                  size="compact"
                  id="session-new-bests"
                  className="flex items-center gap-2"
                >
                  New bests
                  <span className="rounded-full bg-achievement/15 px-2 text-sm font-bold text-achievement-strong">
                    {listedBests.length}
                  </span>
                </SectionHeading>
                <Card padded={false} tone="flat">
                  {listedBests.map(({ key, name, exerciseId, result }) => (
                    <div
                      key={key}
                      className="row-divider flex items-center gap-3 p-3 [--row-start:68px]"
                    >
                      <ExerciseThumb exerciseId={exerciseId ?? ""} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {name}
                        </p>
                        <p className="text-base font-bold text-achievement-strong">
                          {formatKitLoad(result.weight, liftUnit, exerciseId)} ×{" "}
                          {result.reps}
                        </p>
                        {result.bestBeforeSession && (
                          <p className="text-xs text-muted-foreground">
                            Was{" "}
                            <span>
                              {formatKitLoad(
                                result.bestBeforeSession.weight,
                                liftUnit,
                                exerciseId
                              )}{" "}
                              × {result.bestBeforeSession.reps}
                            </span>
                          </p>
                        )}
                      </div>
                      <m.span
                        className="shrink-0"
                        initial={
                          reduce
                            ? false
                            : { opacity: 0, scale: 0.4, rotate: -18 }
                        }
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        transition={{
                          delay: 0.7,
                          duration: 0.52,
                          ease: EASE_OVERSHOOT,
                        }}
                      >
                        <Trophy
                          className="size-5 text-achievement"
                          aria-hidden="true"
                        />
                      </m.span>
                    </div>
                  ))}
                </Card>
              </m.section>
            )}

            {/* The badge this session earned sits with its new bests, the
              first thing under the first screen (Pol1, DS4). */}
            {saved && <SessionBadge />}

            {firsts.length > 0 && (
              <Card
                size="compact"
                tone="flat"
                className="space-y-1 dark:bg-muted dark:chip-edge"
              >
                {firsts.map(({ key, name, exerciseId, result }) => (
                  <p key={key} className="text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {name}
                    </span>
                    {" · "}
                    <InlineNumerals>
                      {setPRDescription(result, liftUnit, exerciseId)}
                    </InlineNumerals>
                  </p>
                ))}
              </Card>
            )}

            {/* What comes next, when neither the week nor the first
              screen's line said it; and a shorter session's note, said
              once. */}
            {saved &&
              planContext &&
              !weekShown &&
              heroLine !== planContext.next && (
                <p className="text-sm text-muted-foreground">
                  <InlineNumerals>{planContext.next}</InlineNumerals>
                </p>
              )}
            {saved && variantNote && (
              <p className="text-sm text-muted-foreground">{variantNote}</p>
            )}
            {muscleModel.rows.length > 0 && (
              <SessionMuscleMapCard
                model={muscleModel}
                week={muscleWeek}
                showFigure={Boolean(object)}
              />
            )}

            <details
              ref={detailsRef}
              open={detailsOpen}
              className="group space-y-3"
            >
              <summary
                onClick={(event) => {
                  event.preventDefault();
                  haptic("select");
                  setDetailsToggled(!detailsOpen);
                }}
                className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg py-3 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden"
              >
                Session details
                <ChevronDown
                  className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              {/* Exercise Breakdown. Open by default once saved so the lifter's
                sets are immediately scannable without an extra tap; collapsed
                during pre-save review so the save decision leads. */}
              <div className="rounded-2xl bg-card overflow-hidden surface-flat">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-2">
                  <div className="flex items-baseline gap-2.5">
                    <SectionHeading size="compact">Exercises</SectionHeading>
                    {/* Working sets only, as every set count here. */}
                    <span
                      data-session-sets
                      className="text-sm text-muted-foreground"
                    >
                      {sets.format(sets.to)} {sets.unit}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {saved && onViewWorkout && (
                      <Button
                        variant="ghost"
                        className="-my-2 -mr-2 gap-0.5 px-2 text-xs font-semibold text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          haptic("light");
                          onViewWorkout();
                        }}
                      >
                        View workout
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
                <div>
                  {exerciseSummary.map((ex) => (
                    <div
                      key={ex.name}
                      className="row-divider flex items-center justify-between px-4 py-3 [--row-start:16px]"
                    >
                      <p className="min-w-0 flex-1 text-sm text-foreground break-words">
                        {ex.name}
                      </p>
                      <div className="text-right shrink-0 ml-3">
                        <p className="text-sm font-semibold text-lifting-strong">
                          {ex.bestWeight > 0
                            ? `${formatKitLoad(ex.bestWeight, liftUnit, ex.exerciseId)} × ${ex.bestReps}${ex.repUnit === "seconds" ? " s" : ""}`
                            : `${ex.bestReps} ${ex.repUnit === "seconds" ? "s" : "reps"}`}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {ex.setsCompleted}/{ex.totalSets} sets
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </details>

            {saved && (
              <CompletionExtras share={share} badge={false} kind="lift" />
            )}
            {/* Someone the lifter follows trained today too: give them
              props, as the run's finish offers (App1 Q30). Mounted once the
              session is saved; nothing shows otherwise. */}
            {saved && (
              <OptionalSummaryBoundary>
                <Suspense fallback={null}>
                  <SavedSessionKudos
                    uid={user?.uid}
                    fromName={profile?.displayName}
                  />
                </Suspense>
              </OptionalSummaryBoundary>
            )}
            {/* Optional host-specific post-save prompt (e.g. routine template sync). */}
            {saved && completionExtras}

            {/* Food log for a recovery meal, as after a run (App1 Q30). */}
            {saved && onLogFood && <RecoveryFoodButton onClick={onLogFood} />}
          </div>

          {/* Saved, Share and Done come last and stay in thumb reach (Pol1):
            at the bottom of a short screen, pinned to the bottom of a long
            one, with the save's state under them. Done is the screen's one
            filled button, neutral (DS4 call 1a); Share is its outline, and
            opens the session's card. */}
          {saved && (
            <div className="sticky bottom-0 z-10 -mx-4 mt-auto border-t border-border/35 bg-background px-4 pt-2.5 pb-[calc(0.4rem+var(--safe-bottom))]">
              <div className="flex flex-wrap gap-3">
                <Button
                  variant="outline"
                  size="lg"
                  className="flex-1"
                  onClick={() => {
                    haptic("light");
                    setShareOpen(true);
                  }}
                  leftIcon={<Share className="size-4" aria-hidden="true" />}
                >
                  Share
                </Button>
                <Button
                  variant="neutral"
                  size="lg"
                  className="flex-[1.4]"
                  aria-label="Done"
                  onClick={() => {
                    haptic("light");
                    onClose();
                  }}
                >
                  Done
                </Button>
              </div>
              <p
                role="status"
                className="mt-1.5 flex items-center justify-center gap-1 text-xs text-muted-foreground"
              >
                {status === "Saved" && (
                  <Check
                    className="size-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
                <span>{status}</span>
              </p>
            </div>
          )}
        </div>
      </div>
      {shareOpen && (
        <ShareCardSheet
          open
          onOpenChange={setShareOpen}
          data={{
            template: "lift",
            handle: profile?.displayName || "Athlete",
            // The session's day, as the kicker and the saved workout
            // date it: by its start.
            date: finishKicker(undefined, startedAt ?? openedAt),
            // Posted to the feed: the card links to the post while public.
            postId: postedActivityId(share),
            // Saved: any other card's page goes with the workout (Soc17).
            workoutId: saved ? savedWorkoutId : undefined,
            totalVolumeKg: totalVolume,
            totalReps,
            exerciseCount: exerciseSummary.length,
            lifts: shareCardLifts(
              exerciseSummary,
              bests.map(({ name }) => name)
            ),
            durationSec: Math.round(sessionDurationMinutes * 60),
            ...liftCardStory({
              headline: heading,
              bests: bests.map(({ name }) => name),
              line: cardLine,
              tone: reward?.tone,
              art: object,
            }),
          }}
          /* CIRCLE-SESSION-01, as on the run's finish: a planned
             session, saved, can tell a Circle it was done. Only
             "completed a session" is shared, never a number. */
          extras={
            saved && planWeek && user ? (
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  setShareOpen(false);
                  setCircleShareOpen(true);
                }}
              >
                Share to circle
              </Button>
            ) : undefined
          }
        />
      )}
      {saved && user && circleShareOpen && (
        <CircleShareSheet
          open
          onOpenChange={setCircleShareOpen}
          uid={user.uid}
        />
      )}
    </m.div>
  );
}

/** A row of the review's details: what it is over its value, and the
 *  way to change it, which goes under them rather than squeezing them
 *  when the two no longer fit (larger text). */
function DetailRow({
  label,
  value,
  action,
  inPlace = false,
  disabled,
  onClick,
}: {
  label: string;
  value: string;
  action: string;
  /** The tap changes the row itself and opens nothing: no arrow. */
  inPlace?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={`${label}: ${value}. ${action}`}
      className="row-divider flex min-h-[44px] w-full flex-wrap items-center gap-x-3 [--row-start:16px] gap-y-1 px-[16px] py-[10px] text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:opacity-60"
    >
      <span className="block min-w-[min(100%,10em)] flex-1">
        <span className="block text-xs text-muted-foreground">{label}</span>
        <span className="block break-words text-sm font-medium text-foreground">
          {value}
        </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1 text-sm font-semibold text-foreground">
        {action}
        {!inPlace && (
          <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
        )}
      </span>
    </button>
  );
}
