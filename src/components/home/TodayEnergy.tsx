import { Link } from "react-router-dom";
import Button from "@/components/ui/Button";
import { Plus } from "lucide-react";
import { haptic } from "@/lib/haptic";
import { Skeleton } from "@/components/LoadingSkeleton";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import {
  setCalorieRingMode,
  useCalorieRingMode,
} from "@/hooks/useCalorieRingMode";
import { macroInfeasibilityMessage } from "@/lib/macroInfeasibility";
import CalorieRing from "@/components/food/CalorieRing";
import MacroColumn, {
  MacroColumnPlaceholder,
  type MacroColumnKey,
} from "@/components/food/MacroColumn";
import { cardClasses } from "@/components/ui/cardClasses";
import { buttonClasses } from "@/components/ui/buttonClasses";
import { recoveryFoodPath } from "@/lib/recoveryFood";
import { handOffRing } from "@/lib/ringHandoff";
import { COMPACT_WHEEL_WIDTH } from "@/lib/calorieRingFill";
import { cn } from "@/lib/utils";

/**
 * Home's food card: the Food page's calorie ring and macro tiles, side by
 * side at a smaller size (owner call; DS3's STATUS lines).
 *
 * The two screens draw the same two components so the same day reads as
 * the same object on both: the same ring, the same tiles, the same
 * numbers, counting down by default. They share one left/logged switch
 * (`useCalorieRingMode`): tapping the ring or a tile here flips it, and
 * Food opens the way it was left. Drawing a separate set here is how the
 * two came to disagree, one counting the macros up and the other down.
 *
 * Home stays plain: the orange-and-purple wash is the Food page's, and
 * the Today card above keeps its place as Home's one big thing. Everything
 * stays visible, with no disclosure: macros are everyday information (the
 * 2026-09-08 note in DESIGN_GUIDE). The "Burned today" breakdown is not
 * here: Food's nutrition drill-down carries it.
 */
