import { DURATION_FAST, EASE_OUT, SPRING_SNAP } from "@/lib/motion";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { formatCalories, CALORIE_UNIT } from "@/utils/formatNutrition";
import { formatSigned, withSign } from "@/utils/formatters";
import { m } from "framer-motion";
import {
  bodyWeightRateUnit,
  formatBodyWeight,
  formatBodyWeightDelta,
  formatWeightInUnit,
  kgToLb,
  lbToKg,
  resolveBodyWeightUnit,
  weeklyPaceText,
} from "@/lib/weightUnits";
import { AGE_YEARS, parseAgeYears } from "@/lib/bodyMetrics";
import { profileAge } from "@/lib/age";
import { haptic } from "@/lib/haptic";
import { Calculator, Minus, Plus, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import { ACTIVITY_LABELS } from "@/lib/tdee";
import type { ActivityLevel, TDEEResult } from "@/lib/tdee";
import {
  buildGoalWeightPersistPayload,
  buildKeptGoalPayload,
  directionForTarget,
  goalReachedOffer,
  MAINTAIN_DEADBAND_KG,
  type ActivityLevelSource,
  type GoalWeightPlan,
} from "@/lib/goalWeightPlan";
import { ACTIVITY_SHORT_NAMES } from "@/lib/stepActivity";
import {
  type PlannedTraining,
  higherLevel,
  plannedTrainingPhrase,
  planLevelMove,
} from "@/lib/trainingActivityLevel";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { usePlannedTraining } from "@/hooks/usePlannedTraining";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Button } from "@/components/ui/Button";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { IconButton } from "@/components/ui/IconButton";
import { resolveTargetDrift, shouldShowTargetDrift } from "@/lib/targetDrift";
import AccordionSection from "@/components/AccordionSection";
import { useMacroPalette } from "@/hooks/useMacroPalette";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import CalorieTargetOverride from "./CalorieTargetOverride";
import { macroInfeasibilityMessage } from "@/lib/macroInfeasibility";
import {
  adaptiveCalorieStatus,
  adaptiveCalorieStatusLabel,
} from "@/lib/adaptiveStatus";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import { LOW_CARB_G, restDaySplit } from "@/lib/phaseNutrition";
import {
  LOW_TARGET_FACTS,
  lowTargetOffer,
  lowTargetWords,
} from "@/lib/lowTarget";
import { targetLeavesLittle } from "@/lib/foodAfterTraining";
import { cutRateKg } from "@/lib/raceBuildCut";
import { useLowTargetKept } from "@/hooks/useLowTargetOffer";
import { MIN_TARGET_CALORIES } from "@/lib/macroConstants";
import {
  flooredPaceLine,
  learnedPaceAtFloor,
  paceAtFloor,
} from "@/lib/paceAtFloor";
import { appliedLearnedTarget, type CapState } from "@/lib/adaptiveTarget";
import { getNutritionPhase } from "@/lib/nutritionPhase";
import DeficitBmiNotice from "@/components/nutrition/DeficitBmiNotice";

interface NutritionSectionProps {
  profile: UserProfile;
  /** The age the calculator uses: `profileAge`, or the one being typed for
   *  an account with no year of birth. */
  age: number;
  setAge: (v: number) => void;
  activityLevel: ActivityLevel;
  setActivityLevel: (v: ActivityLevel) => void;
  currentKg: number;
  goalWeightKg: number;
  setGoalWeightKg: (v: number) => void;
  weeklyRateKg: number;
  setWeeklyRateKg: (v: number) => void;
  /** The goal or pace was changed here and is not saved yet. Until then the
   *  plan is the stored one, and nothing else saved here may turn it round
   *  (`buildKeptGoalPayload`). */
  goalEdited?: boolean;
  goalPlan: GoalWeightPlan;
  /** The engine's own result type rather than a hand-copied shape — the
   *  inline duplicate here silently omitted every field added to TDEEResult
   *  after it was written. */
  tdee: TDEEResult;
  updateProfile: (
    data: Partial<UserProfile>,
    opts?: { allowProtected?: boolean }
  ) => Promise<UpdateProfileResult>;
  /** Re-persist the freshly-computed targets for today's body. Supplied by
   *  SettingsNutrition, which owns the goal-weight persist recipe — the same
   *  payload its reactive save writes, so a recalculation and an edit cannot
   *  drift apart. */
  onRecalculate?: () => void;
  /** The programme Home's targets read, for the protein the training block
   *  sets. Absent, protein follows the goal's phase alone. */
  program?: ProgramState | null;
  logged?: PlannedTraining | null;
  /** Pro or in a trial: the target adapts. A free account's status line
   *  says what it gets instead (Q87). Absent reads as Pro. */
  isPro?: boolean;
  inline?: boolean;
}

