import { Suspense, useMemo, useState, type ReactNode } from "react";
import type { CalorieRingMode } from "./CalorieRing";
import { ringFill } from "@/lib/calorieRingFill";
import { calorieMoveWords } from "@/lib/calorieMoveWords";
import { useCalorieRingMode } from "@/hooks/useCalorieRingMode";
import { lazyRetry } from "@/lib/lazyRetry";
import { CalendarDays, Check, ChevronDown, Lock } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import SectionHeading from "@/components/ui/SectionHeading";
import { Button } from "@/components/ui/Button";
import { SettingsRow } from "@/components/settings/SettingsList";
import { useSubscription } from "@/lib/subscription";
import { useAuth } from "@/lib/auth";
import { profileAge } from "@/lib/age";
import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { SHEET_TILE } from "@/components/ui/buttonClasses";
import {
  formatCalories,
  formatMacro,
  formatNutrientAmount,
  CALORIE_UNIT,
  type NutrientUnit,
} from "@/utils/formatNutrition";
import { clampPct } from "@/lib/percentageHelpers";
import {
  resolveAthleteMicroTargets,
  resolveMicroTargets,
  type AthleteMicroTarget,
  type MicroKind,
} from "@/lib/microTargets";
import {
  summarizeDayAthleteMicros,
  type MicroMealLike,
} from "@/lib/foodMicros";
import { formatWeekdayDayMonth, withSign } from "@/utils/formatters";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import { useMacroPalette } from "@/hooks/useMacroPalette";
import type { FoodWeekDay } from "@/lib/foodWeek";
import { computeWeeklyCalorieBank } from "@/lib/weeklyCalorieBank";
import { haptic } from "@/lib/haptic";

const ProModal = lazyRetry(() => import("@/components/ProModal"));
/** Reads the plan, and is drawn only on a day with something burned. */
const TrainingInTargetLine = lazyRetry(() => import("./TrainingInTargetLine"));

interface DailyTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  sodium: number;
}

/** Food's orange, and water's blue for the electrolytes. */
const NUTRITION = "hsl(var(--nutrition))";
const HYDRATION = "hsl(var(--teal))";

// Fibre and sodium both come from the food, so both take its orange: sodium
// in water's blue read as part of the water. Over a limit, MicroRow turns to
// the warning colour.
const MICRO_COLORS: Record<"fiber" | "sodium", string> = {
  fiber: NUTRITION,
  sodium: NUTRITION,
};

interface HeroDrillDownSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedDate: string;
  isToday: boolean;
  dailyTotals: DailyTotals;
  dailyTargets: EffectiveTargets;
  /** Visible meals for the selected day — powers the expandable athlete
   *  vitamins & electrolytes breakdown (label data + USDA common-food
   *  estimates). Optional so callers without meal docs stay untouched. */
  meals?: readonly MicroMealLike[];
  /** Calendar week holding the selected day (FoodWeekStrip's data), used to
   *  surface a calm 7-day calorie bank across logged days. */
  weekDays?: readonly FoodWeekDay[];
  /** Dates marked as partial logs (excluded from weekly calorie bank variance). */
  incompleteDates?: readonly string[];
  /** Opens the week on Analytics' Food page. The page owns the
   *  navigation and closes the sheet before it goes. Without it the row
   *  is not drawn. */
  onOpenWeek?: () => void;
  /** Optional partial-day flag for adaptive calorie learning, moved off
   *  the main diary so TDEE algorithm controls stay inside calorie details. */
  partialDay?: {
    marked: boolean;
    onToggle: () => void;
  };
}

interface MacroRowProps {
  label: string;
  consumed: number;
  target: number;
  color: string;
  mode: CalorieRingMode;
}

function MacroRow({ label, consumed, target, color, mode }: MacroRowProps) {
  /* Lockstep with the macro that opened this sheet: the bar fills with what
     is logged in both views (`ringFill`), while the headline follows the
     left/logged switch. */
  const pct = Math.round(ringFill(consumed, target, mode) * 100);
  const remaining = Math.max(0, Math.round(target - consumed));
  const over = consumed > target && target > 0;
  const leftMode = mode === "left";
  const of = `${formatMacro(consumed)}g of ${formatMacro(target)}g`;
  const toGo = over
    ? `${formatMacro(consumed - target)}g over`
    : `${formatMacro(remaining)}g left`;
  return (
    <FigureRow
      label={label}
      figure={leftMode ? toGo : of}
      note={leftMode ? of : toGo}
      fill={pct}
      color={color}
    />
  );
}

