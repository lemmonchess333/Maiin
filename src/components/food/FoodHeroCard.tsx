import { memo, useEffect, useRef, useState } from "react";
import { readString, writeString } from "@/lib/localStore";
import {
  useCalorieRingMode,
  setCalorieRingMode,
} from "@/hooks/useCalorieRingMode";
import { m, AnimatePresence } from "framer-motion";
import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import { Check, ChevronRight, Share2 } from "lucide-react";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import { useAuth, useUidForStorageKey } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import {
  allMacrosHit,
  didJustCompleteAll,
  todayIsoDate,
} from "@/lib/foodCelebration";
import ShareCardSheet from "@/components/share/ShareCardSheetLazy";
import { buildGlanceLine } from "@/lib/foodDailySummary";
import CalorieRing from "./CalorieRing";
import { LOG_MOMENT_MS, WHEEL_GROW_MS } from "./logMoment";
import { macroInfeasibilityMessage } from "@/lib/macroInfeasibility";
import AdaptiveWarmupBar from "./AdaptiveWarmupBar";
import WarmupWeighIn from "./WarmupWeighIn";
import { StepActivityOffer } from "./StepActivityOfferCard";
import { beforeStart, startDayKey } from "@/lib/startDay";
import { parseLocalDate } from "@/lib/dateHelpers";
import PlanLevelOffer from "./PlanLevelOfferCard";
import RaceCutOffer from "./RaceCutOfferCard";

interface DailyTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

interface FoodHeroCardProps {
  selectedDate: string; // ISO date "YYYY-MM-DD"
  isToday: boolean;
  /** From useEffectiveTargets() — includes effective finalTarget and caption */
  dailyTargets: EffectiveTargets;
  dailyTotals: DailyTotals;
  /** Food6 a2: opens the detailed nutrition-breakdown sheet. Optional
   *  so legacy call sites without drill-down behaviour still render
   *  the hero correctly — the affordance is omitted when no handler
   *  is supplied. */
  onTapDrillDown?: () => void;
  /** Draw the ring and tiles in from zero on mount (the default).
   *  Food passes false once the person has switched day: the card is
   *  remounted per day, and a remount is a browse, not a log. */
  drawIn?: boolean;
  /** A logged food is on its way to the wheel (Food11 call 6): the wheel
   *  keeps the calories it had until this is false again, then grows.
   *  The haptic and the goal-hit moment still time themselves from the
   *  log, not from the wheel. */
  holdWheel?: boolean;
  /** Task-first Food entry: full nutrition stays one tap away in Details. */
}

/* The ring MODE stays flat on purpose: "left vs eaten" is a display
   preference of this DEVICE, not a fact about an account. The celebrated
   DATE is the opposite — it records that a particular user hit their targets
   today, so an unscoped key let one account's celebration swallow the
   other's on a shared phone. */
const CELEBRATED_KEY_BASE = "tropos.food.celebratedDate";

