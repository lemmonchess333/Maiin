import { DURATION_FAST, EASE_OUT, SPRING_SNAP } from "@/lib/motion";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { formatCalories, CALORIE_UNIT } from "@/utils/formatNutrition";
import { formatSigned, withSign } from "@/utils/formatters";
import { m } from "framer-motion";
import {
  bodyWeightRateUnit,
  formatBodyWeight,
  formatWeightInUnit,
  kgToLb,
  lbToKg,
  resolveBodyWeightUnit,
} from "@/lib/weightUnits";
import { AGE_YEARS, parseAgeYears } from "@/lib/bodyMetrics";
import { profileAge } from "@/lib/age";
import { haptic } from "@/lib/haptic";
import { Calculator, Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { ACTIVITY_LABELS } from "@/lib/tdee";
import type { ActivityLevel, TDEEResult } from "@/lib/tdee";
import {
  buildGoalWeightPersistPayload,
  type GoalWeightPlan,
} from "@/lib/goalWeightPlan";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import OptionMark from "@/components/ui/OptionMark";
import { optionTile } from "@/components/ui/buttonClasses";
import { SettingsGroup, SettingsItem, SettingsRow } from "./SettingsList";
import { resolveTargetDrift, shouldShowTargetDrift } from "@/lib/targetDrift";
import AccordionSection from "@/components/AccordionSection";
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
import MacroSwatch from "@/components/food/MacroSwatch";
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
  goalPlan,
  tdee,
  updateProfile,
  onRecalculate,
  program,
  isPro = true,
  inline = false,
}: NutritionSectionProps) {
  /** The age as typed, while the field is being edited. */
  const [ageDraft, setAgeDraft] = useState<string | null>(null);
  const [workingOpen, setWorkingOpen] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const latestActivityRef = useRef(0);

  const overrideRecipe = (customCalorieTarget?: number) =>
    buildGoalWeightPersistPayload({
      profile: { ...profile, age, activityLevel, customCalorieTarget },
      currentKg,
      targetKg: goalWeightKg,
      rateKgPerWeek: weeklyRateKg,
    });

  /* The stored target was set from the body the user had at the time;
     `tdee.tdee` is maintenance for the body they have now. A cut therefore
     decays into a slower cut while the plan keeps naming the original pace —
     measured at a third slower after 12 kg. Adaptive TDEE answers this, but
     it is Pro-gated, so for a free user nothing closes the gap and nothing
     mentions it. Surfaced, never silently applied: the recalculation is the
     user's tap. */
  const adaptiveStatus = adaptiveCalorieStatus(profile, isPro);

  /* What Food and Home count down from: the person's own number, else the
     one Pro adapted, else the one stored when the goal was last set. The
     Settings row reads the same three in the same order. */
  const targetInUse =
    profile.customCalorieTarget ||
    (adaptiveStatus.kind === "adapting"
      ? profile.adaptiveCapState?.lastApplied
      : undefined) ||
    profile.targetCalories ||
    tdee.targetCalories;

  /* The grams shown are the ones Home shows (Nutr5): the display split at
     the target in use, on a rest day. The stored baseline
     (`profile.targetProtein`) is the goal's alone, and Settings showing it
     put two protein figures in front of the same person. */
  const split = useMemo(
    () =>
      restDaySplit(
        profile,
        {
          targetCalories: targetInUse,
          weightKg: currentKg,
          goal: goalPlan.fitnessGoal,
        },
        program
      ),
    [profile, targetInUse, currentKg, goalPlan.fitnessGoal, program]
  );
  const lowCarb =
    !split.aggressive && !split.infeasible && split.carbs < LOW_CARB_G;
  const drift = resolveTargetDrift(
    profile?.targetCalories,
    tdee.tdee,
    profile?.weeklyRateKg
  );
  const showDrift =
    !!onRecalculate &&
    shouldShowTargetDrift({
      drift,
      isManualOverride: adaptiveStatus.kind === "manual",
      isAdaptiveEngaged: adaptiveStatus.kind === "adapting",
    });
  /* The plan worked out afresh for today's body, when it is not the target
     in use. Offered, never applied: a manual target is the person's own, and
     an adapting one has its own source. */
  const offersRecalculation =
    showDrift ||
    (!!onRecalculate &&
      adaptiveStatus.kind === "formula" &&
      Math.abs(tdee.targetCalories - targetInUse) >= 10);
  const phaseName =
    goalPlan.fitnessGoal === "lean bulk"
      ? "Lean bulk"
      : goalPlan.fitnessGoal === "cut"
        ? "Cut"
        : "Recomp";
  const weightUnit = resolveBodyWeightUnit(profile.preferredWeightUnit);
  const rateUnit = bodyWeightRateUnit(weightUnit);
  const displayRate = (kgPerWeek: number) =>
    (rateUnit === "lb" ? kgToLb(kgPerWeek) : kgPerWeek).toFixed(2);
  /* Under 0.005 the pace prints as 0.00: "the 0.00 kg a week you picked" is
     nobody's choice of words for holding a weight. */
  const holdsWeight = (kgPerWeek: number) => Math.abs(kgPerWeek) < 0.005;
  const paceLabel = (kgPerWeek: number) =>
    `${formatSigned(rateUnit === "lb" ? kgToLb(kgPerWeek) : kgPerWeek, 2)} ${rateUnit} a week`;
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
      <SettingsGroup title="Daily target" className="scroll-mt-20">
        <SettingsItem className="space-y-3">
          {/* The target the rest of the app is using, first and largest.
              The page used to lead with what the plan works out at today,
              so Settings said 2,500 while Food counted down from 2,200. */}
          <div id="calorie-targets">
            <m.p
              key={targetInUse}
              initial={
                prefersReducedMotion ? false : { opacity: 0.5, scale: 0.95 }
              }
              animate={{ opacity: 1, scale: 1 }}
              transition={prefersReducedMotion ? { duration: 0 } : SPRING_SNAP}
              className="origin-left"
            >
              <span className="text-display font-figure font-extrabold text-foreground">
                {formatCalories(targetInUse)}
              </span>{" "}
              <span className="text-base text-muted-foreground">
                {CALORIE_UNIT} a day
              </span>
            </m.p>
            {/* D6 — is this target engine-adapted, manual, or formula? So the
                user can tell what's learning vs what they own. */}
            <p className="mt-1 text-xs text-muted-foreground">
              {adaptiveCalorieStatusLabel(
                adaptiveStatus,
                // The figure above is the adapted one, so it is not said twice.
                null,
                isPro
              )}
            </p>
          </div>
          {offersRecalculation && (
            <div className="space-y-2">
              {showDrift && drift && (
                <p className="text-xs text-warning-strong">
                  Your body has changed since this target was set, so it now
                  works out at {paceLabel(drift.effectiveRateKgPerWeek)}, not
                  the{" "}
                  {holdsWeight(drift.intendedRateKgPerWeek)
                    ? "steady weight"
                    : paceLabel(drift.intendedRateKgPerWeek)}{" "}
                  you picked.
                </p>
              )}
              <p className="text-sm text-foreground">
                For {formatBodyWeight(currentKg, weightUnit)} today it works out
                at {formatCalories(tdee.targetCalories)} {CALORIE_UNIT}.
              </p>
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  haptic("medium");
                  onRecalculate?.();
                }}
              >
                Use {formatCalories(tdee.targetCalories)} {CALORIE_UNIT}
              </Button>
            </div>
          )}
        </SettingsItem>
        <SettingsItem className="space-y-3">
          <div className="grid grid-cols-3 @max-[14em]:grid-cols-1 gap-3">
            <MacroGrams
              swatch={<MacroSwatch macro="protein" />}
              name="protein"
              grams={split.protein}
              still={prefersReducedMotion}
            />
            <MacroGrams
              swatch={<MacroSwatch macro="carbs" />}
              name="carbs"
              grams={split.carbs}
              still={prefersReducedMotion}
            />
            <MacroGrams
              swatch={<MacroSwatch macro="fat" />}
              name="fat"
              grams={split.fat}
              still={prefersReducedMotion}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Protein follows your training block.
          </p>
          {/* The pace picker can produce a target too small to hold bodyweight
              protein alongside the essential fat floor, in which case protein
              is set to what fits. That happens silently on heavy bodies at the
              "Fast" pace, and the grams above are the only place it shows, so
              a 168 g figure where the plan intends 242 g read as a plan
              choice rather than a shortfall. */}
          {split.aggressive && !split.infeasible && (
            <p className="text-xs text-warning-strong">
              This pace leaves room for <span>{split.protein} g</span> protein,
              not the <span>{split.proteinUncapped} g</span> your plan aims for.
              A slower pace holds protein.
            </p>
          )}

          {/* Below the essential-fat floor's own cost nothing reconciles —
              the grams above show 0 g protein and carbs. Same sentence Home
              and Food render (macroInfeasibility.ts). */}
          {split.infeasible && (
            <p role="status" className="text-xs text-warning-strong">
              {macroInfeasibilityMessage(split.minFeasibleKcal)}
            </p>
          )}

          {/* Carbs balance the split, so a heavy body on a cut pace can be
              left almost none. Said, not changed (Nutr5): the pace and the
              number stay the person's, as for a target under 1,200. */}
          {lowCarb && (
            <p className="text-xs text-warning-strong">
              {adaptiveStatus.kind === "manual" ? "Your target" : "This pace"}{" "}
              leaves <span>{split.carbs} g</span> of carbs a day, which is
              little to train on.{" "}
              {adaptiveStatus.kind === "manual"
                ? "A higher target leaves more."
                : "A gentler pace leaves more."}
            </p>
          )}
        </SettingsItem>
        <SettingsItem>
          <CalorieTargetOverride
            key={profile.uid}
            value={profile.customCalorieTarget || undefined}
            calculatedTarget={overrideRecipe().formulaTdee.targetCalories}
            onSave={(customCalorieTarget) => {
              const { payload } = overrideRecipe(customCalorieTarget);
              // Undefined is stripped by the guarded merge and cannot clear
              // a stored override. Zero is the existing no-override value
              // understood by both the client and server target resolvers.
              // Persist the stored targets together, including on reset.
              return updateProfile({
                customCalorieTarget: customCalorieTarget ?? 0,
                targetCalories: payload.targetCalories,
                targetProtein: payload.targetProtein,
              });
            }}
          />
        </SettingsItem>
      </SettingsGroup>

      {/* Goal weight owns the nutrition direction: target against current. */}
      <SettingsGroup title="Goal weight">
        <SettingsItem className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Now{" "}
            {weightUnit === "st" ? (
              <span>{formatBodyWeight(currentKg, "st")}</span>
            ) : (
              <>
                <span>{formatWeightInUnit(currentKg, weightUnit)}</span>{" "}
                {rateUnit}
              </>
            )}
          </p>
          {/* Target weight stepper: 0.5 kg or 1 lb per tap. */}
          <div className="flex items-center justify-between">
            <IconButton
              variant="secondary"
              aria-label="Lower goal weight"
              icon={<Minus className="size-4" />}
              onClick={() => {
                haptic("light");
                adjustGoalWeight(-1);
              }}
            />
            <div className="text-center">
              <p className="text-hero font-figure tabular-nums font-bold text-foreground">
                {weightUnit === "st"
                  ? formatBodyWeight(goalWeightKg, "st")
                  : formatWeightInUnit(goalWeightKg, weightUnit)}
              </p>
              <p className="text-xs text-muted-foreground">
                {weightUnit === "st" ? "target" : `${rateUnit} target`}
              </p>
            </div>
            <IconButton
              variant="secondary"
              aria-label="Raise goal weight"
              icon={<Plus className="size-4" />}
              onClick={() => {
                haptic("light");
                adjustGoalWeight(1);
              }}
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
                    <span className="flex flex-col items-center ">
                      <span>{r.label}</span>{" "}
                      {/* The rate takes the option's own colour, so it is
                        white on the selected fill; its size and weight
                        make it the second line. */}
                      <span className="text-xs font-normal mt-0.5">
                        {rateUnit === "lb" ? displayRate(r.value) : r.value}{" "}
                        {rateUnit} a week
                      </span>
                    </span>
                  ),
                }))}
              />
            </div>
          )}
        </SettingsItem>
        {/* Derived: the phase, and the daily offset it produces. */}
        <SettingsRow
          label={phaseName}
          description={
            goalPlan.direction === "lose"
              ? "Losing weight"
              : goalPlan.direction === "gain"
                ? "Gaining weight"
                : "Holding your weight"
          }
          value={
            profile.customCalorieTarget
              ? "Paused by manual target"
              : goalPlan.dailyOffset === 0
                ? undefined
                : `${withSign(
                    goalPlan.dailyOffset,
                    formatCalories(Math.abs(goalPlan.dailyOffset))
                  )} ${CALORIE_UNIT} a day`
          }
        />
        {goalPlan.deficitBlockedByBmi && (
          <SettingsItem>
            <DeficitBmiNotice />
          </SettingsItem>
        )}
      </SettingsGroup>

      <SettingsGroup title="How it’s worked out">
        <SettingsRow
          label="Daily burn calculator"
          description="Your age, activity level and daily burn"
          expanded={workingOpen}
          onClick={() => setWorkingOpen((open) => !open)}
        />
        {workingOpen && (
          <>
            <SettingsItem>
              {/* An account with a year of birth has its age worked out from
            it (App1, Q57), so the age is shown here and changed in
            Profile: two places to set one fact would disagree (Q21). An
            account set up before the year was asked keeps this field. */}
              {profile.birthYear != null ? (
                <div>
                  <p className="text-xs text-muted-foreground">Age</p>
                  <p className="mt-1 text-base text-foreground">{age}</p>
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
                calculation or the save; any other is put back on blur. */}
                  <input
                    id="tdee-age"
                    type="number"
                    inputMode="numeric"
                    min={AGE_YEARS.min}
                    max={AGE_YEARS.max}
                    value={ageDraft ?? String(age)}
                    onChange={(e) => {
                      setAgeDraft(e.target.value);
                      const years = parseAgeYears(e.target.value);
                      if (years !== null) setAge(years);
                    }}
                    onBlur={async () => {
                      const prev = profileAge(profile) ?? 25;
                      const years = parseAgeYears(ageDraft ?? String(age));
                      setAgeDraft(null);
                      if (years === null) {
                        setAge(prev);
                        return;
                      }
                      if (years === prev) return;
                      const result = await updateProfile({ age: years });
                      if (!result.ok) setAge(prev);
                    }}
                    className="ds-input mt-1"
                  />
                </div>
              )}
            </SettingsItem>
            <SettingsItem>
              <p
                id="activity-level-label"
                className="text-sm text-muted-foreground"
              >
                Activity level
              </p>
              <div
                role="radiogroup"
                aria-labelledby="activity-level-label"
                className="mt-2 space-y-2"
              >
                {(
                  Object.entries(ACTIVITY_LABELS) as [ActivityLevel, string][]
                ).map(([key, label]) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={activityLevel === key}
                    key={key}
                    onClick={async () => {
                      haptic("light");
                      const mine = ++latestActivityRef.current;
                      const prev = activityLevel;
                      setActivityLevel(key);
                      const result = await updateProfile({
                        activityLevel: key,
                      });
                      if (!result.ok && latestActivityRef.current === mine) {
                        setActivityLevel(prev);
                      }
                    }}
                    className={cn(
                      "flex w-full min-h-11 items-center gap-3 rounded-xl px-[12px] py-2.5 text-left text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                      optionTile(activityLevel === key, "card")
                    )}
                  >
                    <span className="min-w-0 flex-1">{label}</span>
                    <OptionMark picked={activityLevel === key} />
                  </button>
                ))}
              </div>
            </SettingsItem>
            <SettingsItem>
              <dl className="space-y-2 text-sm">
                <Working
                  name="Resting burn (BMR)"
                  amount={formatCalories(tdee.bmr)}
                />
                <Working
                  name="Daily burn (TDEE)"
                  amount={formatCalories(tdee.tdee)}
                />
                {tdee.deficit !== 0 && (
                  <Working
                    /* A manual override REPLACES the plan's offset. Naming the
                     gap after the goal ("Recomp offset −2400 cal") described
                     a plan choice the user never made. */
                    name={
                      profile.customCalorieTarget
                        ? "Manual target"
                        : `${phaseName} offset`
                    }
                    amount={withSign(
                      tdee.deficit,
                      formatCalories(Math.abs(tdee.deficit))
                    )}
                  />
                )}
                <Working
                  name="Works out at"
                  amount={formatCalories(tdee.targetCalories)}
                  strong
                />
              </dl>
            </SettingsItem>
          </>
        )}
      </SettingsGroup>
    </AccordionSection>
  );
}

/** One macro's daily grams, its swatch beside its name. */
function MacroGrams({
  swatch,
  name,
  grams,
  still,
}: {
  swatch: ReactNode;
  name: string;
  grams: number;
  /** Reduce Motion: the figure changes without a fade. */
  still: boolean;
}) {
  return (
    <m.div
      key={grams}
      initial={still ? false : { opacity: 0.5 }}
      animate={{ opacity: 1 }}
      transition={{ duration: still ? 0 : DURATION_FAST, ease: EASE_OUT }}
    >
      <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        {swatch}
        {name}
      </p>
      <p className="text-base font-semibold text-foreground">{grams} g</p>
    </m.div>
  );
}

/** One step of the sum, its figure in the column at the right. */
function Working({
  name,
  amount,
  strong = false,
}: {
  name: string;
  amount: string;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-baseline justify-between gap-x-3",
        strong ? "font-semibold text-foreground" : "text-muted-foreground"
      )}
    >
      <dt>{name}</dt>
      <dd className="ml-auto font-figure tabular-nums">
        {amount} {CALORIE_UNIT}
      </dd>
    </div>
  );
}
