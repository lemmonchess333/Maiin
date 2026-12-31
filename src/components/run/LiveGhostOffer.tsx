import { Timer } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Toggle } from "@/components/ui/Toggle";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { distanceLabel } from "@/lib/runLabels";
import { formatClock } from "@/utils/formatters";
import { routeSeconds, type GhostChoice } from "@/lib/runGhost";
import type { NearbyRouteGhost } from "@/lib/liveGhost";
import {
  raceGhostSeconds,
  raceRunYear,
  type RaceGhostOffer,
} from "@/lib/raceGhost";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

interface LiveGhostOfferProps {
  routes: NearbyRouteGhost[];
  selectedIndex: number;
  onSelectRoute: (index: number) => void;
  activeRoute: NearbyRouteGhost | null;
  /** Run32 step 3: past edition(s) of today's catalogue goal race, compared
   *  by distance splits rather than GPS position. */
  raceOffer?: RaceGhostOffer | null;
  racing: boolean;
  onRacingChange: (on: boolean) => void;
  choice: GhostChoice;
  onChoiceChange: (choice: GhostChoice) => void;
  canChoose: boolean;
}

/**
 * Calm pre-Start ghost offer (Run32 steps 2 and 3): shown outdoors when
 * standing at the start of a repeated route (2+ runs), arriving from "Run this
 * route again", or starting a catalogue race you have run before. Lets the
 * runner toggle racing on/off and switch between "Your best" and "Last time"
 * when those are different runs.
 */
export default function LiveGhostOffer({
  routes,
  selectedIndex,
  onSelectRoute,
  activeRoute,
  raceOffer = null,
  racing,
  onRacingChange,
  choice,
  onChoiceChange,
  canChoose,
}: LiveGhostOfferProps) {
  const unit = useDistanceUnit();

  if (!raceOffer && !activeRoute) return null;

  let heading: string;
  let targetDistance: number;
  let targetSeconds: number;
  let detailSuffix: string;
  let bestLabel: string;
  let lastLabel: string;

  if (raceOffer) {
    const targetRun = choice === "last" ? raceOffer.last : raceOffer.best;
    const isSingle = raceOffer.times === 1;
    const raceTitle = raceOffer.raceName || "this race";
    const year = raceRunYear(targetRun);
    heading = isSingle
      ? `Race your ${year} ${raceOffer.raceName || "run"}`
      : choice === "last"
        ? `Race last ${raceTitle}`
        : `Race your best ${raceTitle}`;
    targetDistance = targetRun.distance;
    targetSeconds = raceGhostSeconds(targetRun);
    detailSuffix = "by distance splits";
    bestLabel = `Your best (${formatClock(raceGhostSeconds(raceOffer.best))})`;
    lastLabel = `${raceRunYear(raceOffer.last)} (${formatClock(raceGhostSeconds(raceOffer.last))})`;
  } else {
    const route = activeRoute!;
    const targetRun = choice === "last" ? route.last : route.best;
    const isSingleRun = route.times === 1;
    heading =
      isSingleRun || choice === "last" ? "Race last time" : "Race your best";
    targetDistance = route.distance;
    targetSeconds = routeSeconds(targetRun);
    detailSuffix =
      route.times === 1
        ? "1 run on this route"
        : `${route.times} runs on this route`;
    bestLabel = `Your best (${formatClock(routeSeconds(route.best))})`;
    lastLabel = `Last time (${formatClock(routeSeconds(route.last))})`;
  }

  return (
    <Card
      size="compact"
      tone={racing ? "tinted" : "flat"}
      role="region"
      aria-label={raceOffer ? "Race ghost" : "Route ghost"}
      className={cn(
        "space-y-3 transition-colors",
        racing
          ? "border border-transparent bg-running/8 dark:border-running/35"
          : "border border-transparent"
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5">
            <Timer
              className="size-4 shrink-0 text-running-strong"
              aria-hidden="true"
            />
            <span className="text-sm font-semibold text-foreground">
              {heading}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">
              {distanceLabel(targetDistance, unit)}
            </span>
            {" · "}
            <span className="font-mono tabular-nums">
              {formatClock(targetSeconds)}
            </span>
            {" · "}
            <span className={raceOffer ? undefined : "font-mono tabular-nums"}>
              {detailSuffix}
            </span>
          </p>
        </div>
        <Toggle
          checked={racing}
          onChange={() => {
            haptic("light");
            onRacingChange(!racing);
          }}
          label={heading}
        />
      </div>

      {racing && canChoose && (
        <SegmentedControl
          ariaLabel="Race against"
          size="sm"
          value={choice}
          onChange={(next) => {
            haptic("light");
            onChoiceChange(next);
          }}
          options={[
            { value: "best", label: bestLabel },
            { value: "last", label: lastLabel },
          ]}
        />
      )}

      {!raceOffer && routes.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {routes.map((route, idx) => {
            const active = idx === selectedIndex;
            return (
              <Button
                key={route.id}
                variant={active ? "secondary" : "ghost"}
                aria-pressed={active}
                onClick={() => {
                  haptic("light");
                  onSelectRoute(idx);
                }}
                className={cn(
                  "px-3 text-xs",
                  active
                    ? "bg-segment-selected font-semibold text-segment-selected-foreground hover:bg-segment-selected"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="font-mono tabular-nums">
                  {distanceLabel(route.distance, unit)}
                </span>{" "}
                ({route.times})
              </Button>
            );
          })}
        </div>
      )}
    </Card>
  );
}
