/**
 * Pgm4 — the programme's settings, in two views.
 *
 * Pgm4 made this the single, FREE destination for editing an existing
 * programme, replacing the onboarding-RETAKE, the 6-step Pro-gated
 * ConfigurePlanModal wizard and the ProgramSettingsPanel sheet.
 * Reference-app audit (Pgm4 lock): Fitbod / Hevy / MacroFactor / Garmin /
 * Nike Run Club / Strava all edit goals/plan/equipment via grouped SETTINGS
 * fields with the plan re-deriving — none re-run onboarding, none use a
 * separate wizard, none gate basic plan-editing behind a paywall.
 *
 * One view: Settings → Lift plan, and Train's links, the lifting editor.
 * It had a second, "overview", for a Settings → Programme page that edited
 * nothing: the saved setup, a row for each place a part was set, and the
 * reset. Trim1 call 2 (the owner, 11 November 2026: "streamline all") took
 * that page out, since Settings now lists Lift plan and Run plan itself,
 * and the reset moved to this editor's foot.
 *
 * Save model (the lift editor):
 *   - The two engine toggles (auto-progression, small plates) live-save via
 *     `updateSettings` — no rebuild.
 *   - Every plan-shaping field (focus, experience, lift days, equipment,
 *     injuries) is a DRAFT. A single "Save changes" action runs `buildPlan`
 *     then the `configurePlan` CF with `preserveHistory: true` (week number
 *     / weekHistory / fatigue survive — only the lift workouts + run plan
 *     regenerate), gated behind a single confirmation. The nutrition phase
 *     and the run plan are threaded through unchanged; Nutrition and Run
 *     plan own them.
 *   - "Reset programme", at the foot, calls the destructive
 *     `regenerateProgram` (Week 1 + cleared weekHistory), behind its own
 *     confirmation.
 *
 * NOT here (Pgm4 lock): identity edits (name/gender/age/body metrics/units)
 * stay in Settings → Profile / Units. The day-by-day weekly layout stays in
 * ScheduleLayoutSheet, which this editor links to.
 */