/**
 * One figure of the day: its name and what is left of it on a line, its
 * bar, and what that is out of. The bar is the share, so no percentage is
 * printed beside it: the sheet used to say one amount three ways.
 */
function FigureRow({
  label,
  figure,
  note,
  fill,
  color,
  warn = false,
}: {
  label: ReactNode;
  figure: string;
  note: string;
  /** 0 to 100. */
  fill: number;
  color: string;
  warn?: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm text-foreground">{label}</span>
        <span
          className={cn(
            "ml-auto text-sm font-semibold",
            warn ? "text-warning-strong" : "text-foreground"
          )}
        >
          {figure}
        </span>
      </div>
      <div className="h-1.5 rounded-full overflow-hidden bg-track dark:bg-muted-foreground/20">
        <div
          className="h-full rounded-full transition-[width]"
          style={{ width: `${fill}%`, background: color }}
        />
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

interface MicroRowProps {
  label: string;
  consumed: number;
  target: number;
  unit: NutrientUnit;
  kind: MicroKind;
  color: string;
}

// Fiber/sugar/sodium row. Unlike a macro, the KIND matters: a "goal"
// (fiber) fills toward 100% and reads as a win when met; a "limit"
// (sodium, sugar) is fine until exceeded, then flips to the amber warning
// register — over is the caution state, not the achievement.
function MicroRow({
  label,
  consumed,
  target,
  unit,
  kind,
  color,
}: MicroRowProps) {
  const pct = clampPct(consumed, target);
  const isLimit = kind === "limit";
  const over = consumed > target;
  const warn = isLimit && over;
  const barColor = warn ? "hsl(var(--warning))" : color;
  const remaining = Math.max(0, Math.round(target - consumed));
  const overBy = Math.max(0, Math.round(consumed - target));
  const amount = (value: number) => formatNutrientAmount(value, unit);
  const name = (
    <>
      {label}
      {isLimit && (
        <span className="text-xs text-muted-foreground"> (limit)</span>
      )}
    </>
  );
  /* None of the day's foods carries this figure. "0 mg, 2,300 mg left" read
     as a measurement, and most labels simply do not say. The sheet opens for
     any day, so the words name no day, and the target stays. */
  if (consumed <= 0) {
    return (
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm text-foreground">{name}</span>
        <span className="ml-auto text-xs text-muted-foreground">
          {`Not on these foods · ${amount(target)} ${isLimit ? "limit" : "goal"}`}
        </span>
      </div>
    );
  }
  return (
    <FigureRow
      label={name}
      figure={
        isLimit
          ? over
            ? `${amount(overBy)} over`
            : `${amount(remaining)} left`
          : consumed >= target
            ? "Goal reached"
            : `${amount(remaining)} to goal`
      }
      note={`${amount(consumed)} of ${amount(target)}`}
      fill={pct}
      color={barColor}
      warn={warn}
    />
  );
}

/**
 * Food6 a2: tap-on-hero drill-down sheet. Surfaces the same
 * calorie + macro data the hero shows, but expanded — explicit
 * targets, remaining grams, percentage-to-goal, and (when
 * activity is recorded) an informational summary of calories burned.
 * Kept intentionally read-only — editing targets still routes
 * through Settings.
 */
export default function HeroDrillDownSheet({
  open,
  onOpenChange,
  selectedDate,
  isToday,
  dailyTotals,
  dailyTargets,
  meals,
  weekDays,
  incompleteDates,
  onOpenWeek,
  partialDay,
}: HeroDrillDownSheetProps) {
  /* The same mode the hero tile is showing. Read from the shared store
     rather than passed as a prop: this sheet renders from Food.tsx, a
     SIBLING of the hero card, so there was no prop path to thread — which
     is why the divergence existed at all. */
  const mode = useCalorieRingMode();
  const { accent: macroAccent } = useMacroPalette();
  const target = dailyTargets.finalTarget;
  const remaining = target - dailyTotals.calories;
  /* The calorie bar fills with what is logged in both views (`ringFill`),
     holding at 100% in the deeper overshoot orange once past target. */
  const calorieBarPct = Math.round(
    ringFill(dailyTotals.calories, target, mode) * 100
  );
  const showBurnBreakdown = dailyTargets.actualBurn > 0;
  const weeklyBank = weekDays
    ? computeWeeklyCalorieBank(weekDays, incompleteDates)
    : null;

  const { isPro } = useSubscription();
  const { profile } = useAuth();
  const micros = resolveMicroTargets(profile?.sex, dailyTargets.finalTarget);
  const age = profileAge(profile);
  const athleteTargets = useMemo(
    () =>
      resolveAthleteMicroTargets(profile?.sex, dailyTargets.finalTarget, age),
    [profile?.sex, dailyTargets.finalTarget, age]
  );
  const athleteMicroSummary = useMemo(
    () => (meals ? summarizeDayAthleteMicros(meals) : null),
    [meals]
  );
  const [athleteMicrosOpen, setAthleteMicrosOpen] = useState(false);
  const [showMacroPaywall, setShowMacroPaywall] = useState(false);
  const [macroPaywallQueued, setMacroPaywallQueued] = useState(false);
  const fuel = dailyTargets.trainingFuel;
  const showsShift = isPro || fuel.applied;
  const offersShift = fuel.intensity !== "REST" && fuel.proCarbDeltaG > 0;
  // "Stay at" is only true on a day whose calories nothing moved.
  const caloriesLead = dailyTargets.calorieMove
    ? "Today’s target is"
    : "Calories stay at";

  // The CTA only asks the parent to close the sheet, so it queues the
  // paywall, and ProModal mounts once the controlled `open` prop is observed
  // false. If the parent never closes the sheet, the paywall stays queued
  // rather than stacking. Resolved during render rather than in an effect,
  // so ProModal mounts in the commit that closes the sheet. That still
  // avoids nested focus traps: the sheet stops trapping in that commit
  // (Radix's `trapped` follows `open`), and ProModal's portal and focus
  // scope only engage its own trap in the commits after it mounts.
  if (!open && macroPaywallQueued) {
    setMacroPaywallQueued(false);
    setShowMacroPaywall(true);
  }

  const dateLabel = isToday
    ? "Today"
    : formatWeekdayDayMonth(new Date(selectedDate + "T12:00:00"));

  /* Why today's grams differ, only on a day with training to fuel. A split
     that moved follows the macros it explains, on a free account's carb-load
     and long-run days too. Otherwise free gets an offer, so it comes last,
     under everything the person opened the sheet for: it never claims a
     change that was not made, and stands only on a day with a session whose
     split Pro would move, since on a cut there is often no fat to spare. */
  const fuelSection = fuel.eligible && (showsShift || offersShift) && (
    <section
      aria-label="Training-aware fuel"
      className={cn("rounded-xl p-3 space-y-2", SHEET_TILE)}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">
          Fuel for today’s training
        </p>
        {!showsShift && (
          <span className="inline-flex items-center gap-1 text-micro font-semibold text-foreground">
            <Lock className="size-3.5" aria-hidden="true" />
            Pro
          </span>
        )}
      </div>

      {showsShift ? (
        fuel.carbDeltaG > 0 ? (
          <p className="text-xs text-muted-foreground">
            {caloriesLead}{" "}
            <span>{formatCalories(dailyTargets.finalTarget)}</span>. Today uses{" "}
            <span>−{fuel.fatDeltaG}g fat</span> to add{" "}
            <span>+{fuel.carbDeltaG}g carbs</span>
            {fuel.proteinDeltaG > 0 && (
              <>
                {" "}
                and restore <span>+{fuel.proteinDeltaG}g protein</span>
              </>
            )}
            .
          </p>
        ) : fuel.proteinDeltaG > 0 && fuel.fatDeltaG > 0 ? (
          <p className="text-xs text-muted-foreground">
            {caloriesLead}{" "}
            <span>{formatCalories(dailyTargets.finalTarget)}</span>. The target
            is tight, so today uses <span>−{fuel.fatDeltaG}g fat</span> to
            protect <span>+{fuel.proteinDeltaG}g protein</span>; there isn’t
            room for extra carbs.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Protein and essential fat are already protected, so today’s split
            stays steady.
          </p>
        )
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Today is a training day. Pro shifts carbs up and fat down while
            keeping calories steady.
          </p>
          <Button
            variant="ghost"
            fullWidth
            onClick={() => {
              setMacroPaywallQueued(true);
              onOpenChange(false);
            }}
          >
            See training-aware macros
          </Button>
        </>
      )}
    </section>
  );

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        title="Nutrition breakdown"
        description={dateLabel}
      >
        <div className="p-4 space-y-5 overflow-y-auto">
          {/* Calorie summary */}
          <section className="space-y-2">
            {/* The figure follows the switch, as each macro row's does
                (Food10 (1)); the bar is what is logged in both. */}
            <p>
              <span className="font-figure text-hero font-bold text-foreground">
                {formatCalories(
                  mode === "left" ? Math.abs(remaining) : dailyTotals.calories
                )}
              </span>{" "}
              <span className="text-base text-muted-foreground">
                {mode === "left"
                  ? `${CALORIE_UNIT} ${remaining < 0 ? "over" : "left"}`
                  : `${CALORIE_UNIT} logged`}
              </span>
            </p>
            <div className="h-2 rounded-full overflow-hidden bg-track dark:bg-muted-foreground/20">
              <div
                className="h-full rounded-full transition-[width]"
                style={{
                  width: `${calorieBarPct}%`,
                  /* The calorie ring's colours: orange, and its deeper
                     overshoot orange once the day is over its target. */
                  background:
                    remaining < 0 ? THEME.calorieRing.deep : NUTRITION,
                }}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              {mode === "left"
                ? `${formatCalories(dailyTotals.calories)} of ${formatCalories(target)} ${CALORIE_UNIT} logged`
                : remaining > 0
                  ? `${formatCalories(remaining)} of ${formatCalories(target)} ${CALORIE_UNIT} left`
                  : `${formatCalories(-remaining)} ${CALORIE_UNIT} over ${formatCalories(target)}`}
            </p>
            {/* Why this day's number is not the usual one: a taper, a carb
                load or a long run on a cut moved it (every account). */}
            {dailyTargets.calorieMove && (
              <p
                data-testid="calorie-move"
                className="text-xs text-muted-foreground"
              >
                {calorieMoveWords(dailyTargets.calorieMove)}
              </p>
            )}
          </section>

          {/* Weekly calorie bank across completed logged days — reframes
              single-day noise into the week's real pacing (MacroFactor pattern). */}
          {weeklyBank && (
            <section
              aria-label="Week pace"
              data-testid="weekly-calorie-bank"
              className={cn("rounded-xl p-3 space-y-2", SHEET_TILE)}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">
                  Week pace
                </span>
                {weeklyBank.status === "on-track" ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground">
                    <Check
                      className="size-3.5 text-success"
                      aria-hidden="true"
                    />
                    On track
                  </span>
                ) : (
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      weeklyBank.status === "over"
                        ? "text-foreground"
                        : "text-nutrition-strong"
                    )}
                  >
                    {weeklyBank.delta > 0
                      ? `${formatCalories(weeklyBank.delta)} ${CALORIE_UNIT} over`
                      : `${formatCalories(Math.abs(weeklyBank.delta))} ${CALORIE_UNIT} under`}
                  </span>
                )}
              </div>
              <div className="h-1.5 rounded-full overflow-hidden bg-track dark:bg-muted-foreground/20">
                <div
                  className="h-full rounded-full transition-[width]"
                  style={{
                    width: `${Math.round(weeklyBank.fillRatio * 100)}%`,
                    background:
                      weeklyBank.status === "over"
                        ? THEME.calorieRing.deep
                        : NUTRITION,
                  }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                <span>
                  {formatCalories(weeklyBank.eatenTotal)} /{" "}
                  {formatCalories(weeklyBank.targetTotal)} {CALORIE_UNIT}
                </span>{" "}
                across <span>{weeklyBank.loggedDays}</span> logged days
                {weeklyBank.dailyAvgDelta !== 0 && (
                  <>
                    {" ("}
                    <span>
                      {withSign(
                        weeklyBank.dailyAvgDelta,
                        formatCalories(Math.abs(weeklyBank.dailyAvgDelta))
                      )}
                    </span>
                    {"/day)"}
                  </>
                )}
              </p>
              {weeklyBank.suggestedRemainingDailyKcal !== null && (
                <p
                  data-testid="weekly-rollover-suggestion"
                  className="text-xs text-muted-foreground"
                >
                  <span className="font-medium text-foreground">
                    {formatCalories(weeklyBank.suggestedRemainingDailyKcal)}{" "}
                    {CALORIE_UNIT}/day
                  </span>{" "}
                  across the remaining{" "}
                  <span>{weeklyBank.remainingDaysInWeek}</span>{" "}
                  {weeklyBank.remainingDaysInWeek === 1 ? "day" : "days"} keeps
                  your week on pace.
                </p>
              )}
            </section>
          )}

          {/* Macros */}
          <section className="space-y-4">
            <SectionHeading size="compact">Macros</SectionHeading>
            <MacroRow
              label="Protein"
              consumed={dailyTotals.protein}
              target={dailyTargets.protein}
              color={macroAccent.protein}
              mode={mode}
            />
            <MacroRow
              label="Carbs"
              consumed={dailyTotals.carbs}
              target={dailyTargets.carbs}
              color={macroAccent.carbs}
              mode={mode}
            />
            <MacroRow
              label="Fat"
              consumed={dailyTotals.fat}
              target={dailyTargets.fat}
              color={macroAccent.fat}
              mode={mode}
            />
          </section>

          {showsShift && fuelSection}

          {/* Other nutrients — fiber (a goal), sugar + sodium (limits).
              Totals are already aggregated per-meal by mealTotals; the
              reference targets come from microTargets (not personalised the
              way calories/macros are — there's no engine for these). */}
          <section className="space-y-4">
            <SectionHeading size="compact">Other nutrients</SectionHeading>
            {micros.map((m) => (
              <MicroRow
                key={m.key}
                label={m.label}
                consumed={dailyTotals[m.key]}
                target={m.target}
                unit={m.unit}
                kind={m.kind}
                color={
                  m.key === "sugar" ? macroAccent.carbs : MICRO_COLORS[m.key]
                }
              />
            ))}
          </section>

          {/* Expandable athlete micronutrients & electrolytes (potassium,
              calcium, magnesium, iron, vitamin C, vitamin D, saturated fat,
              caffeine) derived from scanned labels + USDA common-food profiles.
              Collapsed by default to keep the breakdown calm and scannable. */}
          {athleteMicroSummary && (
            <section
              aria-label="Vitamins and electrolytes"
              className={cn("rounded-xl p-3 space-y-3", SHEET_TILE)}
            >
              <Button
                variant="ghost"
                fullWidth
                aria-expanded={athleteMicrosOpen}
                onClick={() => {
                  haptic("light");
                  setAthleteMicrosOpen((v) => !v);
                }}
                className="justify-between px-1 hover:bg-transparent"
              >
                <span className="flex flex-col items-start text-left">
                  <span className="text-sm font-semibold text-foreground">
                    Vitamins &amp; electrolytes
                  </span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {athleteMicroSummary.hasAnyData
                      ? "Potassium, iron, magnesium, vitamin D & caffeine"
                      : "Electrolytes, vitamins & caffeine"}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
                    athleteMicrosOpen && "rotate-180"
                  )}
                />
              </Button>
              {athleteMicrosOpen && (
                <div className="space-y-4 pt-1">
                  {athleteTargets.map((targetItem: AthleteMicroTarget) => {
                    const color =
                      targetItem.group === "electrolytes"
                        ? HYDRATION
                        : targetItem.key === "saturatedFat"
                          ? macroAccent.fat
                          : NUTRITION;
                    return (
                      <MicroRow
                        key={targetItem.key}
                        label={targetItem.label}
                        consumed={athleteMicroSummary.totals[targetItem.key]}
                        target={targetItem.target}
                        unit={targetItem.unit}
                        kind={targetItem.kind}
                        color={color}
                      />
                    );
                  })}
                  <p className="text-xs text-muted-foreground">
                    {!athleteMicroSummary.hasAnyData
                      ? "Log meals or scan barcodes to track electrolytes, vitamins and caffeine."
                      : athleteMicroSummary.estimatedCount > 0 &&
                          athleteMicroSummary.labelledCount > 0
                        ? "Combines scanned nutrition labels with standard estimates for whole foods."
                        : athleteMicroSummary.estimatedCount > 0
                          ? "Estimated from standard whole-food nutrition profiles."
                          : "From scanned nutrition labels."}
                  </p>
                </div>
              )}
            </section>
          )}

          {/* Activity today — only when activity has been recorded.
            Nutr1 (expenditure-inclusive): this is INFORMATIONAL. The
            calorie target already accounts for activity, so burned
            calories are shown for context, NOT added back to the target. */}
          {showBurnBreakdown && (
            <section className="space-y-2">
              <SectionHeading size="compact">Activity today</SectionHeading>
              <div className="space-y-2 text-sm">
                {dailyTargets.actualLiftBurn > 0 && (
                  <div className="flex justify-between">
                    <span className="text-foreground">Lifting</span>
                    <span
                      className={cn(
                        dailyTargets.actualRunBurn > 0
                          ? "text-muted-foreground"
                          : "font-semibold text-foreground"
                      )}
                    >
                      {formatCalories(dailyTargets.actualLiftBurn)}{" "}
                      {CALORIE_UNIT}
                    </span>
                  </div>
                )}
                {dailyTargets.actualRunBurn > 0 && (
                  <div className="flex justify-between">
                    <span className="text-foreground">Running</span>
                    <span
                      className={cn(
                        dailyTargets.actualLiftBurn > 0
                          ? "text-muted-foreground"
                          : "font-semibold text-foreground"
                      )}
                    >
                      {formatCalories(dailyTargets.actualRunBurn)}{" "}
                      {CALORIE_UNIT}
                    </span>
                  </div>
                )}
                {((dailyTargets.actualLiftBurn > 0 &&
                  dailyTargets.actualRunBurn > 0) ||
                  (dailyTargets.actualLiftBurn === 0 &&
                    dailyTargets.actualRunBurn === 0)) && (
                  <div
                    className={cn(
                      "flex justify-between",
                      dailyTargets.actualLiftBurn > 0 &&
                        dailyTargets.actualRunBurn > 0 &&
                        "pt-1.5 border-t border-border/40"
                    )}
                  >
                    <span className="font-semibold text-foreground">
                      Burned
                    </span>
                    <span className="font-semibold text-foreground">
                      {formatCalories(dailyTargets.actualBurn)} {CALORIE_UNIT}
                    </span>
                  </div>
                )}
                <Suspense
                  fallback={
                    <p
                      aria-hidden="true"
                      className="min-h-[1lh] text-xs leading-relaxed pt-1"
                    />
                  }
                >
                  <TrainingInTargetLine targets={dailyTargets} />
                </Suspense>
              </div>
            </section>
          )}

          {partialDay && (
            <section aria-label="Calorie learning" className="space-y-2">
              <Button
                variant="secondary"
                fullWidth
                aria-pressed={partialDay.marked}
                onClick={partialDay.onToggle}
              >
                {partialDay.marked
                  ? "Partial day · tap to count in calorie learning"
                  : "Mark as partial day"}
              </Button>
              <p className="text-xs text-muted-foreground">
                Leave an incomplete log out so it doesn&apos;t skew your
                adaptive calorie target.
              </p>
            </section>
          )}

          {/* The way from one day to the days around it. The strip above
              the hero shows calories only; days on target, the days
              protein was met and the weekend against the weekdays are on
              Analytics' Food page, and nothing on the Food page led there.
              It opens on the last 7 days, and says so: "This week" means
              Monday to Sunday everywhere (App1 Q13). */}
          {onOpenWeek && (
            <ul
              className={cn(
                "@container rounded-xl overflow-hidden",
                SHEET_TILE
              )}
            >
              <SettingsRow
                icon={CalendarDays}
                label="Last 7 days"
                description="Days on target and protein, on Progress"
                onClick={onOpenWeek}
              />
            </ul>
          )}
          {!showsShift && fuelSection}
        </div>
      </BottomSheet>
      {showMacroPaywall && (
        <Suspense fallback={null}>
          <ProModal
            featureKey="adaptive_macros"
            onClose={() => setShowMacroPaywall(false)}
          />
        </Suspense>
      )}
    </>
  );
}
