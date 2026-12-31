import { Suspense, useState } from "react";
import { Link } from "react-router-dom";
import { Lock, Timer } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import {
  marathonDurabilityRange,
  predictedRaceTimesFromFitness,
  type RaceDistanceKey,
} from "@/lib/runPaces";
import { paceMinSec, finishTimeLabel, distanceLabel } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { paceUnitLabel } from "@/lib/distanceUnits";
import { dataColour } from "@/lib/theme";
import EmptyState from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonClasses";
import { useProCtaLabel } from "@/hooks/useProCtaLabel";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { lazyRetry } from "@/lib/lazyRetry";
import { track } from "@/lib/paywallAnalytics";
import { canSellInThisBuild } from "@/lib/purchaseProvider";
import {
  FREE_PREDICTION,
  RACE_TIMES_UPGRADE_PATH,
  isPredictionOpen,
} from "@/lib/racePredictionAccess";

const RaceStrategySheet = lazyRetry(
  () => import("@/components/run/RaceStrategySheet")
);

const ROAD_KEYS: ReadonlySet<string> = new Set([
  "5k",
  "10k",
  "half",
  "marathon",
]);

/**
 * Race predictions — "Your predicted 5K / 10K / Half / Marathon" from the
 * Adaptive Paces engine (Riegel off the user's `runFitness` benchmark).
 * The 5K is free; the other three are Pro (owner, 31 December 2026;
 * `racePredictionAccess.ts`), as Strava keeps its predictions for members.
 * A free account sees their names under a lock and never their times.
 *
 * Lives in the Analytics Running section. Like the heat map's recovery chips
 * (Hist5c carve-out pattern), predictions are a TODAY snapshot — the footnote
 * says so explicitly, so the card doesn't pretend to follow the range pills.
 *
 * Cold start is a designed state, not a hidden one: without a benchmark the
 * card explains the two unlock paths (the app derives one from a race, a time
 * trial or a tempo, the locked §10 silent-derive as Pgm8 R1 narrowed it, or
 * set a race time in Settings → Run plan).
 *
 * That destination is `/settings/run-plan` because `RunFitnessSection` — the
 * only writer of `profile.runFitness`, which is the field this card reads —
 * is rendered there and nowhere else. `/settings/training` holds the race
 * GOAL (which race, what date); setting one produces no benchmark, so a user
 * sent there could do everything the page offers and come back to the same
 * empty card. BOTH settings links here go there — the cold-start action and
 * the "Update" link under the benchmark line, which edits the same field.
 * Pinned by `racePredictionsDestination.test.ts`, which resolves the route
 * through App.tsx rather than trusting this sentence.
 */

const ROWS: { key: RaceDistanceKey; label: string; km: number }[] = [
  { key: "5k", label: "5K", km: 5 },
  { key: "10k", label: "10K", km: 10 },
  { key: "half", label: "Half", km: 21.0975 },
  { key: "marathon", label: "Marathon", km: 42.195 },
];

/** How the benchmark was set. A derived one shown here is a race or time
 *  trial: one from a tempo stores no race result (Pgm8 R1), so the line
 *  reads "Based on your current fitness level" instead. */
const SOURCE_LABEL: Record<string, string> = {
  derived: "from a race or time trial you ran",
  manual: "set by you",
  race: "from a race result",
  estimate: "estimated",
};