export default function TodayEnergy({
  calories,
  protein,
  carbs,
  fat,
  targets,
  mealsLoading = false,
  mealsError = null,
  onRetryMeals,
  postWorkoutNudge,
}: {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  targets: EffectiveTargets;
  mealsLoading?: boolean;
  mealsError?: string | null;
  onRetryMeals?: () => void;
  postWorkoutNudge?: {
    type: "lift" | "run" | "both";
    proteinRemaining: number;
  } | null;
}) {
  const tCal = targets.finalTarget;
  // Nutr3: below the essential-fat floor the split funds no protein or
  // carbs, so those two carry NO goal rather than a 0 g goal every meal
  // "meets". Fat keeps its floor figure. Food passes the same zeros.
  const tProt = targets.targetInfeasible ? 0 : targets.protein;
  const tCarbs = targets.targetInfeasible ? 0 : targets.carbs;
  const tFat = targets.fat;

  /**
   * A confident "0 kcal" while the day's meals are still arriving is a
   * false statement, not a neutral placeholder: it is indistinguishable
   * from a day with nothing logged, and the reader most likely to see it
   * is the returning user who logged a full day yesterday. The guard is
   * `calories === 0` rather than `mealsLoading` alone, so a load that
   * already has a figure keeps showing it instead of flickering back to a
   * skeleton. Same shape as WeightTile's `pending`.
   */
  const hasIntake = [calories, protein, carbs, fat].some((value) => value > 0);
  const hideUnknownTotals = Boolean(mealsError) && !hasIntake;
  const caloriesPending = mealsLoading && calories === 0;
  const logged = Math.round(calories || 0);

  const mode = useCalorieRingMode();
  const toggleMode = () => {
    haptic("select");
    setCalorieRingMode(mode === "left" ? "eaten" : "left");
  };

  const nudgeText =
    postWorkoutNudge && postWorkoutNudge.proteinRemaining > 0
      ? postWorkoutNudge.type === "run"
        ? "Post-run: refuel with carbs and protein soon"
        : postWorkoutNudge.type === "both"
          ? `Post-lift & run: carbs and ${postWorkoutNudge.proteinRemaining}g protein to your target`
          : // HOME-TARGET-01: grams left to the user's own protein target,
            // not a claimed recovery effect. Unspaced, as the macro tiles
            // above it write grams: this card is the food surface on Home.
            `Post-lift: ${postWorkoutNudge.proteinRemaining}g protein to your target`
      : null;

  const foodLogHref =
    postWorkoutNudge && postWorkoutNudge.proteinRemaining > 0
      ? recoveryFoodPath(postWorkoutNudge.type === "run" ? "run" : "lift")
      : "/food";

  const macros: {
    key: MacroColumnKey;
    label: string;
    value: number;
    target: number;
  }[] = [
    {
      key: "protein",
      label: "Protein",
      value: protein,
      target: tProt,
    },
    { key: "carbs", label: "Carbs", value: carbs, target: tCarbs },
    { key: "fat", label: "Fat", value: fat, target: tFat },
  ];

  return (
    <section
      aria-label="Today’s food"
      className={cardClasses({
        tone: "flat",
        className: "@container rounded-xl",
      })}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-h3 font-bold">Food</h2>
        {/* The one way into the food log: nutrition-tinted, a full 44px
            target. The orange is the -strong step, not the identity: the
            identity is a fill colour and reads 2.77:1 as text here. */}
        <Link
          to={foodLogHref}
          onClick={(e) => {
            haptic();
            handOffRing(
              e.currentTarget
                .closest("section")
                ?.querySelector("[data-calorie-wheel]"),
              { consumed: logged, target: tCal }
            );
          }}
          className={buttonClasses({
            variant: "nutrition-tinted",
            className: "rounded-full px-3.5 gap-1.5",
          })}
        >
          <Plus className="size-4" aria-hidden="true" />
          Log food
        </Link>
      </div>

      {/* The ring and the three macros in one row. The macros sit on the
          card with no box of their own: the card is already the box.
          While the day's meals are arriving they wait as placeholders of
          the same size, so the card does not grow when the meals land:
          the tile's is its own lines (`MacroColumnPlaceholder`), since
          bars sized by hand were 10px short of it.
          Under 12em of card (larger text on the phone) the macros go
          under the ring instead: beside it they ran into each other. */}
      {mealsError && (
        <div role="alert" className="mt-3 space-y-2">
          <p className="text-sm">Couldn’t load your food diary.</p>
          {hasIntake && (
            <p className="text-xs text-muted-foreground">
              Showing last available totals.
            </p>
          )}
          {onRetryMeals && (
            <Button
              variant="secondary"
              disabled={mealsLoading}
              onClick={onRetryMeals}
            >
              {mealsLoading ? "Retrying…" : "Retry"}
            </Button>
          )}
        </div>
      )}
      {!hideUnknownTotals && (
        <div className="mt-2.5 flex items-center gap-3 @max-[18em]:flex-col">
          {caloriesPending ? (
            <span
              role="status"
              aria-label="Today’s calories still loading"
              className="shrink-0"
            >
              <Skeleton
                className={cn(
                  "aspect-square rounded-full",
                  COMPACT_WHEEL_WIDTH
                )}
              />
            </span>
          ) : (
            <CalorieRing
              size="compact"
              consumed={logged}
              target={tCal}
              mode={mode}
              onToggleMode={toggleMode}
              trajectoryLabel={null}
              /* The macro tiles beside it count for 600 ms, as Food's
                 ring does; at the default 1500 the calories landed a
                 second after them on every Home visit. */
              ringDurationMs={600}
            />
          )}
          <div className="grid min-w-0 flex-1 grid-cols-[auto_auto_auto] gap-x-2 gap-y-3 @max-[18em]:w-full @max-[14em]:grid-cols-1">
            {macros.map((m, idx) => (
              <div key={m.key} className="flex min-w-0 py-1">
                {caloriesPending ? (
                  <MacroColumnPlaceholder size="compact" label={m.label} />
                ) : (
                  <MacroColumn
                    size="compact"
                    macroKey={m.key}
                    swapIndex={idx}
                    consumed={m.value}
                    target={m.target}
                    label={m.label}
                    mode={mode}
                    showTargetWhenLogged
                    onTap={toggleMode}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* A target below the essential-fat floor's own cost: the tiles
          above would otherwise read as if 0 g were the goal. Same sentence
          as Settings and Food (macroInfeasibility.ts). */}
      {targets.targetInfeasible && (
        <p
          role="status"
          className="mt-3 text-xs leading-snug"
          style={{ color: "hsl(var(--warning-strong))" }}
        >
          {macroInfeasibilityMessage(targets.minFeasibleKcal)}
        </p>
      )}

      {/* Situational notes — never a second way into the food log. First
          the day's fuel label (App1 Q29), the line Food's hero says under
          its wheel: race week's carb load, a taper week, or the eve of a
          long run. Then what a session just done asks for. */}
      {!mealsError && (targets.fuelLabel || nudgeText) && (
        <div className="mt-3 space-y-1 text-xs font-medium text-muted-foreground">
          {targets.fuelLabel && (
            <p>
              <span className="inline-flex items-center rounded-full bg-nutrition/10 px-2.5 py-0.5 text-xs font-semibold text-nutrition-strong">
                {targets.fuelLabel}
              </span>
            </p>
          )}
          {nudgeText && <p>{nudgeText}</p>}
        </div>
      )}
    </section>
  );
}
