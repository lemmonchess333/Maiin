import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { profileAge } from "@/lib/age";
import { STARTER_MOST_RUNS_A_WEEK } from "@/features/program/starterPlan";
import { STARTER_GOAL_NAME } from "@/features/program/starterProgress";
import {
  starterGoalAfterSave,
  setStarterGoalPatch,
  starterGoalIsActive,
} from "@/features/program/runModeResolution";
import {
  describeRejection,
  isRateLimitedRejection,
  PLAN_SAVES_TOO_OFTEN,
} from "@/lib/callableErrors";
import {
  isRunningBaseline,
  type RunningBaseline,
} from "@/features/program/runningBaseline";
import {
  baselineFromRecentRunning,
  blankRunningStart,
  firstWeekOf,
  newOngoingStart,
  newRaceStart,
  usualRunningSource,
} from "@/features/program/runningStartDraft";
import { USUAL_RUNNING_DAYS } from "@/features/program/usualRunning";
import { runEvidenceDate } from "@/lib/runExecutionEvidence";
import { isNonRaceGoal, type NonRaceGoal } from "@/lib/nonRaceGoal";
import RunningBaselineSettings from "@/components/run/RunningBaselineSettings";
import { usePacedFromBeforeBreak } from "@/hooks/usePacedFromBeforeBreak";
import { useRunningStats } from "@/hooks/useRunningStats";
import { datedRuns } from "@/features/program/fetchRecentLayoff";
import { LONGEST_RECENT_RUN_DAYS } from "@/features/program/layoffDetection";
import { recentRunningContext } from "@/lib/recentRunningContext";
import NonRaceGoalSettings from "@/components/run/NonRaceGoalSettings";
import {
  normalizeRunTimeLimits,
  type RunTimeLimits,
} from "@/features/program/runTimeLimits";
import { planningEasyPaceSPerKm } from "@/lib/runPaces";
import RunTuningSettings from "@/components/run/RunTuningSettings";
import {
  rollingEditorWeeks,
  rollingTuningEffect,
} from "@/features/program/rollingWeek";
import RunAvailabilitySettings from "@/components/run/RunAvailabilitySettings";
import RollingGoalPicker from "@/components/run/RollingGoalPicker";
import {
  isRollingGoal,
  ROLLING_GOAL_NAMES,
  type RollingGoal,
} from "@/features/program/rollingPlan";
import { rollingGoalOf } from "@/features/program/programMaintenance";
import { rollingStartLine } from "@/features/program/rollingAfterRecovery";
/**
 * RunPlanSettings — the focused, run-ONLY plan editor (Run-Split, 2026-07).
 *
 * Why this exists: every run-tab entry point ("Edit run plan", the race
 * cockpit "Edit", "Set a race goal", the race banners) used to deep-link to
 * `/settings/training` — the unified ProgrammeSettings editor that rebuilds
 * the WHOLE programme (goal, nutrition, experience, lift days, split,
 * equipment, injuries + running). Editing "the run plan" therefore dropped
 * the user into an onboarding-style edit-everything form. Product-owner call:
 * split running into its own section.
 *
 * This screen edits ONLY the running plan: whether there is a race (No race
 * / Training for a race), race goal + runway, run days/week. RUN-EV-02 (owner decision, P0): the
 * save is ONE current-draft computation (`buildPlan`, threading the lift
 * slice unchanged from the saved profile with `preserveHistory: true`, so
 * committing a run change never regenerates the user's lifting) and ONE
 * atomic commit (the `configurePlan` callable's single batch over profile +
 * programState). The previous path made two sequential writes
 * (`setRaceGoalPatch` + `refreshRunSchedule`) and read `runMode`/`raceGoal`
 * from a stale closure — a first freeform→race_prep save early-returned and
 * wrote NO plan while toasting success, and `weeklyRunDaysTarget` could
 * diverge from the actual schedule slots. The full programme editor stays
 * one tap away via the footer link (and Settings).
 *
 * Save model mirrors ProgrammeSettings: fields are a DRAFT; a single Save
 * action commits through buildPlan + configurePlan. Race prep needs an
 * explicit commit (you're picking a date), and the RaceGoalPlanner CTA
 * carries the honest runway label (Save race plan / compressed /
 * mostly-easy). Preview ≡ commit: the planner preview and buildPlan derive
 * the week from the same `planWeekSchedule(liftDays, weeklyRunDays, …)`
 * derivation, so what the runway preview shows is what the save writes.
 */
import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatClock } from "@/utils/formatters";
import { useSearchParams } from "react-router-dom";
import { RUN_DAYS_PARAM } from "@/lib/plannedDaysOffer";
import { Minus, Plus } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { logger } from "@/lib/logger";
import { Button } from "@/components/ui/Button";
import { OptionMark } from "@/components/ui/OptionMark";
import { optionTile } from "@/components/ui/buttonClasses";
import { IconButton } from "@/components/ui/IconButton";
import SectionHeading from "@/components/ui/SectionHeading";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Toggle } from "@/components/ui/Toggle";
import RaceGoalPlanner from "@/components/program/RaceGoalPlanner";
import RacePlanProNote from "./RacePlanProNote";
import { spaceEditorialImage } from "@/lib/editorialImages";
import {
  getRaceGoalPlannerState,
  raceTuningEffect,
  MIN_RACE_RUN_DAYS,
  raceRunDaysNote,
  raceTargetVerdict,
} from "@/lib/raceGoalPlanner";
import { newRunnerDaysLine, runDaysForNowLine } from "@/lib/runDaysForNow";
import { raceGoalEntry, type RaceGoalEntry } from "@/lib/raceGoalEntry";
import {
  droppedRaceNotice,
  raceLinkAfterDistance,
  type DroppedRace,
} from "@/lib/raceLink";
import { parseRaceTimeToSeconds } from "@/lib/runPaces";
import {
  distanceIn,
  distanceUnitLabel,
  resolveDistanceUnit,
} from "@/lib/distanceUnits";
import { getWeeklyRunTarget, planWeekSchedule } from "@/lib/scheduleUtils";
import { trainingKind } from "@/lib/trainingKind";
import {
  layoutWithSport,
  runLevelStart,
  runningAdded,
  RACE_PLAN_ENDS_ON_SAVE,
  sportChange,
  sportChangeRefusal,
  starterOfferedTo,
  type RunLevel,
} from "@/lib/sportChange";
import { weekScheduleFor } from "@/lib/trainingResolver";
import { configureLiftPlan } from "@/features/program/liftPlanRebuild";
import RunLevelQuestion from "@/components/onboarding/RunLevelQuestion";
import ExerciseWarning from "@/components/legal/ExerciseWarning";
import SectionLabel from "@/components/ui/SectionLabel";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import StopSportDialog from "./StopSportDialog";
import { buildPlan, freshLiftWeek } from "@/features/program/planBuilder";
import {
  cameThroughStarter,
  profileNewRunnerUntil,
} from "@/features/program/newRunner";
import { getNutritionPhase } from "@/lib/nutritionPhase";
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "@/lib/firebaseFunctions";
import {
  localDateString,
  parseLocalDate,
  rollingWindowStart,
} from "@/lib/dateHelpers";
import {
  loadRunPlanDraft,
  saveRunPlanDraft,
  clearRunPlanDraft,
} from "@/lib/runPlanDraft";
import {
  spaceDef,
  raceEventPlanDistance,
  type SpaceDef,
} from "@/features/spaces/spaceDefs";
import {
  upcomingResolvedRaceDefs,
  useRaceEventOverrides,
} from "@/features/spaces/raceEventOverrides";
import type { UserProfile } from "@/lib/auth";
import {
  VALID_RACE_DISTANCE,
  type PrimaryGoal,
  type ProgramState,
  type RaceDistance,
  type RoadRaceDistance,
} from "@/features/program/programTypes";
import { sizesLongRunsInTime } from "@/features/program/runPlanTiming";
import { climbFieldText, parseClimbField } from "@/lib/raceClimb";
import type { ProgramReadiness } from "@/features/program/useProgram";
import { raceLegTrimCut } from "@/features/program/programEngine";
import { sessionLengthOption } from "@/features/program/sessionFit";
import { legTrimEffect } from "@/lib/legTrimEffect";
import {
  runTuningFromProfile,
  type RunVolumePreset,
  type RunDifficultyPreset,
} from "@/features/program/runScheduler";

/** `rolling`: a plan with no race date (Run24 (3)). The profile saves it
 *  as free running, with the plan's goal on the programme. */
type RunMode = "freeform" | "race_prep" | "starter" | "rolling";

const RACE_DISTANCES: readonly RaceDistance[] = VALID_RACE_DISTANCE;

/** A goal time a recreational runner might set at each distance, for the
 *  goal-time field's example. A 10K showed a 5K time ("24:30") and a half
 *  a marathon one ("3:59:00"). An ultra asks for none (Run26 (2)). */
const GOAL_TIME_EXAMPLE: Partial<Record<RaceDistance, string>> &
  Record<RoadRaceDistance, string> = {
  "5k": "24:30",
  "10k": "50:00",
  half: "1:50:00",
  marathon: "3:59:00",
};

/** The example for a distance, or the 10K's for one stored before the four
 *  distances were the only ones. */
function goalTimeExample(distance: RaceDistance): string {
  return GOAL_TIME_EXAMPLE[distance] ?? GOAL_TIME_EXAMPLE["10k"];
}

interface RaceDeepLink {
  distance: RaceDistance;
  date: string;
  eventName: string;
  /** Known race-space id, or "" when absent/unknown. */
  spaceId: string;
}