export default function RacePredictionsCard({
  recentWeeklyKm = null,
}: {
  recentWeeklyKm?: number | null;
} = {}) {
  const { profile } = useAuth();
  const { isPro } = useSubscription();
  const unit = useDistanceUnit();
  const [strategyOpen, setStrategyOpen] = useState(false);
  const fitness = profile?.runFitness ?? null;
  const times = predictedRaceTimesFromFitness(fitness);
  const durability = marathonDurabilityRange(fitness, recentWeeklyKm);

  if (!times) {
    return (
      <div className="p-4 rounded-2xl bg-card surface-flat mt-2">
        <EmptyState
          compact
          icon={Timer}
          accent={dataColour("running")}
          headline="Race predictions appear after a race or tempo"
          sub="Run a race, time trial or tempo outdoors and Tropos estimates your fitness from it, or set a recent race time yourself."
          action={{
            label: "Set a race time",
            href: "/settings/run-plan",
            variant: "sport-tinted",
          }}
        />
      </div>
    );
  }

  const benchmark = fitness?.benchmark ?? null;
  const sourceLabel = fitness?.source ? SOURCE_LABEL[fitness.source] : null;
  const goalDist = profile?.raceGoal?.distance;
  const goalDistance: RaceDistanceKey =
    goalDist && ROAD_KEYS.has(goalDist)
      ? (goalDist as RaceDistanceKey)
      : "half";
  // The pacing sheet opens on a predicted time, so a free account's opens on
  // the one it can see.
  const strategyDistance = isPredictionOpen(goalDistance, isPro)
    ? goalDistance
    : FREE_PREDICTION;
  const openRows = ROWS.filter(({ key }) => isPredictionOpen(key, isPro));
  const lockedRows = ROWS.filter(({ key }) => !isPredictionOpen(key, isPro));

  return (
    <div className="p-4 rounded-2xl bg-card surface-flat mt-2">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Timer className="size-4 shrink-0 text-running" aria-hidden="true" />
          <h3 className="text-base font-bold text-foreground">
            Race predictions
          </h3>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            haptic("light");
            setStrategyOpen(true);
          }}
          className="min-h-[44px] -my-2 -mr-2 text-running-strong shrink-0"
        >
          Splits &amp; fuelling
        </Button>
      </div>

      {/* A line each, the distance on the left and its time on the right,
          as Pace by run type has them: four grey boxes in a white card were
          the heaviest thing on the page, and the Half's stood half empty
          beside the Marathon's. */}
      <dl
        className={cn(
          lockedRows.length > 0 &&
            "row-divider [--row-start:0px] [--row-end:0px]"
        )}
      >
        {openRows.map(({ key, label, km }) => (
          <div
            key={key}
            className="row-divider flex flex-wrap items-baseline justify-between gap-x-3 py-2.5 first:pt-0 [--row-start:0px] [--row-end:0px]"
          >
            <dt className="min-w-0 text-sm font-semibold text-foreground">
              {label}
              {key === "marathon" && durability && (
                <span className="block text-xs font-normal text-muted-foreground">
                  Durability range: {finishTimeLabel(durability.fastS)} to{" "}
                  {finishTimeLabel(durability.slowS)}
                </span>
              )}
            </dt>
            <dd className="ml-auto text-right">
              <span className="block text-h3 font-bold font-figure text-foreground">
                {finishTimeLabel(times[key])}
              </span>
              <span className="block text-xs font-mono tabular-nums text-muted-foreground">
                {paceMinSec(Math.round(times[key] / km), unit)}{" "}
                {paceUnitLabel(unit)}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      {lockedRows.length > 0 && (
        <LockedTimes labels={lockedRows.map(({ label }) => label)} />
      )}

      <p className="text-xs text-muted-foreground mt-3">
        {benchmark ? (
          <>
            Based on{" "}
            <span className="font-mono tabular-nums">
              {distanceLabel(benchmark.distanceM, unit)}
            </span>{" "}
            in{" "}
            <span className="font-mono tabular-nums">
              {finishTimeLabel(benchmark.timeS)}
            </span>
            {sourceLabel ? `, ${sourceLabel}` : ""}.{" "}
          </>
        ) : (
          <>Based on your current fitness level. </>
        )}
        {/* inline-block + negative-margin padding: keeps the footnote rhythm
            while clearing the 44px touch floor for the only tap target.
            The extra width is on the left only: padding on the right
            reached past the line's end when "Update" ended a line. */}
        <Link
          to="/settings/run-plan"
          className="underline underline-offset-2 text-running-strong inline-block py-3 pl-3 -my-3 -ml-3"
        >
          Update
        </Link>
      </p>
      {/* Range carve-out (Hist5c): predictions are a today-snapshot. */}
      <p className="text-xs text-muted-foreground mt-1">As of today.</p>

      {strategyOpen && (
        <Suspense fallback={null}>
          <RaceStrategySheet
            open
            onClose={() => setStrategyOpen(false)}
            initialDistance={strategyDistance}
            initialTargetTimeS={times[strategyDistance]}
          />
        </Suspense>
      )}
    </div>
  );
}

/** The distances Pro predicts, named and locked: one way to the offer, so the
 *  whole block answers a tap wherever it lands. It holds no time, blurred or
 *  otherwise. */
function LockedTimes({ labels }: { labels: readonly string[] }) {
  const proLabel = useProCtaLabel();
  return (
    <Link
      to={RACE_TIMES_UPGRADE_PATH}
      onClick={() => {
        haptic("light");
        track("paywall_cta_clicked", { source: "race_times" });
      }}
      className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="block">
        {labels.map((label) => (
          <span
            key={label}
            className="row-divider flex flex-wrap items-center justify-between gap-x-3 py-2.5 [--row-start:0px] [--row-end:0px]"
          >
            <span className="text-sm font-semibold text-foreground">
              {label}
            </span>{" "}
            <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <Lock aria-hidden="true" className="size-3.5" />
              Pro
            </span>{" "}
          </span>
        ))}
      </span>
      <span
        className={buttonClasses({
          variant: "secondary",
          fullWidth: true,
          className: "mt-1",
        })}
      >
        {canSellInThisBuild() ? proLabel : "See Pro"}
      </span>
    </Link>
  );
}