function FoodHeroCard({
  selectedDate,
  isToday,
  dailyTargets,
  dailyTotals,
  onTapDrillDown,
  drawIn = true,
  holdWheel = false,
}: FoodHeroCardProps) {
  /* Targets-set detection. When a user hasn't customised
     `profile.targetCalories`, useDailyTargets falls back to a
     2200 cal default (and 160/250/60 macro defaults), which the
     glance-line helper can't tell apart from a real personal
     target. Reading `profile?.targetCalories` directly here is
     the smallest-surface-area way to surface the distinction
     without changing the useEffectiveTargets contract — a single
     call site needs the signal today, so the leak is contained
     to one line. If a second consumer ever needs it, promote to
     the hook. */
  const { profile } = useAuth();
  const motionSafe = useMotionSafe();
  const celebratedKey = `${useUidForStorageKey()}:${CELEBRATED_KEY_BASE}`;
  const targetsAreDefault = !profile?.targetCalories;
  /* A day before the account began, with nothing logged on it (Food10
     (3)): no ring and no tiles, since "2,200 left" would claim a target
     and an empty day the app knows nothing about. */
  const beforeJoined =
    beforeStart(selectedDate, startDayKey(profile?.createdAt)) &&
    dailyTotals.calories === 0;

  // Single shared display mode for the wheel AND the three macros under it
  // (`FoodMacroRow`): all four read the same left⇄eaten framing from one
  // store. Persisted under the calorie-ring key so the choice survives
  // reloads. Synchronous init prevents a first-paint flash of the wrong
  // mode.
  //
  // Was previously split: the ring owned `mode` while each macro tile carried
  // its own independent state (the #848 per-tile pattern). That let the ring
  // read "2,583 kcal LEFT" while all three tiles read "Xg eaten" — two
  // opposite framings on one screen. With one mode, tapping the ring OR any
  // macro flips all four at once.
  const mode = useCalorieRingMode();

  /* The calories the wheel draws: the day's, except while a logged food
     is in the air, when it stays where it was so the arc grows as the
     food arrives and not before. Set during render, so the release
     reaches the wheel in the same commit as the flag. */
  const [wheelCalories, setWheelCalories] = useState(dailyTotals.calories);
  if (!holdWheel && wheelCalories !== dailyTotals.calories) {
    setWheelCalories(dailyTotals.calories);
  }

  const [shareOpen, setShareOpen] = useState(false);

  // S2 item 3: the share affordance appears ONLY on a goal-hit day (all
  // macros met) and only for today — a single, low-key entry point, not a
  // campaign. allMacrosHit is the steady predicate (consumed ≥ target),
  // so the entry persists for the day rather than flashing during the
  // brief celebration animation window.
  const goalHit =
    isToday &&
    allMacrosHit(dailyTotals, {
      protein: dailyTargets.protein,
      carbs: dailyTargets.carbs,
      fat: dailyTargets.fat,
    });
  const [showCelebrationCaption, setShowCelebrationCaption] = useState(false);

  // Previous macro totals for transition detection
  const { calories, protein, carbs, fat } = dailyTotals;
  const prevTotalsRef = useRef({ calories, protein, carbs, fat });
  const firstMountRef = useRef(true);

  const toggleMode = () => {
    haptic("select");
    // The store owns persistence AND notifies the drill-down sheet, which
    // renders from Food.tsx and used to be unable to see this at all.
    setCalorieRingMode(mode === "left" ? "eaten" : "left");
  };

  // Log-moment haptic fires as the wheel and the macros finish, at
  // LOG_MOMENT_MS from the log. A setTimeout, because the animations are
  // driven by Framer Motion inside the child components.
  useEffect(() => {
    const currentTotals = { calories, protein, carbs, fat };
    if (firstMountRef.current) {
      // Skip haptic on first mount / day switch
      firstMountRef.current = false;
      prevTotalsRef.current = currentTotals;
      return;
    }

    const prev = prevTotalsRef.current;
    const changed =
      prev.calories !== calories ||
      prev.protein !== protein ||
      prev.carbs !== carbs ||
      prev.fat !== fat;

    if (!changed) return;

    const targets = {
      protein: dailyTargets.protein,
      carbs: dailyTargets.carbs,
      fat: dailyTargets.fat,
    };

    // Check for celebration trigger BEFORE updating prevRef
    let shouldCelebrate = false;
    if (isToday) {
      const celebrated = readString(celebratedKey);
      const todayKey = todayIsoDate();
      if (
        celebrated !== todayKey &&
        didJustCompleteAll(prev, currentTotals, targets)
      ) {
        shouldCelebrate = true;
        writeString(celebratedKey, todayKey);
      }
    }

    prevTotalsRef.current = currentTotals;

    // Log-moment haptic at the 600ms mark (ring animation completion)
    const logHapticTimer = setTimeout(() => {
      haptic("light");
    }, LOG_MOMENT_MS);

    // Celebration sequence — state updates are deferred via setTimeout(0) so
    // they don't cascade synchronously inside the effect body.
    let celebrationStartTimer: ReturnType<typeof setTimeout> | undefined;
    let celebrationHapticTimer: ReturnType<typeof setTimeout> | undefined;
    let celebrationCaptionTimer: ReturnType<typeof setTimeout> | undefined;
    if (shouldCelebrate) {
      celebrationStartTimer = setTimeout(() => {
        setShowCelebrationCaption(true);
      }, 0);
      celebrationHapticTimer = setTimeout(
        () => haptic("success"),
        LOG_MOMENT_MS + 100
      );
      celebrationCaptionTimer = setTimeout(
        () => setShowCelebrationCaption(false),
        2200
      );
    }

    return () => {
      clearTimeout(logHapticTimer);
      if (celebrationStartTimer) clearTimeout(celebrationStartTimer);
      if (celebrationHapticTimer) clearTimeout(celebrationHapticTimer);
      if (celebrationCaptionTimer) clearTimeout(celebrationCaptionTimer);
    };
  }, [
    calories,
    protein,
    carbs,
    fat,
    dailyTargets.protein,
    dailyTargets.carbs,
    dailyTargets.fat,
    isToday,
    celebratedKey,
  ]);

  // The top-left line carries ONLY the celebration now. The day-type
  // caption ("Lift day · Hard session") that sat there is gone — owner
  // call from the hero-glow options: the card is the ring and its
  // number, not a briefing. The day type and its rationale still exist
  // on the targets and still render in the Details sheet, which is
  // where a person who wants the why goes.
  const celebrationCaptionText = "Goal hit";

  // Trajectory line — suppressed; can be reinstated by importing
  // computeTrajectory from "@/lib/foodTrajectory" and passing its result.
  const trajectoryLabel = null;

  /* Today-at-a-glance line. Pure copy derived from totals +
     targets; helper handles priority rules, on-track guard,
     tiny-deficit suppression, and the missing-target prompt.
     Renders inside the calorie card below the ring so it
     summarises what the ring + macro tiles already show
     without claiming a separate card surface. Skipped on
     non-today views — past/future dates are diary-mode and
     a "Still need 40g protein" line for yesterday's record
     reads wrong. */
  const glanceLine =
    isToday && targetsAreDefault
      ? buildGlanceLine(dailyTotals, dailyTargets, { targetsAreDefault })
      : null;

  return (
    <>
      {/* ── THE WHEEL — on the page, the screen's one hero ──────────────── */}
      {/* Food11 call 2. The wheel stood in a card, 176px, under the week
          strip: a quarter of the first screen, starting 170px down. It is
          264px on the page now, with Details under it. No box: the wheel
          is the shape. */}
      {/* `data-hero` is the screen scorer's mark (`npm run score:screens`),
          as on Home's session hero. The wheel stands on the flat page with
          no light behind it (DESIGN_GUIDE §14o): its arc is the colour. */}
      <div data-hero="" className="relative flex flex-col items-center">
        {/* Top left: the goal-hit caption, for the two seconds after the
            day's last goal is met. */}
        <div className="absolute left-0 top-0 max-w-[40%]">
          <AnimatePresence mode="wait">
            {showCelebrationCaption ? (
              <m.p
                key="celebration"
                initial={motionSafe({ opacity: 0, y: -4 })}
                animate={{ opacity: 1, y: 0 }}
                exit={motionSafe({ opacity: 0, y: -4 })}
                transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
                className="inline-flex items-center gap-1 text-micro font-semibold text-foreground"
              >
                <span>{celebrationCaptionText}</span>
                <Check
                  className="size-3.5 shrink-0 text-success-strong"
                  aria-hidden="true"
                />
              </m.p>
            ) : null}
          </AnimatePresence>
        </div>
        {/* Top right: share, on a goal-hit day. The targets gear is in the
            page's header row since Food11 (`FoodTargetsLink`). */}
        {goalHit && (
          <div className="absolute -right-[12px] top-0 z-10 flex items-center">
            <button
              type="button"
              aria-label="Share your day"
              onClick={() => {
                haptic("light");
                setShareOpen(true);
              }}
              className="size-[44px] flex items-center justify-center rounded-lg text-nutrition-strong hover:bg-muted/60 active:scale-95 transition-[background-color,transform] duration-fast"
            >
              <Share2 className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {beforeJoined ? (
          <div className="relative flex flex-col items-center justify-center gap-1 px-10 py-12 text-center">
            <p className="text-base font-semibold text-foreground">
              Before you joined
            </p>
            <p className="text-sm text-muted-foreground">
              Your days count from the day you joined.
            </p>
          </div>
        ) : (
          <div className="relative flex items-center justify-center">
            <div
              aria-hidden="true"
              className="food-hero-glow pointer-events-none absolute inset-0 rounded-full"
            />
            <CalorieRing
              consumed={holdWheel ? wheelCalories : dailyTotals.calories}
              target={dailyTargets.finalTarget}
              mode={mode}
              onToggleMode={toggleMode}
              trajectoryLabel={trajectoryLabel}
              /* 350 ms and no wait of its own: on a log the page holds the
                 wheel for the flight's 250 ms first, so the wheel and the
                 macros (600 ms from the log) finish together. */
              ringDurationMs={WHEEL_GROW_MS}
              ringDelayMs={0}
              drawIn={drawIn}
            />
          </div>
        )}

        {/* The day's fuel label (App1 Q29), one line under the wheel:
            race week's carb load, a taper week, or the eve of a long run
            ("Long 20K tomorrow, fuel up today"). Today only, since it
            speaks of today and tomorrow. The day type ("Hard session")
            stays off the wheel, as the owner took it off (Food11); Details
            under it says why the grams move. Home's food card says the
            same line (`TodayEnergy`). */}
        {isToday && !beforeJoined && dailyTargets.fuelLabel && (
          <p className="relative z-10 -mt-5 px-2 text-center text-xs font-medium text-nutrition-strong">
            {dailyTargets.fuelLabel}
          </p>
        )}

        {/* Food6 a2: the drill-down, nestled cleanly into the 270° gauge's
            open bottom doorway (reclaiming ~36px so the composer and diary
            sit higher above the fold) while staying in normal DOM flow with
            its own 44px touch target, clear of the ring toggle. */}
        {onTapDrillDown && !beforeJoined && (
          <button
            type="button"
            onClick={() => {
              haptic("light");
              onTapDrillDown();
            }}
            className={`relative z-10 flex min-h-[44px] items-center gap-1 rounded-full px-3 text-sm font-medium text-foreground hover:bg-muted/60 active:scale-95 transition ${
              isToday && dailyTargets.fuelLabel ? "mt-0" : "-mt-9"
            }`}
          >
            {/* Named "Details", the word on it, then what it opens, unseen
                (WCAG 2.5.3, Label in Name). */}
            <span>Details</span>
            <span className="sr-only">, view nutrition breakdown</span>
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>

      {/* Nutr2 / #981 — adaptive warmup bar, today-only, ambient under the
          wheel. Reads from the single source of truth
          (useEffectiveTargets). Hidden once the gate clears (learned
          takeover, #982). A free account sees it too since Q87. */}
      {isToday && dailyTargets.showWarmup && (
        <AdaptiveWarmupBar
          fraction={dailyTargets.warmupFraction}
          stalled={dailyTargets.adaptiveStalled}
          need={dailyTargets.warmupNeed}
          action={
            (dailyTargets.warmupNeed === "firstWeighIn" ||
              dailyTargets.warmupNeed === "weighIns") && <WarmupWeighIn />
          }
        />
      )}
      {/* Where the bar leads for a free account (whole-app grill Q49, Q71,
          Q87), its personal target and the 7-day trial, is the page's one
          Pro offer, at its foot (`FoodProOffer`), not here between the
          wheel and the week. */}
      {/* A plan that now holds more or less training than the target counts
          offers the target that fits it (G1), for every account. With
          nothing to ask, someone losing weight through a race build whose
          running leaves little is offered a slower cut (G2), and then last
          week's steps against the activity level the target assumes
          (whole-app grill Q31): an offer of the level they fall in. The
          steps' offer is the phone's only; never on the web. */}
      {isToday && (
        <PlanLevelOffer targets={dailyTargets}>
          <RaceCutOffer targets={dailyTargets}>
            <StepActivityOffer targets={dailyTargets} />
          </RaceCutOffer>
        </PlanLevelOffer>
      )}

      {/* Only actionable setup guidance belongs here; the wheel and the
          macros under it already show the day's numbers. */}
      {glanceLine && (
        <p
          className={`text-center text-xs font-medium mt-3 px-2 text-muted-foreground`}
        >
          {glanceLine}
        </p>
      )}
      {/* A target below the essential-fat floor's own cost: the macros
          under the week strip would otherwise present "0g" as the goal.
          Same sentence as Settings and Home (macroInfeasibility.ts). */}
      {dailyTargets.targetInfeasible && (
        <p
          role="status"
          className="text-center text-xs font-medium mt-3 px-2"
          style={{ color: "hsl(var(--warning-strong))" }}
        >
          {macroInfeasibilityMessage(dailyTargets.minFeasibleKcal)}
        </p>
      )}

      {/* S2: goal-hit macro-day share card (nutrition template) */}
      {shareOpen && (
        <ShareCardSheet
          open={shareOpen}
          onOpenChange={setShareOpen}
          data={{
            template: "nutrition",
            handle: profile?.displayName || "Athlete",
            date: parseLocalDate(selectedDate).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "short",
              year: "numeric",
            }),
            calories: dailyTotals.calories,
            calorieTarget: dailyTargets.finalTarget,
            protein: dailyTotals.protein,
            carbs: dailyTotals.carbs,
            fat: dailyTotals.fat,
          }}
        />
      )}
    </>
  );
}

/* Memoised: Food draws again on every letter typed in its box, and this
   changes only with the day's data. */
export default memo(FoodHeroCard);