/**
 * Door 1 (races plan Q1): the race space page's "Train for this race"
 * deep-links here with `?distance&date&eventName&spaceId`. Parsed ONCE
 * on mount into the draft — the editor still owns prefill review, the
 * replace-existing-goal decision, and the explicit Save. Invalid or
 * past params are ignored wholesale (no half-seeded drafts); an
 * unknown spaceId degrades to a normal manual goal.
 */
function parseRaceDeepLink(params: URLSearchParams): RaceDeepLink | null {
  const distance = params.get("distance") as RaceDistance | null;
  const date = params.get("date") ?? "";
  if (!distance || !RACE_DISTANCES.includes(distance)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < localDateString())
    return null;
  const spaceIdRaw = params.get("spaceId") ?? "";
  const spaceId = spaceDef(spaceIdRaw)?.kind === "race" ? spaceIdRaw : "";
  return {
    distance,
    date,
    eventName: (params.get("eventName") ?? "").slice(0, 60),
    spaceId,
  };
}

interface RunPlanSettingsProps {
  recentLayoff?: import("@/features/program/layoffDetection").LayoffClass;
  profile: UserProfile;
  /** Current programme state — threaded so buildPlan can preserve the
   *  lift prescription (`preserveHistory: true`) through a run-only save. */
  programState: ProgramState | null;
  /** `useProgram().readiness`: whether `programState` is the server's
   *  copy yet. The save is built on it and committed against it, so none
   *  is built before "ready". While the programme loads it is null or the
   *  cached copy, and a save made on null was refused as a conflict ("Your
   *  programme changed") having first built a plan from nothing. Null once
   *  ready is real: there is no programme, and the save creates one. */
  readiness: ProgramReadiness;
  /** Re-hydrate the authoritative profile after the configurePlan batch
   *  (the callable writes via Admin SDK, outside updateProfile's
   *  optimistic local state). */
  refreshProfile: () => Promise<void>;
  /** Pro or in a trial. A free account is told that half, marathon and
   *  ultra plans are Pro after their first week (Q85), and what Pro costs.
   *  Absent reads as Pro, so nothing is said. */
  isPro?: boolean;
}

/** Whether a plan over `distance` may be bound to the catalogue race
 *  `spaceId`: the race is one, and its distance is the plan's. */
function bindsRace(spaceId: string, distance: RaceDistance): boolean {
  const event = spaceId ? spaceDef(spaceId)?.event : undefined;
  return !!event && raceEventPlanDistance(event) === distance;
}

/** Seconds → the string the goal-time input round-trips ("24:30",
 *  "3:59:00"). */
const formatRaceTime = formatClock;

interface RunGoalOption {
  value: RunMode;
  label: string;
  fact: string;
  /** Real bound race place editorial thumbnail (e.g. London Marathon); omitted
   *  for non-race modes so Settings stays calm without generic stock photos. */
  placeThumb?: string | null;
}

function raceOrNotOptions(
  starterOffered: boolean,
  race: { spaceId: string; name: string }
): RunGoalOption[] {
  const racePlace = race.spaceId ? spaceEditorialImage(race.spaceId) : null;
  return [
    {
      value: "freeform",
      label: "Just log runs",
      fact: "Run when you like",
    },
    {
      value: "rolling",
      label: "Ongoing plan",
      fact: "Keep fit, 5K or 10K",
    },
    ...(starterOffered
      ? [
          {
            value: "starter" as const,
            label: STARTER_GOAL_NAME,
            fact: "About nine weeks",
          },
        ]
      : []),
    {
      value: "race_prep",
      label: "Training for a race",
      fact: (racePlace && race.name) || "A plan to race day",
      placeThumb: racePlace,
    },
  ];
}

function RunGoalRadioGroup({
  options,
  value,
  onChange,
}: {
  options: readonly RunGoalOption[];
  value: RunMode;
  onChange: (next: RunMode) => void;
}) {
  const groupId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = options.findIndex((o) => o.value === value);
  const tabbable = selectedIndex >= 0 ? selectedIndex : 0;

  function select(index: number) {
    const opt = options[index];
    if (!opt) return;
    refs.current[index]?.focus();
    if (opt.value !== value) {
      haptic("select");
      onChange(opt.value);
    }
  }

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const last = options.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? index === last
          ? 0
          : index + 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? index === 0
            ? last
            : index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : e.key === " " || e.key === "Enter"
                ? index
                : null;
    if (next === null) return;
    e.preventDefault();
    select(next);
  }

  return (
    <div role="radiogroup" aria-label="Running goal" className="space-y-2">
      {options.map((opt, index) => {
        const selected = index === selectedIndex;
        const optId = `${groupId}-${opt.value}`;
        return (
          <Button
            key={opt.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            variant="ghost"
            fullWidth
            role="radio"
            aria-checked={selected}
            aria-labelledby={`${optId}-label`}
            aria-describedby={`${optId}-desc`}
            tabIndex={index === tabbable ? 0 : -1}
            onClick={() => select(index)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              "h-auto min-h-[56px] justify-start gap-3 rounded-xl px-[14px] py-3 text-left whitespace-normal font-normal",
              optionTile(selected, "page")
            )}
          >
            {opt.placeThumb && (
              <img
                src={opt.placeThumb}
                alt=""
                className="size-10 shrink-0 rounded-lg object-cover"
              />
            )}
            <span className="min-w-0 flex-1">
              <span
                id={`${optId}-label`}
                className="block text-sm font-semibold text-foreground"
              >
                {opt.label}
              </span>
              <span
                id={`${optId}-desc`}
                className="mt-0.5 block text-xs text-muted-foreground"
              >
                {opt.fact}
              </span>
            </span>
            <OptionMark picked={selected} />
          </Button>
        );
      })}
    </div>
  );
}

/**
 * The goal a Train or Done card asks for (Run9): `?goal=starter` opens on the
 * 30-minute goal, `?goal=5k` on a 5K, with its date and the race-or-own
 * question still to answer, and a goal of a plan with no race date
 * (`?goal=keep_fit`, Run24 (3)) on that plan. `?goal=weekly` opens on No
 * race with a weekly running goal counting runs, three a week, when none is
 * set (TrainWk1, 18 November call 9: a free runner's weekly goal is this
 * control, counting runs unless they choose time). Read once on mount, as
 * the race deep link is.
 */
function parseGoalDeepLink(
  params: URLSearchParams
): "starter" | "5k" | "weekly" | RollingGoal | null {
  const goal = params.get("goal");
  return goal === "starter" ||
    goal === "5k" ||
    goal === "weekly" ||
    isRollingGoal(goal)
    ? goal
    : null;
}

/** One function for the life of the module, so it runs as the row mounts and
 *  not on every draw. */
const bringIntoView = (row: HTMLElement | null) =>
  row?.scrollIntoView?.({ block: "center" });

/** `?runDays=3` (`runDaysPath`): the number of run days to open on, or null. */
function parseRunDaysLink(params: URLSearchParams): number | null {
  const days = Number(params.get(RUN_DAYS_PARAM));
  return Number.isInteger(days) && days >= MIN_RACE_RUN_DAYS && days <= 7
    ? days
    : null;
}

/** A weekly running goal as `?goal=weekly` first offers it: runs, three a
 *  week, the control's own first count for runs. */
const WEEKLY_RUNS_GOAL: NonRaceGoal = { kind: "runs", target: 3 };

/** How a goal time compares with the runner's fitness, mounted once there is
 *  a time to compare: it reads half a year of runs for a break (F3). */
function RaceTargetLine({
  profile,
  distance,
  targetTimeS,
  avgWeeklyKm,
  statedWeeklyMinutes,
}: {
  /** The profile being saved against, which holds the unit too. */
  profile: UserProfile;
  distance: Parameters<typeof raceTargetVerdict>[0]["distance"];
  targetTimeS: number;
  avgWeeklyKm: number | null;
  /** C3: with no runs saved, the minutes a week they gave. */
  statedWeeklyMinutes: number | null;
}) {
  const afterBreak = usePacedFromBeforeBreak(profile.runFitness);
  const verdict = raceTargetVerdict({
    distance,
    targetTimeS,
    runFitness: profile.runFitness ?? null,
    unit: resolveDistanceUnit(profile.preferredDistanceUnit),
    avgWeeklyKm,
    statedWeeklyMinutes,
    afterBreak,
  });
  return verdict ? (
    <p className="text-xs text-muted-foreground">{verdict.line}</p>
  ) : null;
}