import { appErrorMessage } from "@/lib/callableErrors";
import {
  rollingGoalOf,
  runModeWithPlan,
} from "@/features/program/programMaintenance";
import { useId, useMemo, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { BottomSheet } from "@/components/ui/BottomSheet";
import {
  Target,
  Dumbbell,
  Warehouse,
  User,
  PersonStanding,
  Award,
  Sparkles,
  Check,
  AlertTriangle,
  CalendarDays,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { THEME } from "@/lib/theme";
import { haptic } from "@/lib/haptic";
import { focusLabel } from "@/features/program/trainingBlock";
import { Toggle } from "@/components/ui/Toggle";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import BaseSectionLabel from "@/components/ui/SectionLabel";
import SectionHeading from "@/components/ui/SectionHeading";
import { logger } from "@/lib/logger";
import { buildPlan } from "@/features/program/planBuilder";
import { fetchLastSets } from "@/features/program/savedLastSets";
import {
  configureLiftPlan,
  liftPlanInput,
  planSaveRejection,
  savedLiftPlan,
} from "@/features/program/liftPlanRebuild";
import {
  focusRepSummary,
  represcribeWorkouts,
} from "@/features/program/represcribe";
import {
  levelSetsUpdate,
  raisedSupportingSets,
} from "@/features/program/levelSets";
import {
  buildsNoPullDay,
  goalLabel,
  asksPullUps,
  pullUpBarWhenChosen,
  takesBarbellAtHome,
  takesPullUpBar,
} from "@/features/program/programLabels";
import { noEquipmentPullNote } from "@/features/program/noEquipment";
import {
  chooseSplit,
  splitLabel,
  splitRationale,
} from "@/features/program/programEngine";
import {
  computeProgrammeChanges,
  levelSetsOfferNote,
  levelSetsWithFocusNote,
  programmePreservationNote,
  PULL_UPS_CHANGE,
} from "@/lib/programmeChanges";
import SessionLengthLabel from "./SessionLengthLabel";
import { SESSION_MINUTES_OPTIONS } from "@/features/program/sessionFit";
import ChoiceRadioGroup, {
  type ChoiceRadioOption,
} from "@/components/onboarding/ChoiceRadioGroup";
import ExerciseWarning from "@/components/legal/ExerciseWarning";
import PendingChangesSummary from "./PendingChangesSummary";
import PullUpsQuestion from "@/components/onboarding/PullUpsQuestion";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import type {
  PrimaryGoal,
  Goal,
  ProgramState,
  ProgramSettings,
  Experience,
  Equipment,
} from "@/features/program/programTypes";
import type { ProgramReadiness } from "@/features/program/useProgram";
import { DEFAULT_PROGRAM_SETTINGS } from "@/features/program/programTypes";
import { smallPlatesHint } from "@/lib/liftRules";
import type { UserProfile } from "@/lib/auth";
import { sportChange, sportChangeRefusal } from "@/lib/sportChange";
import { localDateString } from "@/lib/dateHelpers";
import StopSportDialog from "./StopSportDialog";

type LiftPickerSheet = "focus" | "experience" | "equipment" | "injuries" | null;

// RunMode / RaceDistance / Experience / Equipment are imported from the
// single-source measure vocabularies (D3) — no longer re-declared here.
interface ProgrammeSettingsProps {
  recentLayoff?: import("@/features/program/layoffDetection").LayoffClass;
  /** `useProgram().recentRuns`: the saved runs read with the layoff, null
   *  while unread. A save rebuilds this week's race runs, and a running
   *  starting point climbs from what these say was done; without them the
   *  week is built as if every run so far had been followed. */
  recentRuns:
    readonly import("@/features/program/layoffDetection").DatedRun[] | null;
  profile: UserProfile;
  programState: ProgramState | null;
  /** `useProgram().readiness`: whether `programState` is the server's copy
   *  yet. Save changes builds the new plan on it and commits against it,
   *  and Reset rebuilds from it, so neither runs before "ready". While the
   *  programme loads it is null or the cached copy, and a save built on
   *  null starts from no programme and is refused as a conflict. */
  readiness: ProgramReadiness;
  /** Live-saves the engine toggles (auto-progression / small plates). */
  updateSettings: (patch: Partial<ProgramSettings>) => Promise<unknown> | void;
  /** Destructive rebuild of the lifts from scratch (Week 1, clears
   *  weekHistory). The run plan stays where it is (`layoutRunWeek`). */
  regenerateProgram: (
    goal?: string,
    weeklyTarget?: number
  ) => Promise<void> | void;
  /** Re-hydrates profile state after the atomic server-side rebuild. */
  refreshProfile: () => Promise<void>;
  /** Opens the day-by-day weekly-layout editor (ScheduleLayoutSheet). */
  onOpenWeeklyLayout: () => void;
  /** Optional hook so the host can refresh after a save. */
  onSaved?: () => void;
  /**
   * Drawn after the form's last group and before Reset programme: the
   * page's own additions (the rest timer, the week's volume), so the
   * reset stays the last thing on the page.
   */
  afterForm?: React.ReactNode;
  /**
   * Blk1 (5): initialises the training-focus DRAFT (mount only) so the
   * block-creation hand-off lands on a prefilled form. The saved profile
   * value is untouched until the user commits through the normal save —
   * the per-field diff then flags the change like any manual edit.
   */
  prefillGoal?: PrimaryGoal;
  /**
   * Blk2: the focus owned by the active training block, if any. When set,
   * the training-focus picker becomes a read-only display — the block is
   * the one place that setting lives while it runs, so two editable copies
   * would be exactly the drift Blk1's original confusion came from.
   *
   * Also threaded into the rebuild, so a save cannot move `primaryGoal`
   * away from the block's focus even if some future caller forgets.
   */
  activeBlockFocus?: PrimaryGoal;
}

/* Programme-settings convenience wrapper — delegates to the shared
   SectionHeading primitive so the treatment can't drift; each field
   group wrapper owns the vertical stack spacing (`space-y-2`). */
function GroupHeading({ children }: { children: React.ReactNode }) {
  return <SectionHeading size="compact">{children}</SectionHeading>;
}

interface PickerOptionRowProps {
  selected: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  label: string;
  desc?: string;
  disabled?: boolean;
}

function PickerOptionRow({
  selected,
  onSelect,
  icon,
  label,
  desc,
  disabled,
}: PickerOptionRowProps) {
  return (
    <div className="@container">
      <Button
        type="button"
        variant="ghost"
        fullWidth
        onClick={() => {
          haptic("select");
          onSelect();
        }}
        disabled={disabled}
        aria-pressed={selected}
        className={cn(
          "h-auto min-h-[60px] justify-start gap-3 rounded-2xl border px-3.5 py-3 text-left whitespace-normal font-normal",
          "bg-card text-foreground surface-flat hover:bg-muted/40",
          selected
            ? "border-primary ring-1 ring-primary"
            : "border-border/70 dark:border-transparent"
        )}
      >
        <span className="shrink-0 text-muted-foreground @max-[15em]:hidden">
          {icon}
        </span>
        <span className="min-w-0 flex-1 break-words hyphens-auto">
          <span className="block text-body font-bold leading-tight">
            {label}
          </span>
          {desc ? (
            <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
              {desc}
            </span>
          ) : null}
        </span>
        {selected && !disabled ? (
          <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
        ) : null}
      </Button>
    </div>
  );
}

// Each focus uses Tropos's drawn exercise / runner art, matching setup's
// goal cards without stock photography. Selection stays neutral (DS10
// call 1) because the page is already the lift plan.
const FOCUS_OPTIONS: ChoiceRadioOption<PrimaryGoal>[] = [
  {
    value: "hypertrophy",
    label: "Build muscle",
    desc: "Higher reps, more volume",
    art: { kind: "exercise", id: "db-curl" },
  },
  {
    value: "strength",
    label: "Get stronger",
    desc: "Lower reps, heavier compounds",
    art: { kind: "exercise", id: "squat" },
  },
  {
    value: "fat_loss",
    label: "Lose fat",
    // The engine builds this focus as Build muscle (`roleTable.ts`), not
    // high-rep "conditioning" work: the lifting keeps strength and muscle
    // while the calorie deficit does the fat loss (Lift4 (4)).
    desc: "Keeps your strength and muscle as you lose fat",
    art: { kind: "exercise", id: "kettlebell-swing" },
  },
  {
    value: "general",
    label: "General fitness",
    desc: "Balanced general training",
    art: { kind: "exercise", id: "push-ups" },
  },
  {
    value: "running",
    label: "Support my running",
    desc: "Lifting that complements your runs",
    art: { kind: "run", pose: "run-easy" },
  },
];

const EXPERIENCE_OPTIONS: {
  id: Experience;
  label: string;
  desc: string;
  icon: React.ReactNode;
}[] = [
  {
    id: "beginner",
    label: "Beginner",
    desc: "0 – 6 months of consistent training",
    icon: <Target size={20} style={{ color: THEME.chrome.text }} />,
  },
  {
    id: "intermediate",
    label: "Intermediate",
    desc: "6 months – 2 years of training",
    icon: <Award size={20} style={{ color: THEME.chrome.text }} />,
  },
  {
    id: "advanced",
    label: "Advanced",
    desc: "2+ years of structured training",
    icon: <Sparkles size={20} className="text-foreground" />,
  },
];

const EQUIPMENT_OPTIONS: {
  id: Equipment;
  label: string;
  desc: string;
  icon: React.ReactNode;
}[] = [
  {
    id: "full_gym",
    label: "Full gym",
    desc: "Barbells, dumbbells, cables, machines",
    icon: <Warehouse size={20} className="text-foreground" />,
  },
  {
    id: "home_gym",
    label: "Home gym",
    desc: "Dumbbells, bench",
    icon: <Dumbbell size={20} className="text-foreground" />,
  },
  {
    id: "minimal",
    label: "Minimal",
    desc: "Dumbbells and bodyweight",
    icon: <User size={20} className="text-foreground" />,
  },
  {
    id: "no_equipment",
    label: "No equipment",
    desc: "Bodyweight, on the floor",
    icon: <PersonStanding size={20} className="text-foreground" />,
  },
];

const INJURY_OPTIONS: {
  id: string;
  label: string;
  desc: string;
  icon: React.ReactNode;
}[] = [
  {
    id: "none",
    label: "No injuries",
    desc: "No limitations",
    icon: <Check size={20} className="text-foreground" />,
  },
  {
    id: "lower_back",
    label: "Lower back",
    desc: "Avoids heavy loads on your spine",
    icon: <AlertTriangle size={20} className="text-muted-foreground" />,
  },
  {
    id: "shoulder",
    label: "Shoulder",
    desc: "Adjusts pressing movements",
    icon: <AlertTriangle size={20} className="text-muted-foreground" />,
  },
  {
    id: "knee",
    label: "Knee",
    desc: "Adjusts squat and lunge variations",
    icon: <AlertTriangle size={20} className="text-muted-foreground" />,
  },
  {
    id: "elbow",
    label: "Elbow",
    desc: "Swaps heavy curls and dips for cable work",
    icon: <AlertTriangle size={20} className="text-muted-foreground" />,
  },
  {
    id: "wrist",
    label: "Wrist",
    desc: "Picks neutral-grip and machine variants",
    icon: <AlertTriangle size={20} className="text-muted-foreground" />,
  },
];

export default function ProgrammeSettings({
  recentLayoff = "none",
  recentRuns,
  profile,
  programState,
  readiness,
  updateSettings,
  regenerateProgram,
  refreshProfile,
  onOpenWeeklyLayout,
  onSaved,
  afterForm,
  prefillGoal,
  activeBlockFocus,
}: ProgrammeSettingsProps) {
  const loadFailedId = useId();
  // ── Persisted values (also the dirty-check baseline) ──────────────
  const saved = useMemo(() => savedLiftPlan(profile), [profile]);

  // ── Draft state ───────────────────────────────────────────────────
  const [primaryGoal, setPrimaryGoal] = useState<PrimaryGoal>(
    prefillGoal ?? saved.primaryGoal
  );
  // Nutrition phase is NO LONGER editable here — it's DERIVED from goal
  // weight vs current (the locked goalWeightPlan / MacroFactor model, owned
  // by /settings/nutrition). This editor showed a direct cut/lean-bulk/recomp
  // picker that wrote `program.goal` independently of goal weight, so the two
  // could disagree (pick "Cut" here while goal weight said maintain → drift).
  // We keep the current phase as a plain derived value and thread it through
  // buildPlan unchanged; the read-only card below links out to change it.
  const nutritionPhase: Goal = saved.nutritionPhase;
  const [experience, setExperience] = useState<Experience>(saved.experience);
  const [liftDays, setLiftDays] = useState<number>(saved.liftDays);
  const [sessionMinutes, setSessionMinutes] = useState<number>(
    saved.sessionMinutes
  );
  const [equipment, setEquipment] = useState<Equipment>(saved.equipment);
  const [barbellAtHome, setBarbellAtHome] = useState(saved.barbellAtHome);
  const [pullUpBar, setPullUpBar] = useState(saved.pullUpBar);
  const [pullUps, setPullUps] = useState(saved.pullUps);
  const [injuries, setInjuries] = useState<string[]>(saved.injuries);
  // D14 dedupe: run-plan fields are NO LONGER edited here — the focused
  // /settings/run-plan editor (RunPlanSettings) is the one place they
  // change, with run-only save semantics (never a full rebuild). This
  // editor reads the SAVED run values and threads them through the
  // rebuild unchanged, and renders a read-only Running summary that
  // links out (same treatment as the derived Nutrition phase card).

  const [openSheet, setOpenSheet] = useState<LiftPickerSheet>(null);
  const [saving, setSaving] = useState(false);
  const [confirmRebuild, setConfirmRebuild] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  // Stop lifting (TrainWk1 step 6): its own confirmation, and why it can't
  // be done when it can't (the last sport, a training block running).
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopRefused = sportChangeRefusal(
    profile,
    programState,
    "remove_lifting"
  );
  /* Lifting as the plan's one sport is said when Stop lifting is tried,
     not before: the foot of the page is no place to tell someone what to
     add. A training block is said up front: it is the plan's own state. */
  const [stopTried, setStopTried] = useState(false);
  const stopHeld = stopRefused?.refusal === "last_sport" ? null : stopRefused;

  const settings = programState?.settings ?? DEFAULT_PROGRAM_SETTINGS;

  // The per-field diff is the single source of truth: the recap shown in the
  // confirm modal and the dirty state both derive from it, so they can't drift.
  const changes = computeProgrammeChanges(saved, {
    primaryGoal,
    nutritionPhase,
    experience,
    liftDays,
    sessionMinutes,
    preferredSplit: saved.preferredSplit,
    equipment,
    barbellAtHome,
    pullUpBar,
    pullUps,
    injuries,
    // Run fields mirror `saved` — run edits live on /settings/run-plan,
    // so they can never appear in this editor's change recap.
    runMode: saved.runMode,
    weeklyRunDays: saved.weeklyRunDays,
    raceDistance: saved.raceDistance,
    raceTargetDate: saved.raceTargetDate,
    runVolume: saved.runVolume,
    runDifficulty: saved.runDifficulty,
  });
  const dirty = changes.length > 0;
  // Pgm5 (Q3): content edits now PRESERVE the user's workouts — only a
  // lift-days change re-derives the skeleton. The confirm copy must name the
  // customization reset for a day-count change, and reassure otherwise.
  const liftDaysChanged = liftDays !== saved.liftDays;
  const sessionMinutesChanged = sessionMinutes !== saved.sessionMinutes;
  // LIFT-EV-06 (owner decision 2026-08-09): a permanent goal change at the
  // SAME frequency used to be silent — buildPlan's preserve branch keeps the
  // workouts verbatim, so only the label moved. The confirm dialog now offers
  // a visible keep-or-represcribe choice (reusing the training-block
  // transform). The choice only exists when the preserve branch would run:
  // a day-count change rebuilds, and an active block owns the focus. A level
  // change never rebuilds (Lift4 (12)), so a focus changed with one still
  // needs the choice, and the new level re-aims the sessions.
  const focusChangedSameFrequency =
    primaryGoal !== saved.primaryGoal &&
    !liftDaysChanged &&
    !activeBlockFocus &&
    (programState?.workouts?.length ?? 0) > 0;
  // Eng1 call 6: a save that moves the level up offers, once, the
  // supporting lifts' sets for the new level (sets only, never a rebuild).
  // Not with new lift days (a rebuild) or a new length (the re-fit takes the
  // new level's sets already). The numbers the dialog says are the save's
  // own: the plan built with the update against the plan built without it,
  // once the dialog opens.
  const levelSetsCandidate =
    experience !== saved.experience &&
    !liftDaysChanged &&
    !sessionMinutesChanged &&
    levelSetsUpdate(programState, saved.experience, experience) !== null;
  const levelSets = useMemo(() => {
    if (!confirmRebuild || !levelSetsCandidate || !programState) return null;
    const minutes = programState.sessionMinutes;
    if (typeof minutes !== "number") return null;
    const input = liftPlanInput({
      profile,
      programState,
      saved,
      draft: {
        primaryGoal,
        experience,
        liftDays,
        sessionMinutes,
        equipment,
        barbellAtHome,
        pullUpBar,
        pullUps,
        injuries,
      },
      recentLayoff,
      recentRuns,
    });
    return raisedSupportingSets(
      buildPlan(input).programState.workouts,
      buildPlan({ ...input, updateSupportingSets: true }).programState.workouts,
      minutes
    );
  }, [
    confirmRebuild,
    levelSetsCandidate,
    programState,
    profile,
    saved,
    primaryGoal,
    experience,
    liftDays,
    sessionMinutes,
    equipment,
    barbellAtHome,
    pullUpBar,
    pullUps,
    injuries,
    recentLayoff,
    recentRuns,
  ]);

  // Reset rebuilds the lifts and leaves a run plan where it is (H9), so its
  // words say so when there is one.
  const keepsRunPlan =
    !!programState?.runPlan &&
    runModeWithPlan(profile, programState) !== "freeform";

  // A plan with no race date keeps its run days (Run24 (3)).
  const effectiveRunDays =
    saved.runMode === "freeform" && !rollingGoalOf(programState, profile)
      ? 0
      : saved.weeklyRunDays;

  // ── Derived display values (P1/P2/P3 — presentational only) ───────
  // P3: the engine derives the split from weekly lift days (chooseSplit); it
  // does NOT honour an explicit preference in this rebuild path. Surface the
  // split it WILL generate for the current draft so the picker reads honestly
  // rather than implying control the generation doesn't grant.
  // A save at the same lift days keeps the week's structure (Pgm5), so the
  // split and its reason are the saved setup's until the days change.
  const draftNoPull = buildsNoPullDay(equipment);
  const savedNoPull = buildsNoPullDay(saved.equipment);
  const generatedSplitLabel = splitLabel(chooseSplit(liftDays, draftNoPull));
  // Pgm5 (Q1): the split is shown, not chosen. Prefer the actual current
  // structure (programState.splitType); fall back to what the engine would
  // derive for the saved lift-days, as for a split this build can't name
  // (a newer app's).
  const currentSplitLabel =
    splitLabel(programState?.splitType) ||
    splitLabel(chooseSplit(saved.liftDays, savedNoPull));
  const pullNote = noEquipmentPullNote(
    equipment,
    pullUpBar,
    experience,
    pullUps
  );

  // P2: weekly-layout preview counts, derived from the draft lift/run days
  // (consistent with the double-day warning) — no stored weekSchedule needed.
  const weekLiftDays = liftDays;
  const weekRunDays = effectiveRunDays;
  const weekDoubleDays = Math.max(0, weekLiftDays + weekRunDays - 7);
  const weekRestDays = Math.max(0, 7 - weekLiftDays - weekRunDays);

  function toggleInjury(id: string) {
    if (id === "none") {
      setInjuries((prev) => (prev.includes("none") ? [] : ["none"]));
      return;
    }
    setInjuries((prev) => {
      const withoutNone = prev.filter((i) => i !== "none");
      return prev.includes(id)
        ? withoutNone.filter((i) => i !== id)
        : [...withoutNone, id];
    });
  }

  /**
   * `represcribe` is the LIFT-EV-06 choice: re-aim the preserved workouts'
   * rep targets at the new focus via the same transform training blocks use.
   * Undo semantics (deliberate, documented in the handoff ledger): the
   * transform is invertible by re-application — changing the focus back
   * re-offers the choice in the opposite direction, so no snapshot is kept.
   */
  async function applyRebuild(represcribe = false, updateSets = false) {
    // Not before the programme has loaded (`readiness`); the buttons wait
    // too, and this holds for any other way in.
    if (saving || readiness !== "ready") return;
    setConfirmRebuild(false);
    setSaving(true);
    try {
      // A lift the save builds with no history starts from the person's
      // last session of it (owner, 29 November 2026).
      const lastSets = await fetchLastSets(profile.uid);
      const plan = buildPlan({
        ...liftPlanInput({
          profile,
          programState,
          saved,
          draft: {
            primaryGoal,
            experience,
            liftDays,
            sessionMinutes,
            equipment,
            barbellAtHome,
            pullUpBar,
            pullUps,
            injuries,
          },
          recentLayoff,
          recentRuns,
          ...(lastSets ? { lastSets } : {}),
        }),
        // Eng1 call 6: the person's answer to the supporting-sets offer.
        ...(updateSets && levelSets ? { updateSupportingSets: true } : {}),
      });

      // LIFT-EV-06: the user chose "update my sessions" — apply the block
      // transform to the preserved workouts before they travel. buildPlan's
      // preserve branch has handed back the verbatim prescription, so this
      // lands on exactly the input the training-block writers see.
      if (represcribe && focusChangedSameFrequency) {
        plan.programState.workouts = represcribeWorkouts(
          plan.programState.workouts,
          primaryGoal,
          experience,
          plan.programState.settings?.loadUnit,
          plan.programState.settings?.smallPlates === true
        );
      }

      await configureLiftPlan(plan, profile, programState);

      // configurePlan writes through the Admin SDK, outside updateProfile's
      // optimistic local-state path. Re-hydrating the authoritative profile
      // also retriggers useProgram's loader, so the form and programme cannot
      // keep showing (or later re-save) the pre-change experience/schedule.
      try {
        await refreshProfile();
      } catch (refreshErr) {
        // The atomic server write has already succeeded. Do not tell the user
        // the save failed (or invite a duplicate retry); reload as the
        // authoritative fallback, matching onboarding's post-callable path.
        logger.warn(
          "[ProgrammeSettings] plan saved but profile refresh failed; reloading",
          refreshErr
        );
        toast.success("Plan updated");
        onSaved?.();
        window.location.reload();
        return;
      }
      toast.success("Plan updated");
      onSaved?.();
    } catch (err) {
      logger.error("[ProgrammeSettings] save failed:", err);
      const rejection = planSaveRejection(
        err,
        "Your programme changed. Reopen settings to review the latest plan before saving."
      );
      if (rejection.refresh) {
        await refreshProfile().catch((error) =>
          logger.warn("Plan refresh failed", error)
        );
      }
      toast.error(rejection.message);
    } finally {
      setSaving(false);
    }
  }

  /** Takes lifting off the plan: its lift days go, and everything logged
   *  stays (`sportChange`'s `remove_lifting`). */
  async function stopLifting() {
    if (stopping || readiness !== "ready") return;
    const change = sportChange(
      {
        profile,
        programState,
        today: localDateString(new Date()),
        recentLayoff,
        recentRuns,
      },
      { kind: "remove_lifting" }
    );
    if (!change.ok) {
      setConfirmStop(false);
      toast.error(change.sentence);
      return;
    }
    setStopping(true);
    try {
      const plan = buildPlan(change.input);
      Object.assign(plan.profileUpdates, change.patch);
      await configureLiftPlan(plan, profile, programState);
      setConfirmStop(false);
      try {
        await refreshProfile();
      } catch (refreshErr) {
        // Saved; reload rather than invite a second try (as Save changes).
        logger.warn(
          "[ProgrammeSettings] lifting stopped but profile refresh failed; reloading",
          refreshErr
        );
        toast.success("Lifting stopped");
        window.location.reload();
        return;
      }
      toast.success("Lifting stopped");
      onSaved?.();
    } catch (err) {
      logger.error("[ProgrammeSettings] stop lifting failed:", err);
      const rejection = planSaveRejection(
        err,
        "Your programme changed. Reopen settings to review the latest plan before saving."
      );
      if (rejection.refresh) {
        await refreshProfile().catch((error) =>
          logger.warn("Plan refresh failed", error)
        );
      }
      toast.error(rejection.message);
    } finally {
      setStopping(false);
    }
  }

  async function applyReset() {
    // As applyRebuild: a reset made while the programme loads was built
    // from no programme at all.
    if (readiness !== "ready") return;
    setConfirmReset(false);
    try {
      await regenerateProgram();
      toast.success("Programme reset");
    } catch (err) {
      logger.error("[ProgrammeSettings] reset failed:", err);
      toast.error(
        appErrorMessage(err, "Couldn’t reset your programme. Try again.")
      );
    }
  }

  /* The commit buttons (Save changes, and the dialog's Save and Reset) wait
     for the programme: the primitive's loading state while it loads, the
     label staying the name under the spinner; unavailable if the load
     failed, with one line saying so. Cancel never waits. */
  const programReady = readiness === "ready";
  const waitingForProgramme = readiness === "pending";
  const loadFailed = readiness === "failed";
  const loadFailedLine = (id: string, className: string) =>
    loadFailed ? (
      <p id={id} className={cn("text-xs text-muted-foreground", className)}>
        Couldn’t load your programme. Reopen this page to try again.
      </p>
    ) : null;
  const dialogLoadFailedId = `${loadFailedId}-dialog`;
  const confirmTitleId = `${loadFailedId}-confirm-title`;
  function commitWaits(label: string) {
    return {
      disabled: !programReady,
      loading: waitingForProgramme,
      "aria-label": waitingForProgramme ? label : undefined,
      "aria-describedby": loadFailed ? dialogLoadFailedId : undefined,
    };
  }

  /* ── Confirmation modal (the rebuild, and the reset at the foot) ──
     The shared dialog: focus moves in and stays there, Escape and the
     device's Back cancel, and focus goes back to the button that opened
     it. Above the settings sheet, as before. */
  const closeConfirm = () => {
    setConfirmRebuild(false);
    setConfirmReset(false);
  };
  const confirmModal = (
    <Dialog
      open={confirmRebuild || confirmReset}
      onClose={closeConfirm}
      role="alertdialog"
      labelledBy={confirmTitleId}
      size="md"
      overlayClassName="bg-black/60 z-[60]"
      className="z-[61] p-4 max-w-sm"
    >
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <div
            className="size-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: `${THEME.amber}1F` }}
          >
            <AlertTriangle className="size-4" style={{ color: THEME.amber }} />
          </div>
          <div className="min-w-0">
            <h3
              id={confirmTitleId}
              className="text-sm font-semibold text-foreground"
            >
              {confirmReset ? "Reset programme?" : "Save changes?"}
            </h3>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              {confirmReset
                ? keepsRunPlan
                  ? "This rebuilds your lifts from scratch with your current settings. Lifting starts again at Week 1 and past week summaries clear. Your run plan stays where it is. Your logged workouts and runs stay in Progress."
                  : "This rebuilds your programme from scratch with your current settings. You start again at Week 1 and past week summaries clear. Your logged workouts and runs stay in Progress."
                : focusChangedSameFrequency
                  ? `New focus: ${goalLabel(primaryGoal)}. Update your sessions to re-aim working sets at ${focusRepSummary(primaryGoal, experience)} reps. Weights come down where a target rises, and ${sessionMinutesChanged ? "your exercises, history and week number stay, with your sets refitted to the new session length" : levelSets ? "your exercises, history and week number stay" : "your exercises, sets, history and week number stay"}.${levelSets ? levelSetsWithFocusNote(levelSets) : ""} Or keep your current sessions and change the focus only.`
                  : levelSets
                    ? levelSetsOfferNote({
                        ...levelSets,
                        weekNumber: programState?.weekNumber,
                      })
                    : programmePreservationNote({
                        liftDaysChanged,
                        weekNumber: programState?.weekNumber,
                        levelChanged: experience !== saved.experience,
                        pullUpsChanged: changes.some(
                          (change) => change.label === PULL_UPS_CHANGE
                        ),
                        ...(sessionMinutesChanged
                          ? { sessionMinutesTo: sessionMinutes }
                          : {}),
                      })}
            </p>
          </div>
        </div>

        {/* What's changing — recap of the touched fields (rebuild only). */}
        {!confirmReset && changes.length > 0 && (
          <div className="rounded-xl bg-muted/60 px-3 py-2.5">
            <BaseSectionLabel className="mb-1.5 text-foreground">
              Changes
            </BaseSectionLabel>
            <ul className="space-y-1 max-h-44 overflow-y-auto">
              {changes.map((c) => (
                <li
                  key={c.label}
                  className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs"
                >
                  <span className="text-muted-foreground">{c.label}</span>
                  {/* With no room beside the name, the change takes the line
                      under it, and breaks at the arrow. */}
                  <span className="ml-auto min-w-0 text-right font-medium text-foreground">
                    <span className="text-muted-foreground">{c.from}</span>{" "}
                    <span className="inline-block">
                      <span className="mr-1 text-muted-foreground">→</span>
                      {c.to}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {loadFailedLine(dialogLoadFailedId, "leading-relaxed")}
        {!confirmReset && focusChangedSameFrequency ? (
          /* LIFT-EV-06: the keep-or-represcribe choice. Two explicit
               saves — neither outcome is the silent default. */
          <div className="space-y-2 pt-1">
            <Button
              variant="neutral"
              fullWidth
              {...commitWaits("Save and update sessions")}
              onClick={() => void applyRebuild(true, true)}
            >
              Save and update sessions
            </Button>
            <Button
              variant="secondary"
              fullWidth
              {...commitWaits("Save, keep current sessions")}
              onClick={() => void applyRebuild(false)}
            >
              Save, keep current sessions
            </Button>
            <Button variant="ghost" fullWidth onClick={closeConfirm}>
              Cancel
            </Button>
          </div>
        ) : !confirmReset && levelSets ? (
          /* Eng1 call 6: moving up a level, the supporting lifts' sets,
               asked once in this save. Two explicit saves. */
          <div className="space-y-2 pt-1">
            <Button
              variant="neutral"
              fullWidth
              {...commitWaits("Save and update sets")}
              onClick={() => void applyRebuild(false, true)}
            >
              Save and update sets
            </Button>
            <Button
              variant="secondary"
              fullWidth
              {...commitWaits("Save, keep sets")}
              onClick={() => void applyRebuild(false, false)}
            >
              Save, keep sets
            </Button>
            <Button variant="ghost" fullWidth onClick={closeConfirm}>
              Cancel
            </Button>
          </div>
        ) : (
          <div className="flex gap-2 pt-1">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={closeConfirm}
            >
              Cancel
            </Button>
            <Button
              variant={confirmReset ? "destructive" : "primary"}
              className="flex-1"
              {...commitWaits(confirmReset ? "Reset" : "Save")}
              onClick={
                confirmReset ? applyReset : () => void applyRebuild(false)
              }
            >
              {confirmReset ? "Reset" : "Save"}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );

  const experienceLabel =
    EXPERIENCE_OPTIONS.find((opt) => opt.id === experience)?.label ??
    experience;
  const equipmentLabel =
    EQUIPMENT_OPTIONS.find((opt) => opt.id === equipment)?.label ?? equipment;
  const activeInjuries = injuries.filter((id) => id !== "none");
  const injuriesSummary =
    activeInjuries.length === 0
      ? "No injuries"
      : activeInjuries
          .map((id) => INJURY_OPTIONS.find((opt) => opt.id === id)?.label ?? id)
          .join(", ");

  const selectEquipment = (nextEquipment: Equipment) => {
    // A setup chosen anew starts from its own bar answer;
    // back to the saved one, the saved answer.
    if (nextEquipment !== equipment) {
      setPullUpBar(
        nextEquipment === saved.equipment
          ? saved.pullUpBar
          : pullUpBarWhenChosen(nextEquipment)
      );
    }
    setEquipment(nextEquipment);
  };

  return (
    <div className="space-y-6 pb-6">
      {/* ── Group 1: Plan profile (summary rows → focused BottomSheet pickers) ── */}
      <div className="space-y-2">
        <SettingsGroup>
          {activeBlockFocus ? (
            /* Blk2: a block OWNS the focus while it runs, so this becomes a
               read-only display pointing at the one place that sets it. */
            <SettingsRow
              icon={Target}
              label="Training focus"
              description="Set by your training block."
              value={focusLabel(activeBlockFocus)}
            />
          ) : (
            <SettingsRow
              icon={Target}
              label="Training focus"
              value={focusLabel(primaryGoal)}
              onClick={() => setOpenSheet("focus")}
            />
          )}
          <SettingsRow
            icon={Award}
            label="Experience"
            value={experienceLabel}
            onClick={() => setOpenSheet("experience")}
          />
          <SettingsRow
            icon={Dumbbell}
            label="Equipment access"
            value={equipmentLabel}
            onClick={() => setOpenSheet("equipment")}
          />
          {takesBarbellAtHome(equipment) && (
            <SettingsRow
              label="A barbell and a rack"
              description="Squats, deadlifts and presses with the bar."
              trailing={
                <Toggle
                  checked={barbellAtHome}
                  label="A barbell and a rack"
                  onChange={() => setBarbellAtHome((v) => !v)}
                />
              }
            />
          )}
          {takesPullUpBar(equipment) && (
            <SettingsRow
              label="A pull-up bar"
              description="A doorway bar works. Pull-ups and chin-ups."
              trailing={
                <Toggle
                  checked={pullUpBar}
                  label="A pull-up bar"
                  onChange={() => setPullUpBar((v) => !v)}
                />
              }
            />
          )}
          {asksPullUps(equipment, pullUpBar, experience) && (
            <li className="px-[16px] py-3">
              <PullUpsQuestion
                heading="h3"
                headingClassName="text-base text-foreground"
                value={pullUps}
                onChange={setPullUps}
              />
            </li>
          )}
          <SettingsRow
            icon={AlertTriangle}
            label="Injuries"
            value={injuriesSummary}
            onClick={() => setOpenSheet("injuries")}
          />
        </SettingsGroup>
        {pullNote && (
          <p className="px-1 text-xs text-muted-foreground">{pullNote}</p>
        )}
        {openSheet !== "injuries" && <ExerciseWarning className="px-1" />}
      </div>

      {/* ── Group 2: Weekly schedule (inline segmented pickers + derived split + layout) ── */}
      <section className="space-y-2">
        <ul className="@container rounded-xl bg-card overflow-hidden divide-y divide-border/40 surface-flat">
          <li className="px-[16px] py-3 space-y-2">
            <GroupHeading>Lift days per week</GroupHeading>
            <SegmentedControl
              ariaLabel="Lift days per week"
              options={[2, 3, 4, 5, 6].map((d) => ({
                value: d,
                // Numeric picker labels follow the design rule: mono + tabular.
                label: <span className="font-mono tabular-nums">{d}</span>,
              }))}
              value={liftDays}
              onChange={setLiftDays}
            />
          </li>

          <li className="px-[16px] py-3 space-y-2">
            <GroupHeading>Session length</GroupHeading>
            <SegmentedControl
              ariaLabel="Minutes per lift session"
              options={SESSION_MINUTES_OPTIONS.map((n) => ({
                value: n,
                label: <SessionLengthLabel minutes={n} />,
              }))}
              value={sessionMinutes}
              onChange={setSessionMinutes}
              className="@container"
            />
            <p className="text-xs leading-snug text-muted-foreground">
              Warm-ups and rests included.
            </p>
          </li>

          {/* Pgm5 (Q1): split is a derived DISPLAY — the coach sets it from your
              weekly training days; the user expresses preference via lift-days +
              the exercise editor, not a split toggle. */}
          <SettingsRow
            label="Split"
            value={currentSplitLabel}
            description={
              <>
                {splitRationale(
                  liftDays,
                  liftDays === saved.liftDays ? savedNoPull : draftNoPull
                )}
                {liftDays !== saved.liftDays && (
                  <>
                    {" "}
                    At{" "}
                    <span className="font-mono tabular-nums">
                      {liftDays}
                    </span>{" "}
                    {liftDays === 1 ? "day" : "days"} it becomes{" "}
                    <span className="font-medium text-foreground">
                      {generatedSplitLabel}
                    </span>
                    .
                  </>
                )}
              </>
            }
          />

          {/* P2: weekly-layout preview — counts derived from the draft lift/run
              days; opens the existing day-by-day editor (ScheduleLayoutSheet). */}
          <SettingsRow
            icon={CalendarDays}
            label="Weekly layout"
            description={
              <>
                <span className="font-mono tabular-nums">{weekLiftDays}</span>{" "}
                lift
                {weekRunDays > 0 && (
                  <>
                    {" · "}
                    <span className="font-mono tabular-nums">
                      {weekRunDays}
                    </span>{" "}
                    run
                  </>
                )}
                {weekDoubleDays > 0 && (
                  <>
                    {" · "}
                    <span className="font-mono tabular-nums">
                      {weekDoubleDays}
                    </span>{" "}
                    double
                  </>
                )}
                {weekRestDays > 0 && (
                  <>
                    {" · "}
                    <span className="font-mono tabular-nums">
                      {weekRestDays}
                    </span>{" "}
                    rest
                  </>
                )}
              </>
            }
            onClick={onOpenWeeklyLayout}
          />
        </ul>
      </section>

      {/* ── Group 3: Advanced (engine toggles — live-save, no rebuild) ── */}
      <SettingsGroup title="Advanced" footer="These save as you switch them.">
        <SettingsRow
          label="Auto progression"
          description="Raises the weight or reps when you hit the target reps."
          trailing={
            <Toggle
              checked={settings.autoProgression}
              label="Auto progression"
              onChange={() =>
                updateSettings({ autoProgression: !settings.autoProgression })
              }
            />
          }
        />
        <SettingsRow
          label="I have small plates"
          description={smallPlatesHint(settings.loadUnit ?? "kg")}
          trailing={
            <Toggle
              checked={settings.smallPlates}
              label="I have small plates"
              onChange={() =>
                updateSettings({ smallPlates: !settings.smallPlates })
              }
            />
          }
        />
      </SettingsGroup>

      {afterForm}

      {/* Stop lifting (TrainWk1 step 6; the Train grill's Q33): lifting off
          the plan, as Run plan's Stop running takes running off. Refused
          with the reason when it would leave no sport, or while a training
          block runs. */}
      {stopHeld ? (
        <p className="px-1 text-xs text-muted-foreground">
          {stopHeld.sentence}
        </p>
      ) : (
        <SettingsGroup
          footer={
            <span role="status">
              {stopTried && stopRefused
                ? stopRefused.sentence
                : "Your saved workouts and best lifts stay. Your plan’s lift days go."}
            </span>
          }
        >
          <SettingsRow
            tone="destructive"
            label="Stop lifting"
            onClick={() =>
              stopRefused ? setStopTried(true) : setConfirmStop(true)
            }
          />
        </SettingsGroup>
      )}

      {/* Reset programme. It was the foot of Settings → Programme, a page
          that edited nothing; this editor is where the programme is set
          now (Trim1 call 2). */}
      <div className="pt-4">
        <SettingsGroup
          footer={
            keepsRunPlan
              ? "Rebuilds your lifts from Week 1; your run plan stays where it is. Past week summaries clear; logged workouts and runs stay in Progress."
              : "Rebuilds your programme from Week 1. Past week summaries clear; logged workouts and runs stay in Progress."
          }
        >
          <SettingsRow
            tone="destructive"
            label="Reset programme"
            onClick={() => setConfirmReset(true)}
          />
        </SettingsGroup>
      </div>

      {/* ── Sticky save bar ── */}
      {(dirty || saving) && (
        <div
          className="sticky z-20 -mx-[16px] px-[16px] pt-3 pb-3 bg-background/92 backdrop-blur border-t border-border shadow-[var(--ds-shadow-nav)] transparency-reduce:backdrop-blur-none transparency-reduce:bg-background"
          style={{
            bottom:
              "calc(var(--tab-bar-height) + var(--safe-bottom) + var(--mini-bar-height, 0px))",
          }}
        >
          <PendingChangesSummary
            count={changes.length}
            className="mb-2 text-center"
          />
          {!saving && loadFailedLine(loadFailedId, "mb-2 text-center")}
          <Button
            variant="neutral"
            fullWidth
            onClick={() => setConfirmRebuild(true)}
            disabled={!dirty || saving || !programReady}
            loading={!saving && waitingForProgramme}
            aria-label={
              !saving && waitingForProgramme ? "Save changes" : undefined
            }
            aria-describedby={!saving && loadFailed ? loadFailedId : undefined}
            className={cn(
              // The bar's own shape and muted treatment, kept from before
              // the primitive.
              "rounded-2xl py-3.5 font-bold disabled:opacity-60",
              (!dirty || saving || !programReady) &&
                "bg-muted chip-edge text-muted-foreground opacity-60"
            )}
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      )}

      {/* ── Focused picker sheets (keeps Settings → Lift plan compact & scannable) ── */}
      <BottomSheet
        open={openSheet === "focus"}
        onOpenChange={(open) => {
          if (!open) setOpenSheet(null);
        }}
        title="Training focus"
      >
        <div className="px-4 py-4">
          <ChoiceRadioGroup<PrimaryGoal>
            ariaLabel="Training focus"
            tone="neutral"
            options={FOCUS_OPTIONS}
            value={primaryGoal}
            onChange={(next) => {
              setPrimaryGoal(next);
              setOpenSheet(null);
            }}
          />
        </div>
      </BottomSheet>

      <BottomSheet
        open={openSheet === "experience"}
        onOpenChange={(open) => {
          if (!open) setOpenSheet(null);
        }}
        title="Experience"
      >
        <div className="px-4 py-4 space-y-2">
          {EXPERIENCE_OPTIONS.map((opt) => (
            <PickerOptionRow
              key={opt.id}
              selected={experience === opt.id}
              onSelect={() => {
                setExperience(opt.id);
                setOpenSheet(null);
              }}
              icon={opt.icon}
              label={opt.label}
              desc={opt.desc}
            />
          ))}
        </div>
      </BottomSheet>

      <BottomSheet
        open={openSheet === "equipment"}
        onOpenChange={(open) => {
          if (!open) setOpenSheet(null);
        }}
        title="Equipment access"
      >
        <div className="px-4 py-4 space-y-2">
          {EQUIPMENT_OPTIONS.map((opt) => (
            <PickerOptionRow
              key={opt.id}
              selected={equipment === opt.id}
              onSelect={() => {
                selectEquipment(opt.id);
                setOpenSheet(null);
              }}
              icon={opt.icon}
              label={opt.label}
              desc={opt.desc}
            />
          ))}
        </div>
      </BottomSheet>

      <BottomSheet
        open={openSheet === "injuries"}
        onOpenChange={(open) => {
          if (!open) setOpenSheet(null);
        }}
        title="Injuries"
      >
        <div className="px-4 py-4 space-y-3">
          <div className="space-y-2">
            {INJURY_OPTIONS.map((opt) => (
              <PickerOptionRow
                key={opt.id}
                selected={injuries.includes(opt.id)}
                onSelect={() => toggleInjury(opt.id)}
                icon={opt.icon}
                label={opt.label}
                desc={opt.desc}
              />
            ))}
          </div>
          <ExerciseWarning />
          <Button
            variant="neutral"
            fullWidth
            onClick={() => setOpenSheet(null)}
          >
            Done
          </Button>
        </div>
      </BottomSheet>

      {confirmModal}
      <StopSportDialog
        sport="lifting"
        open={confirmStop}
        busy={stopping}
        ready={programReady}
        onCancel={() => setConfirmStop(false)}
        onConfirm={() => void stopLifting()}
      />
    </div>
  );
}