export default function NutritionSection({
  profile,
  age,
  setAge,
  activityLevel,
  setActivityLevel,
  currentKg,
  goalWeightKg,
  setGoalWeightKg,
  weeklyRateKg,
  setWeeklyRateKg,
  goalEdited = false,
  goalPlan,
  tdee,
  updateProfile,
  onRecalculate,
  program,
  logged,
  isPro = true,
  inline = false,
}: NutritionSectionProps) {
  /** The age as typed, while the field is being edited. */
  const [ageDraft, setAgeDraft] = useState<string | null>(null);
  const [ageError, setAgeError] = useState<string | null>(null);
  const activityRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // The macros' colours from the shared palette, as everywhere else in the
  // app: each figure in the text colour, its macro's swatch beside its
  // name (DS10 call 3).
  const { accent: macroAccent, text: macroText } = useMacroPalette();

  const prefersReducedMotion = useReducedMotion();
  const latestActivityRef = useRef(0);
  /** A level on its way to the profile: the stored target is the old one's
   *  until then, which is not the body having changed. */
  const [savingLevel, setSavingLevel] = useState(false);
  /** The plan with something other than the goal changed. */
  const planWith = (change: {
    activityLevel?: ActivityLevel;
    customCalorieTarget?: number;
  }) => {
    const body = { ...profile, age, activityLevel, ...change };
    return goalEdited
      ? buildGoalWeightPersistPayload({
          profile: body,
          currentKg,
          targetKg: goalWeightKg,
          rateKgPerWeek: weeklyRateKg,
        })
      : buildKeptGoalPayload(body);
  };
  const saveLevel = async (
    level: ActivityLevel,
    activityLevelSource: ActivityLevelSource
  ) => {
    haptic("light");
    const mine = ++latestActivityRef.current;
    const prev = activityLevel;
    setActivityLevel(level);
    setSavingLevel(true);
    // The level and the target it gives in one save. Saved apart, the drift
    // notice below stood in between and said the body had changed.
    const { payload } = planWith({ activityLevel: level });
    const result = await updateProfile({
      ...payload,
      activityLevel: level,
      activityLevelSource,
    });
    if (latestActivityRef.current !== mine) return;
    setSavingLevel(false);
    if (!result.ok) setActivityLevel(prev);
  };

  const today = useLocalDateKey();
  const { planned, pending: planPending } = usePlannedTraining(
    profile,
    program,
    today
  );
  const planWeek =
    planned &&
    plannedTrainingPhrase(
      planned,
      resolveDistanceUnit(profile.preferredDistanceUnit)
    );
  /** The level the plan's training works out at, with a plan to read. */
  const calculatedLevel =
    planned && planWeek
      ? (planLevelMove(activityLevel, { ...profile, age }, planned) ??
        activityLevel)
      : null;
  // A decrease belongs to Food's checked offer. The calculator still
  // permits a deliberate choice from all levels.
  const planLevel =
    calculatedLevel &&
    higherLevel(activityLevel, calculatedLevel) === calculatedLevel
      ? calculatedLevel
      : null;
  const chosen = profile.activityLevelSource === "chosen";
  const followsPlan = !chosen && planLevel === activityLevel;
  const levelLine = !planLevel
    ? chosen
      ? "You chose this level."
      : null
    : followsPlan
      ? `Set for ${planWeek}.`
      : `${chosen ? "You chose this level. " : ""}Your plan has ${planWeek}, which works out at ${ACTIVITY_SHORT_NAMES[planLevel]}.`;

  const overrideRecipe = (customCalorieTarget?: number) =>
    planWith({ customCalorieTarget });

  /* The stored target was set from the body the user had at the time;
     `tdee.tdee` is maintenance for the body they have now. A cut therefore
     decays into a slower cut while the plan keeps naming the original pace —
     measured at a third slower after 12 kg. Adaptive TDEE answers this, but
     it is Pro-gated, so for a free user nothing closes the gap and nothing
     mentions it. Surfaced, never silently applied: the recalculation is the
     user's tap. */
  const adaptiveStatus = adaptiveCalorieStatus(profile, isPro);

  /* The grams shown are the ones Home shows (Nutr5): the display split at
     this plan's calories, on a rest day. The stored baseline
     (`profile.targetProtein`) is the goal's alone, and Settings showing it
     put two protein figures in front of the same person. */
  const split = useMemo(
    () =>
      restDaySplit(
        profile,
        {
          targetCalories: tdee.targetCalories,
          weightKg: currentKg,
          goal: goalPlan.fitnessGoal,
        },
        program
      ),
    [profile, tdee.targetCalories, currentKg, goalPlan.fitnessGoal, program]
  );
  const lowCarb =
    !split.aggressive && !split.infeasible && split.carbs < LOW_CARB_G;
  const drift = resolveTargetDrift(
    profile?.targetCalories,
    tdee.tdee,
    profile?.weeklyRateKg
  );
  /* The plan stored is still the one that got them here, and the one on this
     screen is maintenance: Home asks once, and this is where the answer can
     still be changed. */
  const reached =
    !!onRecalculate &&
    !savingLevel &&
    !goalEdited &&
    adaptiveStatus.kind !== "manual" &&
    goalReachedOffer(profile) !== null;
  const showDrift =
    !!onRecalculate &&
    !savingLevel &&
    !reached &&
    shouldShowTargetDrift({
      drift,
      freshTargetCalories: tdee.targetCalories,
      storedTargetCalories: profile.targetCalories,
      isManualOverride: adaptiveStatus.kind === "manual",
      isAdaptiveEngaged: adaptiveStatus.kind === "adapting",
    });
  /* The plan worked out for today's body is not always the target Food and
     Home count down from: that one was stored when the goal was last set.
     Said at the end of the status line, which has the room. A manual target
     is the sum's own last line, and an adapting one names itself. */
  const storedInUse =
    adaptiveStatus.kind === "formula" &&
    profile.targetCalories &&
    Math.abs(tdee.targetCalories - profile.targetCalories) >= 10
      ? profile.targetCalories
      : null;
  const weightUnit = resolveBodyWeightUnit(profile.preferredWeightUnit);
  const rateUnit = bodyWeightRateUnit(weightUnit);
  /* The weigh-in it was read from, not "goal reached": Progress reads the
     trend, which says how far there is to go for weeks after one. */
  const withinGoal =
    weightUnit === "kg"
      ? `${MAINTAIN_DEADBAND_KG} kg`
      : formatBodyWeightDelta(MAINTAIN_DEADBAND_KG, weightUnit);
  /* The target in force against what the body uses at rest, for the goal as
     it is being set: a learned target as it was last applied, else the one
     on this screen. */
  const learnedTarget =
    adaptiveStatus.kind === "adapting"
      ? (appliedLearnedTarget(profile.adaptiveCapState) ?? undefined)
      : undefined;
  /* What a blank override gives a member whose target has adapted. */
  const learnedWithoutOverride =
    adaptiveCalorieStatus({ ...profile, customCalorieTarget: 0 }, isPro)
      .kind === "adapting"
      ? (appliedLearnedTarget(profile.adaptiveCapState) ?? undefined)
      : undefined;
  const settingGoal: UserProfile = {
    ...profile,
    age,
    activityLevel,
    weightKg: currentKg,
    goalWeightKg,
    weeklyRateKg: goalPlan.effectiveRateKgPerWeek,
    program: {
      goal: goalPlan.fitnessGoal,
      currentPhase: profile.program?.currentPhase ?? "base",
    },
  };
  const targetInForce = learnedTarget ?? tdee.targetCalories;
  /* What the target loses where 1,200 kcal, and not the pace, decides it. An
     adapting target is held up against the burn it has learned. */
  const learnedBurn =
    learnedTarget !== undefined
      ? (profile.adaptiveCapState as CapState).maintenance
      : undefined;
  const floored =
    adaptiveStatus.kind === "manual"
      ? null
      : learnedBurn
        ? learnedPaceAtFloor(goalPlan, learnedBurn)
        : paceAtFloor(goalPlan, tdee);
  const leavesLittle =
    tdee.deficit < 0 && !planPending
      ? targetLeavesLittle(settingGoal, targetInForce, planned, logged)
      : null;
  const settingPace = cutRateKg(settingGoal);
  const { kept: keptPace } = useLowTargetKept(
    profile.uid,
    leavesLittle !== null && settingPace !== null
  );
  // "Keep this pace" on Food is the answer here too, for that pace and any
  // slower one. A target the person typed has no pace to have kept.
  const underRest =
    settingPace === null || (keptPace !== null && settingPace > keptPace)
      ? leavesLittle
      : null;
  const slower = underRest
    ? lowTargetOffer({
        profile: settingGoal,
        target: targetInForce,
        learned: learnedTarget !== undefined,
        planned,
        logged,
      })
    : null;
  /* "The 0 kg a week you picked" is nobody's choice of words for holding a
     weight. */
  const holdsWeight = (kgPerWeek: number) => Math.abs(kgPerWeek) < 0.005;
  const paceLabel = (kgPerWeek: number) =>
    `${formatSigned(rateUnit === "lb" ? kgToLb(kgPerWeek) : kgPerWeek, 2)} ${rateUnit}/wk`;
  const adjustGoalWeight = (direction: -1 | 1) => {
    // Edit in the displayed unit; keep the engine and persistence in kg.
    // Round the displayed pounds only, never the converted stored kilograms.
    const nextKg =
      weightUnit === "kg"
        ? Math.round((goalWeightKg + direction * 0.5) * 10) / 10
        : lbToKg(Number(formatWeightInUnit(goalWeightKg, "lbs")) + direction);
    setGoalWeightKg(Math.min(250, Math.max(30, nextKg)));
  };

  return (
    <AccordionSection
      inline={inline}
      icon={<Calculator className="size-5 text-primary" />}
      title="Nutrition"
      subtitle="Daily calories, goal and macros"
    >
      {/* This page keeps the layout it had before the redesign of December
          2026 (owner, 25 December 2026): the calculator, then one card with
          the goal weight and the sum it sets, 16px apart. */}
      <div className="space-y-4">
        {/* The TDEE sub-collapsible, on the primitive rather than a
            hand-rolled copy of it. The old markup reproduced
            `AccordionSection`'s non-inline branch class-for-class —
            same shell, same header row, same chevron pair, same body
            padding — in a file that already imports the primitive, so
            it looked identical and silently shipped none of the
            wiring: no `aria-expanded`, no `aria-controls`, no
            `role="region"` on the panel, and no haptic on toggle.

            Deliberately NOT `inline`: the collapse is correct here.
            `inline` exists for a nested Settings page whose own chrome
            already names the section — this is a sub-section INSIDE
            such a page, and folding a calculator away by default is
            the point. */}
        <AccordionSection
          icon={<Calculator className="size-5 text-primary" />}
          title="Daily burn calculator"
          subtitle={`${formatCalories(tdee.targetCalories)} ${CALORIE_UNIT}/day target`}
        >
          {/* An account with a year of birth has its age worked out from
            it (App1, Q57), so the age is shown here and changed in
            Profile: two places to set one fact would disagree (Q21). An
            account set up before the year was asked keeps this field. */}
          {profile.birthYear != null ? (
            <div>
              <p className="text-xs text-muted-foreground">Age</p>
              <p className="mt-1 text-sm font-mono tabular-nums text-foreground">
                {age}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                From your year of birth. Change it in Profile.
              </p>
            </div>
          ) : (
            <div>
              <label
                htmlFor="tdee-age"
                className="text-xs text-muted-foreground"
              >
                Age
              </label>
              {/* The field holds what is typed while it is being edited, so a
                cleared field stays empty instead of becoming a default the
                next digit is typed after. Only an age the profile keeps
                (bodyMetrics' AGE_YEARS, the server's range) reaches the
                calculation or the save; any other is put back on blur, with
                the allowed range said under the field. */}
              <input
                id="tdee-age"
                type="number"
                inputMode="numeric"
                min={AGE_YEARS.min}
                max={AGE_YEARS.max}
                aria-invalid={ageError ? true : undefined}
                aria-describedby={ageError ? "tdee-age-error" : undefined}
                value={ageDraft ?? String(age)}
                onChange={(e) => {
                  setAgeDraft(e.target.value);
                  setAgeError(null);
                  const years = parseAgeYears(e.target.value);
                  if (years !== null) setAge(years);
                }}
                onBlur={async () => {
                  const prev = profileAge(profile) ?? 25;
                  const years = parseAgeYears(ageDraft ?? String(age));
                  setAgeDraft(null);
                  if (years === null) {
                    setAge(prev);
                    setAgeError(
                      `Enter an age between ${AGE_YEARS.min} and ${AGE_YEARS.max}.`
                    );
                    return;
                  }
                  setAgeError(null);
                  if (years === prev) return;
                  const result = await updateProfile({ age: years });
                  if (!result.ok) setAge(prev);
                }}
                className="ds-input mt-1 text-sm font-mono tabular-nums"
              />
              {ageError && (
                <p
                  id="tdee-age-error"
                  role="alert"
                  className="text-xs text-destructive-strong mt-1"
                >
                  {ageError}
                </p>
              )}
            </div>
          )}

          <div>
            <span
              id="activity-level-label"
              className="text-sm text-muted-foreground"
            >
              Activity level
            </span>
            {/* Whose level it is (G1): the plan's own training, or the
                person's pick, which a change of plan leaves alone. */}
            {levelLine && (
              <p className="text-xs text-muted-foreground text-pretty">
                {levelLine}
              </p>
            )}
            <div
              role="radiogroup"
              aria-labelledby="activity-level-label"
              className="mt-1 space-y-2"
            >
              {(
                Object.entries(ACTIVITY_LABELS) as [ActivityLevel, string][]
              ).map(([key, label], index, levels) => {
                const selectedIndex = levels.findIndex(
                  ([level]) => level === activityLevel
                );
                const tabbable = selectedIndex >= 0 ? selectedIndex : 0;
                const move = (next: number) => {
                  const option = levels[next];
                  if (!option) return;
                  activityRefs.current[next]?.focus();
                  if (option[0] !== activityLevel)
                    void saveLevel(option[0], "chosen");
                };
                const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
                  const last = levels.length - 1;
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
                  move(next);
                };
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={activityLevel === key}
                    tabIndex={index === tabbable ? 0 : -1}
                    key={key}
                    ref={(el) => {
                      activityRefs.current[index] = el;
                    }}
                    onClick={() => void saveLevel(key, "chosen")}
                    onKeyDown={onKeyDown}
                    className={cn(
                      "w-full min-h-11 text-left px-3 py-2.5 rounded-lg text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                      activityLevel === key
                        ? "bg-primary/10 text-foreground font-medium"
                        : "bg-muted/40 dark:bg-muted chip-edge text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {planLevel && !followsPlan && (
              <Button
                variant="secondary"
                fullWidth
                className="mt-2"
                onClick={() => void saveLevel(planLevel, "plan")}
              >
                Use my plan’s level
              </Button>
            )}
          </div>

          {/* TDEE Results */}
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-muted/40 dark:bg-muted rounded-lg p-3 text-center chip-edge">
              <p className="text-lg font-bold text-foreground font-figure tabular-nums">
                {formatCalories(tdee.bmr)}
              </p>
              <p className="text-xs text-muted-foreground">
                Resting burn (BMR)
              </p>
            </div>
            <div className="bg-muted/40 dark:bg-muted rounded-lg p-3 text-center chip-edge">
              <p className="text-lg font-bold text-foreground font-figure tabular-nums">
                {formatCalories(tdee.tdee)}
              </p>
              <p className="text-xs text-muted-foreground">Daily burn (TDEE)</p>
            </div>
          </div>
        </AccordionSection>

        {/* Goal weight — owns the nutrition direction (target vs current → phase) */}
        <div className="bg-card rounded-2xl p-4 space-y-3 surface-flat">
          {/* The words may use the card's own padding, so at larger text the
              line stays one. */}
          <div className="-mr-2 flex items-center gap-3">
            <Target className="size-5 text-primary" />
            <div>
              <p className="text-sm font-medium text-foreground">Goal weight</p>
              <p className="text-xs text-muted-foreground">
                Sets your calorie target. Now{" "}
                {weightUnit === "st" ? (
                  <span className="font-mono tabular-nums">
                    {formatBodyWeight(currentKg, "st")}
                  </span>
                ) : (
                  <>
                    <span className="font-mono tabular-nums">
                      {formatWeightInUnit(currentKg, weightUnit)}
                    </span>{" "}
                    {rateUnit}
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Target weight stepper: 0.5 kg or 1 lb per tap. */}
          <div className="flex items-center justify-between rounded-xl bg-muted/12 dark:bg-muted/30 p-2">
            <IconButton
              variant="ghost"
              aria-label="Lower goal weight"
              icon={<Minus className="size-4" />}
              onClick={() => {
                haptic("light");
                adjustGoalWeight(-1);
              }}
              className="rounded-lg border border-border/50 bg-card chip-edge dark:border-transparent"
            />
            <div className="text-center">
              <p className="text-2xl font-figure tabular-nums font-bold text-foreground">
                {weightUnit === "st"
                  ? formatBodyWeight(goalWeightKg, "st")
                  : formatWeightInUnit(goalWeightKg, weightUnit)}
              </p>
              <p className="text-xs text-muted-foreground">
                {weightUnit === "st" ? "target" : `${rateUnit} target`}
              </p>
            </div>
            <IconButton
              variant="ghost"
              aria-label="Raise goal weight"
              icon={<Plus className="size-4" />}
              onClick={() => {
                haptic("light");
                adjustGoalWeight(1);
              }}
              className="rounded-lg border border-border/50 bg-card chip-edge dark:border-transparent"
            />
          </div>

          {/* Weekly pace — only meaningful when not maintaining */}
          {goalPlan.direction !== "maintain" && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Weekly pace ({goalPlan.direction === "lose" ? "loss" : "gain"})
              </p>
              <SegmentedControl
                ariaLabel="Weekly pace"
                layout="fill-wrap"
                value={weeklyRateKg}
                onChange={(value) => {
                  setWeeklyRateKg(value);
                }}
                options={[
                  { value: 0.25, label: "Relaxed" },
                  { value: 0.5, label: "Steady" },
                  { value: 0.75, label: "Fast" },
                ].map((r) => ({
                  value: r.value,
                  label: (
                    <span className="flex flex-col items-center leading-tight">
                      <span>{r.label}</span>{" "}
                      {/* The rate takes the option's own colour, so it is
                        white on the selected fill; its size and weight
                        make it the second line. */}
                      <span className="text-caption font-normal font-mono tabular-nums mt-0.5">
                        {weeklyPaceText(r.value, rateUnit)}
                      </span>
                    </span>
                  ),
                }))}
              />
            </div>
          )}

          {/* Derived: direction → phase + the daily offset it produces */}
          {/* The figure goes under the phase, at the right, when the two no
            longer fit on one line (double text on a 320px phone). */}
          <div className="rounded-xl bg-muted/12 dark:bg-muted/30 p-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <span className="text-xs text-muted-foreground">
              {goalPlan.direction === "lose"
                ? "To lose weight"
                : goalPlan.direction === "gain"
                  ? "To gain weight"
                  : "To hold your weight"}
            </span>
            {profile.customCalorieTarget ? (
              <span className="ml-auto text-xs text-muted-foreground">
                Paused by manual target
              </span>
            ) : (
              <span className="ml-auto text-xs font-mono tabular-nums font-medium text-foreground">
                {withSign(tdee.deficit, formatCalories(Math.abs(tdee.deficit)))}{" "}
                {CALORIE_UNIT}/day
              </span>
            )}
          </div>

          {floored !== null && (
            <p className="text-xs text-muted-foreground text-pretty">
              <InlineNumerals>
                {flooredPaceLine(floored, weightUnit)}
              </InlineNumerals>
            </p>
          )}

          {goalPlan.deficitBlockedByBmi && <DeficitBmiNotice />}

          {/* Calorie calculation chain. */}
          <div
            id="calorie-targets"
            className="@container rounded-xl bg-muted/20 dark:bg-muted/50 px-[12px] py-3 space-y-2"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted-foreground">
                <span>Base daily burn</span>
                <span className="ml-auto whitespace-nowrap font-mono tabular-nums">
                  {formatCalories(tdee.tdee)} {CALORIE_UNIT}
                </span>
              </div>
              {tdee.deficit !== 0 && (
                <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted-foreground">
                  <span>
                    {/* A manual override REPLACES the plan's offset. Naming
                      the gap after the goal ("Recomp offset −2400 cal")
                      described a plan choice the user never made. */}
                    {profile.customCalorieTarget
                      ? "Manual target"
                      : `${
                          goalPlan.fitnessGoal === "lean bulk"
                            ? "Lean bulk"
                            : goalPlan.fitnessGoal === "cut"
                              ? "Cut"
                              : "Recomp"
                        } offset`}
                  </span>
                  <span className="ml-auto whitespace-nowrap font-mono tabular-nums">
                    {withSign(
                      tdee.deficit,
                      formatCalories(Math.abs(tdee.deficit))
                    )}{" "}
                    {CALORIE_UNIT}
                  </span>
                </div>
              )}
              <div className="border-t border-border/50 pt-1 flex flex-wrap items-center justify-between gap-x-2">
                <span className="text-xs font-medium text-foreground">
                  Daily target
                </span>
                <m.span
                  key={tdee.targetCalories}
                  initial={
                    prefersReducedMotion ? false : { opacity: 0.5, scale: 0.95 }
                  }
                  animate={{ opacity: 1, scale: 1 }}
                  transition={
                    prefersReducedMotion ? { duration: 0 } : SPRING_SNAP
                  }
                  className="ml-auto whitespace-nowrap text-sm font-bold font-mono tabular-nums text-foreground"
                >
                  {formatCalories(tdee.targetCalories)} {CALORIE_UNIT}
                </m.span>
              </div>
              {/* D6 — is this target engine-adapted, manual, or formula? So the
                user can tell what's learning vs what they own. */}
              <p className="text-micro text-muted-foreground leading-snug pt-1">
                {adaptiveCalorieStatusLabel(
                  adaptiveStatus,
                  // The learned value, so the line can't claim the formula
                  // figure above it is the adapted one.
                  learnedTarget,
                  isPro
                )}
                {storedInUse !== null && (
                  <>
                    {" In use now: "}
                    <span className="whitespace-nowrap font-mono tabular-nums">
                      {formatCalories(storedInUse)} {CALORIE_UNIT}
                    </span>
                    .
                  </>
                )}
              </p>
              {/* A target that leaves less than resting burn, said as a fact
                with the slower pace one tap away (`lowTarget.ts`), until
                "Keep this pace" on Food has answered it. A typed one under the
                1,200 floor has its own words under the field below. */}
              {underRest &&
                !(
                  adaptiveStatus.kind === "manual" &&
                  targetInForce < MIN_TARGET_CALORIES
                ) && (
                  <div className="pt-1 space-y-2">
                    <p className="text-micro text-muted-foreground leading-snug text-pretty">
                      {slower
                        ? lowTargetWords(slower, weightUnit).line
                        : LOW_TARGET_FACTS[underRest]}
                    </p>
                    {slower && (
                      <Button
                        variant="secondary"
                        fullWidth
                        onClick={() => {
                          haptic("medium");
                          setWeeklyRateKg(slower.to);
                        }}
                      >
                        {lowTargetWords(slower, weightUnit).accept}
                      </Button>
                    )}
                  </div>
                )}
              {reached && (
                <div className="pt-2 space-y-2">
                  <p className="text-micro leading-snug text-muted-foreground text-pretty">
                    Your last weigh-in is{" "}
                    {directionForTarget(
                      profile.weightKg ?? 0,
                      profile.goalWeightKg ?? 0
                    ) === "maintain"
                      ? `within ${withinGoal} of`
                      : "past"}{" "}
                    your goal, so this works out at maintenance.
                  </p>
                  <Button
                    variant="secondary"
                    fullWidth
                    className="py-2"
                    onClick={() => {
                      haptic("medium");
                      onRecalculate?.();
                    }}
                  >
                    Switch to maintenance
                  </Button>
                </div>
              )}
              {showDrift && drift && (
                <div className="pt-2 space-y-2">
                  <p className="text-micro leading-snug text-warning-strong">
                    Your body has changed since this target was set, so it now
                    works out at{" "}
                    <span className="whitespace-nowrap font-mono tabular-nums">
                      {paceLabel(drift.effectiveRateKgPerWeek)}
                    </span>
                    , not the{" "}
                    {holdsWeight(drift.intendedRateKgPerWeek) ? (
                      "steady weight"
                    ) : (
                      <span className="whitespace-nowrap font-mono tabular-nums">
                        {weeklyPaceText(
                          Math.abs(drift.intendedRateKgPerWeek),
                          rateUnit
                        )}{" "}
                        a week
                      </span>
                    )}{" "}
                    you picked.
                  </p>
                  <Button
                    variant="secondary"
                    fullWidth
                    className="py-2"
                    onClick={() => {
                      haptic("medium");
                      onRecalculate?.();
                    }}
                  >
                    {/* Its own box, so at double text on a 320px phone
                      "Recalculate" hyphenates (or breaks) inside the
                      button rather than running past its edge. */}
                    <span className="min-w-0 break-words hyphens-auto text-center">
                      Recalculate for{" "}
                      <span className="whitespace-nowrap">
                        {formatBodyWeight(currentKg, weightUnit)}
                      </span>
                    </span>
                  </Button>
                </div>
              )}
            </div>

            {/* Under 10em (double text on the phone) the three stand in a
                column: side by side, fat ran past the card's edge. */}
            <div className="flex items-center justify-between pt-1 @max-[10em]:flex-col @max-[10em]:gap-3">
              <m.div
                key={`protein-${split.protein}`}
                initial={prefersReducedMotion ? false : { opacity: 0.5 }}
                animate={{ opacity: 1 }}
                transition={{
                  duration: prefersReducedMotion ? 0 : DURATION_FAST,
                  ease: EASE_OUT,
                }}
                className="text-center flex-1"
              >
                <p
                  className="text-sm font-bold font-mono tabular-nums"
                  style={{ color: macroText.protein }}
                >
                  {split.protein} g
                </p>
                <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <MacroDot color={macroAccent.protein} />
                  protein
                </p>
              </m.div>
              <div className="w-px h-6 bg-border/50 @max-[10em]:hidden" />
              <m.div
                key={`carbs-${split.carbs}`}
                initial={prefersReducedMotion ? false : { opacity: 0.5 }}
                animate={{ opacity: 1 }}
                transition={{
                  duration: prefersReducedMotion ? 0 : DURATION_FAST,
                  ease: EASE_OUT,
                }}
                className="text-center flex-1"
              >
                <p
                  className="text-sm font-bold font-mono tabular-nums"
                  style={{ color: macroText.carbs }}
                >
                  {split.carbs} g
                </p>
                <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <MacroDot color={macroAccent.carbs} />
                  carbs
                </p>
              </m.div>
              <div className="w-px h-6 bg-border/50 @max-[10em]:hidden" />
              <m.div
                key={`fat-${split.fat}`}
                initial={prefersReducedMotion ? false : { opacity: 0.5 }}
                animate={{ opacity: 1 }}
                transition={{
                  duration: prefersReducedMotion ? 0 : DURATION_FAST,
                  ease: EASE_OUT,
                }}
                className="text-center flex-1"
              >
                <p
                  className="text-sm font-bold font-mono tabular-nums"
                  style={{ color: macroText.fat }}
                >
                  {split.fat} g
                </p>
                <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <MacroDot color={macroAccent.fat} />
                  fat
                </p>
              </m.div>
            </div>

            {/* The pace picker can produce a target too small to hold bodyweight
              protein alongside the essential fat floor, in which case protein
              is set to what fits. That happens silently on heavy bodies at the
              "Fast" pace, and the grams above are the only place it shows —
              a 168 g figure where the plan intends 242 g reads as a plan
              choice rather than a shortfall. Say it, at the point the pace is
              chosen. */}
            <p className="text-micro text-muted-foreground leading-snug pt-2">
              Protein follows your training block.
            </p>

            {split.aggressive && !split.infeasible && (
              <p
                className="text-micro leading-snug pt-2"
                style={{ color: "hsl(var(--warning-strong))" }}
              >
                This pace leaves room for{" "}
                <span className="font-mono tabular-nums">
                  {split.protein} g
                </span>{" "}
                protein, not the{" "}
                <span className="font-mono tabular-nums">
                  {split.proteinUncapped} g
                </span>{" "}
                your plan aims for. A slower pace holds protein.
              </p>
            )}

            {/* Below the essential-fat floor's own cost nothing reconciles —
              the grams above show 0 g protein and carbs. Same sentence Home
              and Food render (macroInfeasibility.ts). */}
            {split.infeasible && (
              <p
                role="status"
                className="text-micro leading-snug pt-2"
                style={{ color: "hsl(var(--warning-strong))" }}
              >
                {macroInfeasibilityMessage(split.minFeasibleKcal)}
              </p>
            )}

            {/* Carbs balance the split, so a heavy body on a cut pace can be
              left almost none. Said, not changed (Nutr5): the pace and the
              number stay the person's, as for a target under 1,200. */}
            {lowCarb && (
              <p
                className="text-micro leading-snug pt-2"
                style={{ color: "hsl(var(--warning-strong))" }}
              >
                {adaptiveStatus.kind === "manual" ? "Your target" : "This pace"}{" "}
                leaves{" "}
                <span className="font-mono tabular-nums">{split.carbs} g</span>{" "}
                of carbs a day, which is little to train on.{" "}
                {adaptiveStatus.kind === "manual"
                  ? "A higher target leaves more."
                  : "A gentler pace leaves more."}
              </p>
            )}

            <CalorieTargetOverride
              key={profile.uid}
              value={profile.customCalorieTarget || undefined}
              calculatedTarget={overrideRecipe().formulaTdee.targetCalories}
              learnedTarget={learnedWithoutOverride}
              onSave={(customCalorieTarget) => {
                const { payload } = overrideRecipe(customCalorieTarget);
                // Undefined is stripped by the guarded merge and cannot clear
                // a stored override. Zero is the existing no-override value
                // understood by both the client and server target resolvers.
                // Persist the stored targets together, including on reset.
                // Back on a calculated target with the goal reached, that is
                // maintenance, so the plan it belongs to is saved with it.
                const plan =
                  !customCalorieTarget &&
                  payload.program.goal !== getNutritionPhase(profile)
                    ? payload
                    : null;
                return updateProfile({
                  customCalorieTarget: customCalorieTarget ?? 0,
                  targetCalories: payload.targetCalories,
                  targetProtein: payload.targetProtein,
                  ...plan,
                });
              }}
            />
          </div>
        </div>
      </div>
    </AccordionSection>
  );
}

/** A macro's colour beside its name. */
function MacroDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-2 shrink-0 rounded-full"
      style={{ background: color }}
    />
  );
}