export default function RunPlanSettings({
  recentLayoff = "none",
  profile,
  programState,
  readiness,
  refreshProfile,
  isPro = true,
}: RunPlanSettingsProps) {
  // ── Saved baseline (the dirty-check reference) ──────────────────────
  /** The plan with no race date the programme holds (Run24 (3)). */
  const savedRollingGoal = rollingGoalOf(programState, profile);
  const saved = useMemo(
    () => ({
      runMode: (profile.runMode === "race_prep" || profile.runMode === "starter"
        ? profile.runMode
        : savedRollingGoal
          ? "rolling"
          : "freeform") as RunMode,
      rollingGoal: savedRollingGoal,
      weeklyRunDays: getWeeklyRunTarget(profile) || 3,
      raceDistance: (profile.raceGoal?.distance as RaceDistance) ?? "10k",
      raceTargetDate: profile.raceGoal?.targetDate ?? "",
      raceEventName: profile.raceGoal?.eventName ?? "",
      raceTargetTimeS: profile.raceGoal?.targetTimeS ?? 0,
      raceEventSpaceId: profile.raceGoal?.eventSpaceId ?? "",
      // Run26 (2): the race's climb, whole metres; none is 0.
      raceClimbM: profile.raceGoal?.climbM ?? 0,
      // A goal from before the question reads as a race; no goal, no answer.
      raceEntry: profile.raceGoal
        ? raceGoalEntry(profile.raceGoal)
        : (null as RaceGoalEntry | null),
      // Pgm6 knobs — missing → standard (same lazy default the engine uses).
      runVolume: runTuningFromProfile(profile).volume,
      runDifficulty: runTuningFromProfile(profile).difficulty,
      runTimeLimits: normalizeRunTimeLimits(profile.runTimeLimits),
      runningBaseline: isRunningBaseline(profile.runningBaseline)
        ? profile.runningBaseline
        : null,
      nonRaceGoal: isNonRaceGoal(profile.nonRaceGoal)
        ? profile.nonRaceGoal
        : null,
      // Eng1 call 4: a race set up here starts with the leg trim on, as
      // setup's does, and the switch turns it off. A race already running
      // keeps its answer, and one set up before the question existed was
      // never asked, so it reads as no (Lift4's October STATUS).
      raceLegTrim: profile.raceLegTrim ?? profile.runMode !== "race_prep",
    }),
    [profile, savedRollingGoal]
  );

  // Door 1 deep-link — read once on mount (URLSearchParams identity
  // churns; the draft must not reseed on re-render).
  const [searchParams] = useSearchParams();
  const [deepLink] = useState<RaceDeepLink | null>(() =>
    parseRaceDeepLink(searchParams)
  );
  const [goalLink] = useState(() => parseGoalDeepLink(searchParams));
  /* Run9's starter goal is offered to anyone adding running, to someone
     who runs only, to anyone who said they are new to running, and to
     anyone already on it (`starterOfferedTo`). What the plan has is the
     plan's to say (`trainingKind`, App1 Q23). */
  const planKind = trainingKind(profile, programState);
  /* Add running (TrainWk1 step 6): no running on the plan. Setup's running
     question comes first, then these same cards. */
  const addingRunning = !planKind.runs;
  const [runLevel, setRunLevel] = useState<RunLevel | null>(null);
  const starterOffered = starterOfferedTo(
    profile,
    programState,
    goalLink === "starter"
  );

  /* Unsaved edits from a previous visit, read ONCE for the same reason as
     the deep link — a draft that reseeded on re-render would fight the
     user's typing.

     The deep link outranks it below. Arriving via "Train for this race"
     is a fresh, explicit intent about a specific event; silently
     restoring an older half-finished goal over it would answer a question
     the user did not ask. */
  const [storedDraft] = useState(() => loadRunPlanDraft(profile.uid));

  // ── Draft state ─────────────────────────────────────────────────────
  const [runMode, setRunMode] = useState<RunMode>(
    deepLink || goalLink === "5k"
      ? "race_prep"
      : goalLink === "starter"
        ? "starter"
        : goalLink === "weekly"
          ? "freeform"
          : isRollingGoal(goalLink)
            ? "rolling"
            : (storedDraft?.runMode ?? saved.runMode)
  );
  const [rollingGoal, setRollingGoal] = useState<RollingGoal>(
    isRollingGoal(goalLink)
      ? goalLink
      : (storedDraft?.rollingGoal ?? saved.rollingGoal ?? "keep_fit")
  );
  /* A race plan needs at least two run days a week (Pgm7 A7). A race plan
     already on fewer keeps them (Pgm5: no silent rebuild), so its own count
     is its floor; anything new starts at two. */
  const minRunDays =
    saved.runMode === "race_prep" || saved.runMode === "rolling"
      ? Math.min(MIN_RACE_RUN_DAYS, saved.weeklyRunDays)
      : MIN_RACE_RUN_DAYS;
  /* D3: "Plan for three?" opens on that many run days, over an older
     draft, as the goal links do. Nothing changes until it is saved. */
  const [daysLink] = useState(() => parseRunDaysLink(searchParams));
  const [weeklyRunDays, setWeeklyRunDays] = useState<number>(() =>
    Math.max(
      minRunDays,
      daysLink ?? storedDraft?.weeklyRunDays ?? saved.weeklyRunDays
    )
  );
  /* A plan with no race date is the programme's alone (`rollingGoalOf`):
     the profile says free running. `useProgram` can hand the programme
     over after this editor first draws, so the cards above were chosen
     from no plan, and read as No race. When the saved plan's card changes,
     the editor moves to it unless the person has already chosen: a link
     that asked for a card, or a card, goal or run-day count other than the
     one it opened on. A draft that only repeats what the editor opened on
     is no choice, as `dirty` reads it. */
  const [opened, setOpened] = useState({
    savedMode: saved.runMode,
    savedRollingGoal,
    runMode,
    rollingGoal,
    weeklyRunDays,
  });
  if (
    opened.savedMode !== saved.runMode ||
    opened.savedRollingGoal !== savedRollingGoal
  ) {
    const untouched =
      !deepLink &&
      !goalLink &&
      runMode === opened.runMode &&
      rollingGoal === opened.rollingGoal &&
      weeklyRunDays === opened.weeklyRunDays;
    const next = untouched
      ? {
          runMode: saved.runMode,
          rollingGoal: savedRollingGoal ?? rollingGoal,
          weeklyRunDays: Math.max(minRunDays, daysLink ?? saved.weeklyRunDays),
        }
      : { runMode, rollingGoal, weeklyRunDays };
    setOpened({
      savedMode: saved.runMode,
      savedRollingGoal,
      ...next,
    });
    setRunMode(next.runMode);
    setRollingGoal(next.rollingGoal);
    setWeeklyRunDays(next.weeklyRunDays);
  }
  const [raceDistance, setRaceDistance] = useState<RaceDistance>(
    deepLink?.distance ??
      (goalLink === "5k" ? "5k" : undefined) ??
      storedDraft?.raceDistance ??
      saved.raceDistance
  );
  const [raceTargetDate, setRaceTargetDate] = useState<string>(
    deepLink?.date ?? storedDraft?.raceTargetDate ?? saved.raceTargetDate
  );
  const [raceEventName, setRaceEventName] = useState<string>(
    deepLink?.eventName ?? storedDraft?.raceEventName ?? saved.raceEventName
  );
  // A2: optional goal finish time, drafted as the string the user types
  // ("3:59:00" / "22:30") and parsed on the fly. Empty = no goal time.
  const [raceTimeStr, setRaceTimeStr] = useState<string>(
    storedDraft?.raceTimeStr ??
      (saved.raceTargetTimeS ? formatRaceTime(saved.raceTargetTimeS) : "")
  );
  /* Run26 (2): the race's climb, typed in the reader's unit (metres, or
     feet for miles) and saved in whole metres. */
  const unit = resolveDistanceUnit(profile.preferredDistanceUnit);
  const [raceClimbText, setRaceClimbText] = useState<string>(
    storedDraft?.raceClimbText ?? climbFieldText(saved.raceClimbM, unit)
  );
  const raceClimbM = parseClimbField(raceClimbText, unit);
  const raceClimbInvalid = runMode === "race_prep" && raceClimbM === null;
  /* An ultra's or a trail race's plan runs by time and effort, so it asks
     for no goal time, and saves none. */
  const timePlan = sizesLongRunsInTime({
    distance: raceDistance,
    climbM: raceClimbM ?? 0,
  });
  const raceTimeParsed =
    !timePlan && raceTimeStr.trim()
      ? parseRaceTimeToSeconds(raceTimeStr.trim())
      : null;
  const raceTimeInvalid =
    runMode === "race_prep" &&
    !timePlan &&
    raceTimeStr.trim() !== "" &&
    raceTimeParsed === null;
  /** The catalogue binding (Q4). Cleared by a manual date edit, and with
   *  the race's name by a distance that is not the race's — the goal is
   *  then no longer that event. */
  const [raceEventSpaceId, setRaceEventSpaceId] = useState<string>(
    deepLink
      ? deepLink.spaceId
      : (storedDraft?.raceEventSpaceId ?? saved.raceEventSpaceId)
  );
  /** The distance the race's name and binding belong to, and the race a
   *  distance change took off the plan (`raceLink.ts`): a 50K plan was
   *  saved named after a half marathon (owner, 23 November 2026). */
  const [raceLinkDistance, setRaceLinkDistance] =
    useState<RaceDistance>(raceDistance);
  const [droppedRace, setDroppedRace] = useState<DroppedRace | null>(null);
  /** Run9: a race entered, or the distance run on your
   *  own. Nothing is chosen for a new goal; a race picked from the
   *  catalogue, or arrived at from its Space, is one entered. */
  const [raceEntry, setRaceEntry] = useState<RaceGoalEntry | null>(
    deepLink
      ? "race"
      : storedDraft?.raceEntry !== undefined
        ? storedDraft.raceEntry
        : saved.raceEntry
  );
  const [runVolume, setRunVolume] = useState<RunVolumePreset>(
    storedDraft?.runVolume ?? saved.runVolume
  );
  const [runDifficulty, setRunDifficulty] = useState<RunDifficultyPreset>(
    storedDraft?.runDifficulty ?? saved.runDifficulty
  );
  const [runTimeLimits, setRunTimeLimits] = useState<RunTimeLimits>(
    storedDraft?.runTimeLimits ?? saved.runTimeLimits
  );
  const [runningBaseline, setRunningBaseline] =
    useState<RunningBaseline | null>(
      storedDraft?.runningBaseline !== undefined
        ? storedDraft.runningBaseline
        : saved.runningBaseline
    );
  /* The person took the starting point away: the plan builds as it would
     for anyone, and none is filled in again. */
  const [baselineRemoved, setBaselineRemoved] = useState(false);
  const [nonRaceGoal, setNonRaceGoal] = useState<NonRaceGoal | null>(
    goalLink === "weekly"
      ? (saved.nonRaceGoal ?? WEEKLY_RUNS_GOAL)
      : storedDraft?.nonRaceGoal !== undefined
        ? storedDraft.nonRaceGoal
        : saved.nonRaceGoal
  );
  const [raceLegTrim, setRaceLegTrim] = useState<boolean>(
    storedDraft?.raceLegTrim ?? saved.raceLegTrim
  );
  /* The leg trim is a lifting question: asked only of someone who lifts. */
  const lifts = (profile.weeklyWorkoutsTarget ?? 0) > 0;
  // The switch is offered only where a yes changes something: a plan whose
  // leg lifts have two sets each loses none (training deep dive). With no
  // programme yet, the save builds the first one, so it is that week.
  const legTrimCut = useMemo(
    () =>
      raceLegTrimCut(
        programState?.workouts?.length
          ? programState.workouts
          : lifts
            ? freshLiftWeek({
                primaryGoal: (profile.primaryGoal ?? "general") as PrimaryGoal,
                experience: profile.experience ?? "beginner",
                sessionMinutes: sessionLengthOption(
                  profile.liftTimeBudgetMinutes
                ),
                bodyweightKg: profile.weightKg,
                sex: profile.sex,
                age: profileAge(profile),
                liftDays: profile.weeklyWorkoutsTarget ?? 0,
                equipment: profile.equipment ?? "full_gym",
                barbellAtHome: profile.barbellAtHome === true,
                injuries: profile.injuries ?? [],
              })
            : []
      ),
    [programState, lifts, profile]
  );
  const today = useLocalDateKey();
  // Eng3 call 3 (L1): a goal with no race date chosen during a race's
  // recovery starts the Monday after it, said under the goal.
  const rollingStart = rollingStartLine(
    rollingGoal,
    programState?.runPlan,
    today
  );

  /* R5: a race plan set up or changed with no starting point starts from
     the person's own running: their usual training week from the runs
     recorded here (`usualRunning`), or, with none, the two numbers they
     give. */
  const {
    runs: recentRuns,
    loading: recentLoading,
    failed: recentFailed,
  } = useRunningStats(USUAL_RUNNING_DAYS);
  const startExperience =
    profile.runFrequency === "regular" ? "regular" : "building";
  const recentContext = useMemo(
    () =>
      recentLoading || recentFailed
        ? null
        : recentRunningContext(
            recentRuns,
            new Date(),
            programState?.runPlan,
            programState
          ),
    [recentRuns, recentLoading, recentFailed, programState]
  );
  const recentStart = useMemo(
    () =>
      recentContext
        ? baselineFromRecentRunning(recentContext, today, startExperience)
        : null,
    [recentContext, today, startExperience]
  );
  /* The last 30 days of them, for the plan to climb from what was done and
     to size its long runs at this runner's pace. */
  const recentRunsDone = useMemo(() => {
    if (recentLoading || recentFailed) return null;
    const from = localDateString(
      rollingWindowStart(LONGEST_RECENT_RUN_DAYS, parseLocalDate(today))
    );
    return datedRuns(recentRuns.filter((run) => runEvidenceDate(run) >= from));
  }, [recentRuns, recentLoading, recentFailed, today]);
  /* A save lays this week again around the runs done in it. Made before
     they were read, it asked for a long run already done a second time and
     dropped today's finished run, so over a week of runs it waits for them
     as it waits for the programme. */
  const readsRuns =
    runMode !== "freeform" && (programState?.runDays?.length ?? 0) > 0;
  const saveReadiness: ProgramReadiness =
    readiness !== "ready" || !readsRuns
      ? readiness
      : recentLoading
        ? "pending"
        : recentFailed
          ? "failed"
          : "ready";
  const planChanged =
    runMode !== saved.runMode ||
    (runMode === "starter" && weeklyRunDays !== saved.weeklyRunDays) ||
    (runMode === "rolling" &&
      (rollingGoal !== saved.rollingGoal ||
        weeklyRunDays !== saved.weeklyRunDays ||
        runVolume !== saved.runVolume ||
        runDifficulty !== saved.runDifficulty)) ||
    (runMode === "race_prep" &&
      (raceDistance !== saved.raceDistance ||
        raceTargetDate !== saved.raceTargetDate ||
        raceEventName.trim() !== saved.raceEventName ||
        (raceTimeParsed ?? 0) !== saved.raceTargetTimeS ||
        (raceClimbM ?? 0) !== saved.raceClimbM ||
        raceEventSpaceId !== saved.raceEventSpaceId ||
        raceEntry !== saved.raceEntry ||
        weeklyRunDays !== saved.weeklyRunDays ||
        runVolume !== saved.runVolume ||
        runDifficulty !== saved.runDifficulty ||
        (lifts && raceLegTrim !== saved.raceLegTrim) ||
        runTimeLimits.sessionMinutes !== saved.runTimeLimits.sessionMinutes ||
        runTimeLimits.longRunMinutes !== saved.runTimeLimits.longRunMinutes));
  /** The plans that start from the running they do now. */
  const takesStart = runMode === "race_prep" || runMode === "rolling";
  const newOngoing =
    runMode === "rolling" &&
    (runMode !== saved.runMode || rollingGoal !== saved.rollingGoal);
  const fillsStart =
    takesStart &&
    planChanged &&
    runningBaseline === null &&
    !baselineRemoved &&
    !recentLoading;
  /* C2: a new race, or one moved past four weeks, starts where the plan
     they leave had got to, not from the numbers given at setup, and so does
     an ongoing goal newly chosen (B7). Changed or taken away here, theirs
     stands. */
  const startUntouched =
    saved.runningBaseline !== null &&
    JSON.stringify(runningBaseline) === JSON.stringify(saved.runningBaseline);
  const lastBlockStart = useMemo(
    () =>
      !startUntouched ||
      saved.runningBaseline === null ||
      recentContext === null
        ? null
        : newOngoing
          ? newOngoingStart({
              usual: recentContext,
              given: saved.runningBaseline,
              goal: rollingGoal,
              today,
            })
          : runMode === "race_prep" && planChanged
            ? newRaceStart({
                usual: recentContext,
                given: saved.runningBaseline,
                runPlan: programState?.runPlan,
                goal: { distance: raceDistance, targetDate: raceTargetDate },
                today,
              })
            : null,
    [
      runMode,
      rollingGoal,
      newOngoing,
      planChanged,
      startUntouched,
      saved.runningBaseline,
      recentContext,
      raceTargetDate,
      raceDistance,
      programState?.runPlan,
      today,
    ]
  );
  /** The starting point the section shows: where their last block got to,
   *  else the person's own, else the one filled in from their recorded runs,
   *  else the questions, blank. */
  const shownBaseline: RunningBaseline | null =
    lastBlockStart ??
    runningBaseline ??
    (fillsStart
      ? (recentStart ?? blankRunningStart(startExperience, today))
      : null);
  /** What the plan starts from and the save keeps: questions left blank
   *  are no starting point, and the plan builds as it would for anyone. */
  const draftBaseline: RunningBaseline | null =
    shownBaseline &&
    !shownBaseline.weeklyMinutes &&
    !shownBaseline.longestRunMinutes
      ? null
      : shownBaseline;
  const baselineInvalid =
    takesStart && draftBaseline !== null && !isRunningBaseline(draftBaseline);
  const goalInvalid =
    runMode === "freeform" &&
    nonRaceGoal !== null &&
    !isNonRaceGoal(nonRaceGoal);
  const [saving, setSaving] = useState(false);
  /* Anchors for the "bring the invalid field into view" behaviour below.
     The date input lives inside RaceGoalPlanner, so the section wrapper
     is the addressable thing; the goal time has its own id. */
  const raceGoalRef = useRef<HTMLDivElement>(null);

  const liftDays = profile.weeklyWorkoutsTarget ?? 4;
  // Run20 (5): a new runner's first weeks, for the preview and the save,
  // read from the starter goal as this save leaves it: leaving a running
  // goal for a race ends it at the stage reached, which the plan built now
  // must start from.
  const starterStage =
    programState?.runPlan?.mode === "starter"
      ? (programState.runPlan.stage ?? 1)
      : 1;
  /** The run mode the save writes: a plan with no race date is free
   *  running's (Run24 (3)). */
  const savedRunMode = runMode === "rolling" ? "freeform" : runMode;
  const savedStarterGoal = starterGoalAfterSave(
    profile.starterGoal,
    savedRunMode,
    starterStage,
    today
  );
  const newRunnerUntil = profileNewRunnerUntil({
    ...profile,
    // Adding running: the level the save writes is the one it builds on.
    ...(addingRunning && runLevel ? { runFrequency: runLevel } : {}),
    starterGoal: savedStarterGoal,
  });
  /** Run24 (8): the plan's quality waits for a 40-minute run. */
  const fromStarter = cameThroughStarter({ starterGoal: savedStarterGoal });

  /* The week the preview and the save build on. Adding running puts its
     days around the lift days, which keep theirs (`layoutWithSport`);
     without it a new count gave a new default week, moving every lift day.
     A plan that has running keeps its own layout. */
  const planLayout = useMemo(
    () =>
      addingRunning
        ? layoutWithSport(
            weekScheduleFor(profile),
            "running",
            runMode === "freeform" ? 0 : weeklyRunDays
          )
        : profile.weekSchedule,
    [addingRunning, profile, runMode, weeklyRunDays]
  );

  // Runway preview — same engine the save commits (raceGoalPlanner.ts).
  const plannerInput = useMemo(
    () => ({
      distance: raceDistance,
      climbM: raceClimbM ?? 0,
      targetDate: raceTargetDate,
      currentDate: today,
      liftDays,
      weeklyRunDays,
      // Pgm6: preview with the same knobs the save will commit.
      tuning: { volume: runVolume, difficulty: runDifficulty },
      runTimeLimits,
      runningBaseline: draftBaseline,
      easyPaceSPerKm: planningEasyPaceSPerKm(profile.runFitness),
      existingState: programState,
      recentLayoff,
      newRunnerUntil,
      cameThroughStarter: fromStarter,
      weekSchedule: planLayout,
      injuries: profile.injuries,
      distanceUnit: resolveDistanceUnit(profile.preferredDistanceUnit),
      recentRuns: recentRunsDone,
    }),
    [
      raceDistance,
      raceClimbM,
      raceTargetDate,
      today,
      liftDays,
      weeklyRunDays,
      runVolume,
      runDifficulty,
      runTimeLimits,
      draftBaseline,
      profile.runFitness,
      programState,
      recentLayoff,
      newRunnerUntil,
      fromStarter,
      planLayout,
      profile.injuries,
      profile.preferredDistanceUnit,
      recentRunsDone,
    ]
  );

  const plannerState = useMemo(
    () => getRaceGoalPlannerState(plannerInput),
    [plannerInput]
  );
  // B8: what each tuning choice changes in the plan as edited. Each choice is
  // a plan built, so the taps on the page come first.
  const tunedInput = useDeferredValue(plannerInput);
  const ongoing = useMemo(() => {
    if (runMode !== "rolling" || !rollingGoal) return null;
    const plan = tunedInput.existingState?.runPlan;
    return {
      runner: {
        tuning: tunedInput.tuning,
        easyPaceSPerKm: tunedInput.easyPaceSPerKm,
        runningBaseline: isRunningBaseline(tunedInput.runningBaseline)
          ? tunedInput.runningBaseline
          : null,
        runTimeLimits: tunedInput.runTimeLimits ?? null,
        newRunnerUntil: tunedInput.newRunnerUntil,
        cameThroughStarter: tunedInput.cameThroughStarter,
      },
      goal: rollingGoal,
      // The plan's own week; another goal's plan is read from its first.
      planWeek:
        plan?.mode === "rolling" && plan.rollingGoal === rollingGoal
          ? (plan.currentWeek ?? 0)
          : 0,
      qualityFrom: plan?.mode === "rolling" ? plan.qualityFrom : undefined,
      weekSchedule: planWeekSchedule(
        tunedInput.liftDays,
        tunedInput.weeklyRunDays,
        tunedInput.weekSchedule,
        false,
        // As the save lays it: a sore knee keeps the long run on Saturday.
        tunedInput.injuries
      ),
      weeklyRunDays: tunedInput.weeklyRunDays,
      today: tunedInput.currentDate,
      recentLayoff: tunedInput.recentLayoff,
      recentRuns: tunedInput.recentRuns,
    };
  }, [runMode, rollingGoal, tunedInput]);
  const tuningEffect = useMemo(() => {
    if (runMode === "race_prep") return raceTuningEffect(tunedInput);
    if (!ongoing) return null;
    const unit = tunedInput.distanceUnit;
    return rollingTuningEffect({
      ...ongoing,
      distance: (km) =>
        `${Math.round(distanceIn(km * 1000, unit))} ${distanceUnitLabel(unit)}`,
    });
  }, [runMode, ongoing, tunedInput]);
  /** The weeks the plan as edited holds, its first whole one first. */
  const planWeeks = useMemo(
    () =>
      ongoing
        ? rollingEditorWeeks(ongoing)
        : runMode === "race_prep"
          ? plannerState.wholeWeeks
          : [],
    [ongoing, runMode, plannerState.wholeWeeks]
  );

  // B2: the runs a week of few minutes fits, under the days control. B5: or
  // that a race plan's days can't hold the week they run now.
  // C3: or that a new runner's plan spaces its runs.
  const runsForNow =
    newRunnerDaysLine({
      weekSchedule: planWeekSchedule(
        liftDays,
        weeklyRunDays,
        planLayout,
        false,
        profile.injuries
      ),
      newRunnerUntil,
      today,
    }) ??
    runDaysForNowLine({
      runsAWeek: planWeeks.map((week) => week.length),
      runDays: weeklyRunDays,
      today,
      newRunnerUntil,
    });
  const runDaysNote =
    runsForNow ?? (runMode === "race_prep" ? plannerState.runDaysHold : null);

  const raceDateInvalid =
    runMode === "race_prep" && (!raceTargetDate || raceTargetDate < today);

  /* Adding running is a change once the level is answered, whichever card
     is chosen: No race with no weekly goal still adds running. Until then
     there is nothing to save. */
  const dirty = addingRunning
    ? runLevel !== null
    : (takesStart &&
        JSON.stringify(draftBaseline) !==
          JSON.stringify(saved.runningBaseline)) ||
      (runMode === "freeform" &&
        JSON.stringify(nonRaceGoal) !== JSON.stringify(saved.nonRaceGoal)) ||
      planChanged;

  /* Persist the draft on every change, so leaving the page keeps it.
     Keyed off `dirty` in BOTH directions: a draft that matches the saved
     plan is not an unsaved edit, and leaving one stored would restore
     "changes" the user had already undone by hand. */
  useEffect(() => {
    if (dirty) {
      saveRunPlanDraft(profile.uid, {
        runMode,
        weeklyRunDays,
        raceDistance,
        raceTargetDate,
        raceEventName,
        raceTimeStr,
        raceEventSpaceId,
        raceEntry,
        runVolume,
        runDifficulty,
        runTimeLimits,
        runningBaseline,
        nonRaceGoal,
        raceLegTrim,
        rollingGoal,
        raceClimbText,
      });
    } else {
      clearRunPlanDraft(profile.uid);
    }
  }, [
    dirty,
    profile.uid,
    runMode,
    rollingGoal,
    weeklyRunDays,
    raceDistance,
    raceTargetDate,
    raceEventName,
    raceTimeStr,
    raceEventSpaceId,
    raceEntry,
    runVolume,
    runDifficulty,
    runTimeLimits,
    runningBaseline,
    nonRaceGoal,
    raceLegTrim,
    raceClimbText,
  ]);

  // Door 2 (races plan amendment): the same catalogue the directory
  // reads, soonest first, past dates hidden — on RESOLVED dates
  // (RACE-EVENTS-REMOTE), so picking a race always writes the
  // current edition's date even on a stale binary.
  const raceEventOverrides = useRaceEventOverrides();
  const upcomingRaces = useMemo(
    () => upcomingResolvedRaceDefs(raceEventOverrides, today),
    [raceEventOverrides, today]
  );

  function handleDistanceChange(d: RaceDistance): void {
    setRaceDistance(d);
    // A distance that is not the race's takes the race off the plan, its
    // name and its catalogue binding, and a return to it puts the race
    // back (`raceLinkAfterDistance`).
    const next = raceLinkAfterDistance(
      {
        link: {
          name: raceEventName,
          spaceId: raceEventSpaceId,
          distance: raceLinkDistance,
        },
        dropped: droppedRace,
      },
      d,
      raceTargetDate
    );
    setRaceEventName(next.link.name);
    setRaceEventSpaceId(next.link.spaceId);
    setRaceLinkDistance(next.link.distance);
    setDroppedRace(next.dropped);
  }

  function handleEventNameChange(v: string): void {
    setRaceEventName(v);
    // A name typed belongs to the distance it is typed at, and replaces
    // the race a distance change took off.
    setRaceLinkDistance(raceDistance);
    if (v.trim()) setDroppedRace(null);
  }

  function handleTargetDateChange(v: string): void {
    setRaceTargetDate(v);
    setRaceEventSpaceId("");
  }

  function handlePickRace(def: SpaceDef): void {
    const distance = def.event ? raceEventPlanDistance(def.event) : null;
    if (!def.event || !distance) return;
    setRaceDistance(distance);
    setRaceTargetDate(def.event.dateKey);
    setRaceEventName(def.name);
    setRaceEventSpaceId(def.id);
    setRaceLinkDistance(distance);
    setDroppedRace(null);
    setRaceEntry("race");
  }

  function handleEntryChange(next: RaceGoalEntry): void {
    setRaceEntry(next);
    // A goal run on your own is no listed race's.
    if (next === "own") setRaceEventSpaceId("");
  }

  // ── Save (RUN-EV-02: one draft computation, one atomic commit) ──────
  async function handleSave(): Promise<void> {
    if (
      saving ||
      !dirty ||
      // Not before the programme has loaded, nor the runs a save reads: see
      // `saveReadiness`. The button waits too; this holds for any other way
      // in.
      saveReadiness !== "ready" ||
      raceDateInvalid ||
      raceTimeInvalid ||
      raceClimbInvalid ||
      baselineInvalid ||
      goalInvalid ||
      (addingRunning && !runLevel)
    )
      return;
    // Adding running writes the running level beside the plan
    // (`runningAdded`); the cards choose the plan.
    const added =
      addingRunning && runLevel
        ? runningAdded(profile, programState, runLevel)
        : null;
    if (added && !added.ok) {
      toast.error(added.sentence, { id: "run-plan" });
      return;
    }
    setSaving(true);
    try {
      // Everything derives from the CURRENT DRAFT in one buildPlan call:
      // effective weekSchedule (the same planWeekSchedule(liftDays,
      // weeklyRunDays, …) derivation the planner preview uses), run targets,
      // goal, mode, tuning, runDays and plan — so none of them can
      // disagree. The lift slice threads unchanged from the saved profile
      // with preserveHistory: true (run edits never rebuild lifting).
      const plan = buildPlan({
        primaryGoal: profile.primaryGoal ?? "general",
        nutritionPhase: getNutritionPhase(profile),
        experience: profile.experience ?? "beginner",
        previousExperience: profile.experience ?? "beginner",
        bodyweightKg: profile.weightKg,
        sex: profile.sex,
        age: profileAge(profile),
        liftDays: profile.weeklyWorkoutsTarget ?? 0,
        preferredSplit:
          !profile.preferredSplit || profile.preferredSplit === "auto"
            ? "full_body"
            : profile.preferredSplit,
        runMode: savedRunMode,
        // Run24 (3): null takes a plan with no race date away.
        rollingGoal: runMode === "rolling" ? rollingGoal : null,
        weeklyRunDays,
        runTuning: { volume: runVolume, difficulty: runDifficulty },
        recentLayoff,
        recentRuns: recentRunsDone,
        newRunnerUntil,
        cameThroughStarter: fromStarter,
        weekSchedule: planLayout,
        previousWeekSchedule: profile.weekSchedule,
        // Run17: the long-run ceiling is measured at the confirmed easy pace.
        runFitness: profile.runFitness ?? null,
        runTimeLimits,
        // What the editor showed is what is saved (R5).
        runningBaseline: takesStart ? draftBaseline : saved.runningBaseline,
        ...(runMode === "race_prep"
          ? {
              raceGoal: {
                distance: raceDistance,
                targetDate: raceTargetDate,
                // Optional free-text; blank → key omitted (never undefined).
                // A race's name; a goal run on your own has none.
                ...(raceEventName.trim() && raceEntry !== "own"
                  ? { eventName: raceEventName.trim() }
                  : {}),
                ...(raceTimeParsed ? { targetTimeS: raceTimeParsed } : {}),
                // Run26 (2): whole metres; none leaves the key out.
                ...(raceClimbM ? { climbM: raceClimbM } : {}),
              },
            }
          : {}),
        equipment: profile.equipment ?? "full_gym",
        // What the person has beside the setup: a run-plan save rebuilds
        // the lift week on it as well, and must not swap a barbell lift or
        // a pull-up the person said they can do.
        barbellAtHome: profile.barbellAtHome,
        pullUpBar: profile.pullUpBar,
        pullUps: profile.pullUps,
        previousPullUps: profile.pullUps,
        injuries: profile.injuries ?? [],
        ...(runMode === "race_prep" && lifts ? { raceLegTrim } : {}),
        currentDate: localDateString(new Date()),
        existingState: programState ?? undefined,
        preserveHistory: true,
      });

      plan.profileUpdates.nonRaceGoal =
        runMode === "freeform" ? nonRaceGoal : saved.nonRaceGoal;
      // The level, never the athlete type (TrainWk1, 18 November call 5).
      if (added?.ok)
        Object.assign(plan.profileUpdates, {
          runFrequency: added.patch.runFrequency,
        });

      /* Run9's starter goal, one goal at a time. Chosen here, it begins
         today, and setting it clears a race goal (below). Leaving it for a
         race or free running ends it, kept with the stage reached, so a
         race plan builds from there. buildPlan keeps a running starter's
         stage on any other change. */
      const todayKey = localDateString(new Date());
      const starterRunning = starterGoalIsActive(profile.starterGoal);
      if (runMode === "starter" && !starterRunning) {
        plan.profileUpdates.starterGoal =
          setStarterGoalPatch(todayKey).starterGoal;
      } else if (
        runMode !== "starter" &&
        starterRunning &&
        profile.starterGoal
      ) {
        plan.profileUpdates.starterGoal =
          starterGoalAfterSave(
            profile.starterGoal,
            savedRunMode,
            starterStage,
            todayKey
          ) ?? undefined;
      }

      if (runMode === "race_prep") {
        if (
          bindsRace(raceEventSpaceId, raceDistance) &&
          plan.profileUpdates.raceGoal
        ) {
          // buildPlan's raceGoal input carries no catalogue binding (Q4) —
          // re-attach it so a picker-sourced goal keeps its space link.
          // Only to a race run over the plan's distance: a binding counts
          // the goal in that race's plan group (`raceCohorts`).
          plan.profileUpdates.raceGoal = {
            ...plan.profileUpdates.raceGoal,
            eventSpaceId: raceEventSpaceId,
          };
        }
        // buildPlan's raceGoal input carries no answer either.
        if (raceEntry && plan.profileUpdates.raceGoal) {
          plan.profileUpdates.raceGoal = {
            ...plan.profileUpdates.raceGoal,
            entry: raceEntry,
          };
        }
      } else {
        // buildPlan omits raceGoal on freeform; clear it explicitly — the
        // CF sanitizer preserves a literal null (RUN-EV-02).
        plan.profileUpdates.raceGoal = null;
      }

      // ONE atomic commit: configurePlan batches the profile merge and the
      // programState set together (functions/index.js). The old two-write
      // path could land the goal and lose the plan.
      const configurePlanCallable = httpsCallable(
        getFirebaseFunctions(),
        "configurePlan"
      );
      await configurePlanCallable({
        baseProgramState: programState ?? null,
        // Switching to free running can end the pause in the new plan.
        ...(programState?.runPlan?.pause && { supportsTrainingPause: true }),
        baseProfile: Object.fromEntries(
          Object.keys(plan.profileUpdates)
            .filter(
              (key) =>
                (profile as unknown as Record<string, unknown>)[key] !==
                undefined
            )
            .map((key) => [
              key,
              (profile as unknown as Record<string, unknown>)[key],
            ])
        ),
        profileUpdates: plan.profileUpdates,
        programState: plan.programState,
        weekSchedule: plan.weekSchedule,
      });
      /* Cleared explicitly rather than left to the `dirty` effect. That
         effect only re-runs once `refreshProfile` has propagated the new
         profile into `saved`, and until it does the draft is still on
         disk describing edits that are now committed. */
      clearRunPlanDraft(profile.uid);
      await refreshProfile();
      // The start this save filled in is now theirs. Left as it was, the
      // page showed the old one again as an unsaved change.
      if (takesStart) setRunningBaseline(draftBaseline);
      toast.success(
        addingRunning
          ? "Running added"
          : runMode === "race_prep"
            ? "Race plan saved"
            : runMode === "starter"
              ? "30-minute goal saved"
              : runMode === "rolling"
                ? `${ROLLING_GOAL_NAMES[rollingGoal]} plan saved`
                : "Running goal and settings saved",
        { id: "run-plan" }
      );
    } catch (e) {
      logger.error("[RunPlanSettings] save failed", e);
      const conflict = (e as { code?: string })?.code?.endsWith(
        "failed-precondition"
      );
      if (conflict)
        await refreshProfile().catch((error) =>
          logger.warn("Plan refresh failed", error)
        );
      toast.error(
        conflict
          ? // The server's sentence says what changed, when it wrote one.
            (describeRejection(e) ??
              "Your programme changed. Reopen settings to review the latest plan before saving.")
          : isRateLimitedRejection(e)
            ? PLAN_SAVES_TOO_OFTEN
            : "Couldn’t save your run plan. Try again.",
        {
          id: "run-plan",
        }
      );
    } finally {
      setSaving(false);
    }
  }

  /* Stop running (TrainWk1 step 6): running off the plan, as Lift plan's
     Stop lifting takes lifting off. Refused with the reason while a race
     goal is set, or when running is the plan's one sport. */
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopRefused = addingRunning
    ? null
    : sportChangeRefusal(profile, programState, "remove_running");
  /* Running as the plan's one sport is said when Stop running is tried,
     not before: the foot of the page is no place to tell someone what to
     add. A race goal is said up front, where the goal is chosen. */
  const [stopTried, setStopTried] = useState(false);
  const stopHeld = stopRefused?.refusal === "last_sport" ? null : stopRefused;
  /* What the held line says is true of the goal on screen: once No race,
     Plan no race or the 30-minute goal is chosen over a saved race plan,
     "choose No race first" is done, and saving is what is left. Stop
     running stays held until the race plan is saved away. */
  const stopHeldLine =
    stopHeld?.refusal === "race_plan" && runMode !== "race_prep"
      ? RACE_PLAN_ENDS_ON_SAVE
      : (stopHeld?.sentence ?? null);
  /** The goals that end with the running, as the confirmation says them. */
  const stopEnds = [
    starterGoalIsActive(profile.starterGoal)
      ? "Your 30-minute goal ends."
      : null,
    savedRollingGoal
      ? `Your ${ROLLING_GOAL_NAMES[savedRollingGoal]} plan ends.`
      : null,
    saved.nonRaceGoal ? "Your weekly running goal ends." : null,
  ]
    .filter(Boolean)
    .join(" ");

  async function stopRunning(): Promise<void> {
    if (stopping || readiness !== "ready") return;
    const change = sportChange(
      {
        profile,
        programState,
        today: localDateString(new Date()),
        recentLayoff,
        recentRuns: recentRunsDone,
      },
      { kind: "remove_running" }
    );
    if (!change.ok) {
      setConfirmStop(false);
      toast.error(change.sentence, { id: "run-plan" });
      return;
    }
    setStopping(true);
    try {
      const plan = buildPlan(change.input);
      Object.assign(plan.profileUpdates, change.patch);
      await configureLiftPlan(plan, profile, programState);
      clearRunPlanDraft(profile.uid);
      setConfirmStop(false);
      try {
        await refreshProfile();
      } catch (refreshErr) {
        // Saved; reload rather than invite a second try (as Stop lifting).
        logger.warn(
          "[RunPlanSettings] running stopped but profile refresh failed; reloading",
          refreshErr
        );
        toast.success("Running stopped", { id: "run-plan" });
        window.location.reload();
        return;
      }
      toast.success("Running stopped", { id: "run-plan" });
    } catch (e) {
      logger.error("[RunPlanSettings] stop running failed", e);
      const conflict = (e as { code?: string })?.code?.endsWith(
        "failed-precondition"
      );
      if (conflict)
        await refreshProfile().catch((error) =>
          logger.warn("Plan refresh failed", error)
        );
      toast.error(
        conflict
          ? (describeRejection(e) ??
              "Your programme changed. Reopen settings to review the latest plan before saving.")
          : isRateLimitedRejection(e)
            ? PLAN_SAVES_TOO_OFTEN
            : "Couldn’t save your run plan. Try again.",
        { id: "run-plan" }
      );
    } finally {
      setStopping(false);
    }
  }

  /* The button's job when the draft cannot be saved.
     `handleSave` has always refused an invalid goal time, but the button
     was only disabled for an invalid DATE — so a bad time left a filled,
     enabled "Save run plan" that did nothing at all when tapped.

     The fix is not simply to disable it for both. A disabled control
     cannot be tapped, focused or announced, so it can say THAT something
     is wrong but never WHERE — and the offending field may be scrolled
     off a phone screen, which is how the date case already behaved. The
     button therefore stays operable while invalid, reads as unavailable
     (`aria-disabled` + the muted treatment), and spends the tap moving
     the user to the field that needs fixing. `disabled` proper is kept
     for the states with nothing to reveal: not dirty, mid-save, or the
     programme or runs not loaded (`saveReadiness`). Loading, it takes the
     primitive's loading state; failed, one line above it says so. An
     invalid field outranks both, since its tap sends nothing and the
     field needs fixing either way. */
  const entryMissing = runMode === "race_prep" && raceEntry === null;
  const invalid =
    raceDateInvalid ||
    entryMissing ||
    raceClimbInvalid ||
    raceTimeInvalid ||
    baselineInvalid ||
    goalInvalid;
  const saveReady = saveReadiness === "ready";
  const loadFailed = saveReadiness === "failed" && !saving;
  const waitingToSave = !invalid && !saving && saveReadiness === "pending";
  function revealInvalidField(): void {
    // Date first: it sits higher on the page and is the required one.
    const target =
      raceDateInvalid || entryMissing
        ? raceGoalRef.current
        : raceClimbInvalid
          ? document.getElementById("ps-race-climb")
          : baselineInvalid
            ? document.getElementById("running-starting-point")
            : goalInvalid
              ? document.getElementById("weekly-running-goal")
              : document.getElementById("ps-race-time");
    /* No `behavior`: the default defers to the computed
       `scroll-behavior`, so Reduce Motion gets an instant jump to the
       invalid field instead of a page-length glide. */
    target?.scrollIntoView({ block: "center" });
    const input =
      target instanceof HTMLInputElement
        ? target
        : target?.querySelector<HTMLInputElement>(
            'input[aria-invalid="true"], input'
          );
    input?.focus({ preventScroll: true });
  }

  const saveLabel = saving
    ? "Saving…"
    : raceDateInvalid
      ? "Fix race date"
      : raceClimbInvalid
        ? "Fix total climb"
        : raceTimeInvalid
          ? "Fix goal time"
          : baselineInvalid || goalInvalid
            ? "Check running details"
            : runMode === "race_prep" && plannerState.ctaLabel
              ? plannerState.ctaLabel
              : addingRunning
                ? "Add running"
                : "Save run plan";

  const showPlan = !addingRunning || runLevel !== null;
  return (
    <div className="space-y-4 pb-6">
      {/* ── Add running (TrainWk1 step 6): setup's running question, then
          the cards below with the starter goal offered. ── */}
      {addingRunning && (
        <div className="space-y-3">
          <div className="space-y-2">
            <SectionLabel>Add running</SectionLabel>
            <h2 className="text-h2 font-extrabold">How much do you run now?</h2>
            <p className="text-sm text-muted-foreground">
              Your runs go into your week from today. Your lifts keep their
              days.
            </p>
          </div>
          <RunLevelQuestion
            value={runLevel}
            onChange={(level) => {
              haptic();
              setRunLevel(level);
              const start = runLevelStart(level);
              // The level opens on its own plan, as at setup, and the other
              // cards stay a tap away. New to running always opens on the
              // 30-minute goal. The ongoing plan follows it when the level
              // moves up, or stands in for the free running nobody chose:
              // a card, a link or a draft the person brought stays.
              if (
                start.runMode === "starter" ||
                (runLevel === "new"
                  ? runMode === "starter"
                  : runLevel === null &&
                    runMode === "freeform" &&
                    goalLink !== "weekly" &&
                    !storedDraft?.runMode)
              )
                setRunMode(start.runMode);
              setWeeklyRunDays(start.weeklyRunDays);
            }}
          />
          {/* Someone starting to run sees the warning setup shows a runner
              (legal audit 6.3, `EXERCISE_WARNING`). */}
          <ExerciseWarning />
        </div>
      )}
      {showPlan && (
        <>
          {/* ── Race or not ───────────────────────────────────────────────
          Run9a: the plan is a race goal or nothing, so the question is
          whether there is a race. Grouped iOS Settings rows keep 2-deep
          Settings calm while preserving the real bound race's place photo. */}
          <div className="space-y-2">
            <SectionHeading>Running goal</SectionHeading>
            <RunGoalRadioGroup
              options={raceOrNotOptions(starterOffered, {
                spaceId: raceEventSpaceId,
                name: raceEventName.trim(),
              })}
              value={runMode}
              onChange={(next) => {
                haptic();
                setRunMode(next);
                if (next === "race_prep")
                  setWeeklyRunDays((n) => Math.max(minRunDays, n));
                // Two or three runs a week on the starter goal.
                if (next === "starter")
                  setWeeklyRunDays((n) =>
                    Math.min(STARTER_MOST_RUNS_A_WEEK, Math.max(2, n))
                  );
              }}
            />
          </div>

          {/* ── Run9's starter goal: what it is, and two or three runs ────── */}
          {runMode === "starter" && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Run {STARTER_GOAL_NAME} in about nine weeks. It starts with
                short runs and walks between them, and a week repeats until
                you’ve done it.
              </p>
              <div className="space-y-2">
                <SectionHeading size="compact">Runs per week</SectionHeading>
                <SegmentedControl<"2" | "3">
                  ariaLabel="Runs per week"
                  value={weeklyRunDays <= 2 ? "2" : "3"}
                  onChange={(next) => {
                    haptic();
                    setWeeklyRunDays(Number(next));
                  }}
                  options={[
                    { value: "2", label: "2" },
                    { value: "3", label: "3" },
                  ]}
                />
              </div>
            </div>
          )}

          {/* ── Run24 (3): a plan with no race date, and its goal ─────────── */}
          {runMode === "rolling" && (
            <div className="space-y-2">
              <SectionHeading size="compact">Plan goal</SectionHeading>
              <p className="text-sm text-muted-foreground">
                A plan that keeps going, a lighter week every fourth. Add a race
                any time.
              </p>
              <RollingGoalPicker
                value={rollingGoal}
                runningBaseline={draftBaseline}
                onChange={(next) => {
                  haptic();
                  setRollingGoal(next);
                }}
              />
              {/* Eng3 call 3 (L1): chosen during a race's recovery, the
                  goal waits for it. */}
              {rollingStart && (
                <p className="text-sm text-muted-foreground">{rollingStart}</p>
              )}
            </div>
          )}

          {/* ── Race goal + runway (race prep only) ──────────────────────── */}
          {runMode === "race_prep" && (
            <div ref={raceGoalRef} className="space-y-2">
              <SectionHeading className="pt-4">Your race</SectionHeading>
              <RacePlanProNote
                distance={raceDistance}
                isPro={isPro}
                freeWeekUsed={profile.racePlanFreeWeekUsed === true}
              />
              <RaceGoalPlanner
                distance={raceDistance}
                targetDate={raceTargetDate}
                eventName={raceEventName}
                minDate={today}
                state={plannerState}
                onDistanceChange={handleDistanceChange}
                onTargetDateChange={handleTargetDateChange}
                onEventNameChange={handleEventNameChange}
                upcomingRaces={upcomingRaces}
                selectedEventSpaceId={raceEventSpaceId}
                onPickRace={handlePickRace}
                entry={raceEntry}
                onEntryChange={handleEntryChange}
                climbText={raceClimbText}
                onClimbTextChange={setRaceClimbText}
                unit={unit}
                distanceNotice={
                  raceEntry === "own" ? null : droppedRaceNotice(droppedRace)
                }
                keepDroppedRace={
                  raceEntry !== "own" && droppedRace?.name.trim()
                    ? {
                        name: droppedRace.name.trim(),
                        // Back on its distance, the race returns
                        // (`raceLinkAfterDistance`).
                        onKeep: () =>
                          handleDistanceChange(droppedRace.distance),
                      }
                    : null
                }
              />
            </div>
          )}

          {/* ── A2: goal time (optional) + feasibility verdict. An ultra or a
          trail race runs by effort and asks for none (Run26 (2)). ── */}
          {runMode === "race_prep" && !timePlan && (
            <div className="space-y-2">
              <SectionHeading size="compact">
                <label htmlFor="ps-race-time">Goal time (optional)</label>
              </SectionHeading>
              <input
                id="ps-race-time"
                type="text"
                inputMode="decimal"
                value={raceTimeStr}
                onChange={(e) => setRaceTimeStr(e.target.value)}
                placeholder={`e.g. ${goalTimeExample(raceDistance)}`}
                className="ds-input text-sm font-mono tabular-nums"
              />
              {raceTimeInvalid && (
                <p className="text-xs text-destructive-strong">
                  Enter a time like {goalTimeExample(raceDistance)}.
                </p>
              )}
              {raceTimeParsed && profile.runFitness ? (
                <RaceTargetLine
                  distance={raceDistance}
                  targetTimeS={raceTimeParsed}
                  profile={profile}
                  avgWeeklyKm={
                    recentContext && recentContext.count > 0
                      ? recentContext.averageWeeklyKm
                      : null
                  }
                  statedWeeklyMinutes={
                    draftBaseline?.source === "self_reported"
                      ? draftBaseline.weeklyMinutes
                      : null
                  }
                />
              ) : raceTimeParsed ? (
                <p className="text-xs text-muted-foreground">
                  Add your running fitness below to see how this goal compares
                  with your recent running.
                </p>
              ) : null}
            </div>
          )}

          {/* Three questions, each under its own heading: the race, the week
          there is for it, and how hard it is. Fifteen fields at one weight
          read as a form with no end. */}
          {(runMode === "race_prep" || runMode === "rolling") && (
            <SectionHeading className="pt-4">Your week</SectionHeading>
          )}
          {/* ── Run days per week (race prep and a plan with no race date;
          freeform has no schedule) ── */}
          {(runMode === "race_prep" || runMode === "rolling") && (
            <div
              // The offer that opened this is about this row.
              ref={daysLink === null ? undefined : bringIntoView}
              className="space-y-2"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <SectionHeading size="compact">
                    Run days per week
                  </SectionHeading>
                  {daysLink !== null &&
                    weeklyRunDays === daysLink &&
                    weeklyRunDays !== saved.weeklyRunDays && (
                      <p className="mt-1 text-xs font-medium text-foreground">
                        Changed from{" "}
                        <span className="font-mono tabular-nums">
                          {saved.weeklyRunDays}
                        </span>{" "}
                        to{" "}
                        <span className="font-mono tabular-nums">
                          {weeklyRunDays}
                        </span>
                        . Save to use it.
                      </p>
                    )}
                  {liftDays + weeklyRunDays > 7 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      <span className="font-mono tabular-nums">{liftDays}</span>{" "}
                      lift and{" "}
                      <span className="font-mono tabular-nums">
                        {weeklyRunDays}
                      </span>{" "}
                      run days, so some days hold both.
                    </p>
                  )}
                  {runMode === "race_prep" &&
                    raceRunDaysNote(raceDistance, weeklyRunDays) && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {raceRunDaysNote(raceDistance, weeklyRunDays)}
                      </p>
                    )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <IconButton
                    variant="secondary"
                    aria-label="Decrease run days"
                    icon={<Minus className="size-4" />}
                    onClick={() => {
                      haptic();
                      setWeeklyRunDays((n) => Math.max(minRunDays, n - 1));
                    }}
                    disabled={weeklyRunDays <= minRunDays}
                    /* px, not rem: a control keeps its size with larger text,
                 so the heading beside it keeps the row (largeText). */
                    className="size-[44px] rounded-lg"
                  />
                  <span className="font-mono tabular-nums text-sm font-semibold min-w-[1.5rem] text-center">
                    {weeklyRunDays}
                  </span>
                  <IconButton
                    variant="secondary"
                    aria-label="Increase run days"
                    icon={<Plus className="size-4" />}
                    onClick={() => {
                      haptic();
                      setWeeklyRunDays((n) => Math.min(7, n + 1));
                    }}
                    disabled={weeklyRunDays >= 7}
                    className="size-[44px] rounded-lg"
                  />
                </div>
              </div>
              {/* Under the row, not in its narrow column (largeText). */}
              {runDaysNote && (
                <p className="text-xs text-muted-foreground">{runDaysNote}</p>
              )}
            </div>
          )}

          {runMode === "race_prep" && (
            <RunAvailabilitySettings
              value={runTimeLimits}
              onChange={setRunTimeLimits}
              preview={plannerState}
              hasConfirmedPace={
                planningEasyPaceSPerKm(profile.runFitness) !== null
              }
            />
          )}

          {takesStart && (
            <div id="running-starting-point">
              <RunningBaselineSettings
                value={shownBaseline}
                onChange={(next) => {
                  setBaselineRemoved(next === null);
                  setRunningBaseline(next);
                }}
                week={firstWeekOf(
                  planWeeks[0],
                  planningEasyPaceSPerKm(profile.runFitness)
                )}
                runWalkWeeks={!!newRunnerUntil && today < newRunnerUntil}
                source={
                  recentContext !== null &&
                  shownBaseline !== null &&
                  (shownBaseline === lastBlockStart ||
                    (runningBaseline === null && shownBaseline === recentStart))
                    ? usualRunningSource(recentContext, shownBaseline)
                    : null
                }
                fromLastBlock={
                  shownBaseline !== null &&
                  shownBaseline === lastBlockStart &&
                  (programState?.runPlan?.mode === "race_prep" ||
                    programState?.runPlan?.mode === "rolling")
                }
                plan={programState?.runPlan}
                programme={programState}
                recentStart={recentStart}
                defaultExperience={startExperience}
              />
            </div>
          )}
          {runMode === "freeform" && (
            <div id="weekly-running-goal">
              <NonRaceGoalSettings
                value={nonRaceGoal}
                onChange={setNonRaceGoal}
              />
            </div>
          )}

          {/* ── Pgm6 tuning knobs (race prep and rolling plans) ── */}
          {(runMode === "race_prep" || runMode === "rolling") && (
            <>
              <SectionHeading className="pt-4">How hard it is</SectionHeading>
              <RunTuningSettings
                value={{ volume: runVolume, difficulty: runDifficulty }}
                onChange={(next) => {
                  setRunVolume(next.volume);
                  setRunDifficulty(next.difficulty);
                }}
                effect={tuningEffect}
              />
              {/* Lift4 (10): the race-setup answer on the leg trim, changeable
              here for as long as the race runs. */}
              {runMode === "race_prep" && lifts && legTrimCut > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <SectionHeading size="compact">
                      Lighten leg sessions while your runs build
                    </SectionHeading>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {`${legTrimEffect(legTrimCut)}.`}
                    </p>
                  </div>
                  <Toggle
                    checked={raceLegTrim}
                    label="Lighten leg sessions while your runs build"
                    onChange={() => setRaceLegTrim((v) => !v)}
                  />
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* ── Stop running (TrainWk1 step 6; Q33's pair) ── */}
      {!addingRunning &&
        (stopHeld ? (
          <p className="text-xs text-muted-foreground">{stopHeldLine}</p>
        ) : (
          <SettingsGroup
            footer={
              <span role="status">
                {stopTried && stopRefused
                  ? stopRefused.sentence
                  : "Your saved runs stay. Your plan’s run days go."}
              </span>
            }
          >
            <SettingsRow
              destructive
              label="Stop running"
              onClick={() =>
                stopRefused ? setStopTried(true) : setConfirmStop(true)
              }
            />
          </SettingsGroup>
        ))}
      <StopSportDialog
        sport="running"
        open={confirmStop}
        ends={stopEnds || null}
        busy={stopping}
        ready={readiness === "ready"}
        onCancel={() => setConfirmStop(false)}
        onConfirm={() => void stopRunning()}
      />

      {/* ── Sticky save bar (only when there's a run-plan change) ─────── */}
      {(dirty || saving) && (
        <div
          className="sticky z-20 -mx-[16px] px-[16px] pt-3 pb-3 bg-background/92 backdrop-blur border-t border-border shadow-[var(--ds-shadow-nav)] transparency-reduce:backdrop-blur-none transparency-reduce:bg-background"
          style={{
            bottom:
              "calc(var(--tab-bar-height) + var(--safe-bottom) + var(--mini-bar-height, 0px))",
          }}
        >
          {loadFailed && (
            <p
              id="run-plan-load-failed"
              className="mb-2 text-center text-xs text-muted-foreground"
            >
              Couldn’t load your{" "}
              {readiness === "failed" ? "programme" : "recent runs"}. Reopen
              this page to try again.
            </p>
          )}
          {/* Keyed by the goal chosen, so a new goal draws a new button.
              The iPhone app kept painting "Save race plan" in this frosted
              sticky bar after No race or Plan, no race was chosen, though
              the label had changed (owner's recording, 23 November 2026):
              WebKit can leave a backdrop-filtered layer's old text on
              screen. Not keyed by the label, which would drop focus from
              the button as it turns to "Saving…". */}
          <Button
            key={runMode}
            variant="sport"
            fullWidth
            onClick={invalid ? revealInvalidField : handleSave}
            disabled={!dirty || saving || (!invalid && !saveReady)}
            loading={waitingToSave}
            // The spinner replaces the label, so the label stays the name.
            aria-label={waitingToSave ? saveLabel : undefined}
            aria-disabled={invalid || undefined}
            aria-describedby={loadFailed ? "run-plan-load-failed" : undefined}
            className={cn(
              // The bar's own shape and muted treatment, kept from before
              // the primitive.
              "rounded-2xl py-3.5 font-bold disabled:opacity-60",
              (!dirty || invalid || saving || !saveReady) &&
                "bg-muted chip-edge text-muted-foreground opacity-60"
            )}
          >
            {saveLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
