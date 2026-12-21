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
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

interface LiveGhostOfferProps {
  routes: NearbyRouteGhost[];
  selectedIndex: number;
  onSelectRoute: (index: number) => void;
  activeRoute: NearbyRouteGhost;
  racing: boolean;
  onRacingChange: (on: boolean) => void;
  choice: GhostChoice;
  onChoiceChange: (choice: GhostChoice) => void;
  canChoose: boolean;
}

/**
 * Calm pre-Start ghost offer (Run32 step 2): shown outdoors when standing at
 * the start of a repeated route (2+ runs) or arriving from "Run this route
 * again". Lets the runner toggle "Race your best" on/off and switch to
 * "Last time" when those are different runs.
 */
export default function LiveGhostOffer({
  routes,
  selectedIndex,
  onSelectRoute,
  activeRoute,
  racing,
  onRacingChange,
  choice,
  onChoiceChange,
  canChoose,
}: LiveGhostOfferProps) {
  const unit = useDistanceUnit();
  const targetRun = choice === "last" ? activeRoute.last : activeRoute.best;
  const isSingleRun = activeRoute.times === 1;
  const heading =
    isSingleRun || choice === "last" ? "Race last time" : "Race your best";

  const runsLabel =
    activeRoute.times === 1
      ? "1 run on this route"
      : `${activeRoute.times} runs on this route`;

  return (
    <Card
      size="compact"
      tone={racing ? "tinted" : "flat"}
      role="region"
      aria-label="Route ghost"
      className={cn(
        "space-y-3 transition-colors",
        racing
          ? "border border-running/35 bg-running/8"
          : "border border-border/50 dark:border-transparent"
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
              {distanceLabel(activeRoute.distance, unit)}
            </span>
            {" · "}
            <span className="font-mono tabular-nums">
              {formatClock(routeSeconds(targetRun))}
            </span>
            {" · "}
            <span className="font-mono tabular-nums">{runsLabel}</span>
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
            {
              value: "best",
              label: `Your best (${formatClock(routeSeconds(activeRoute.best))})`,
            },
            {
              value: "last",
              label: `Last time (${formatClock(routeSeconds(activeRoute.last))})`,
            },
          ]}
        />
      )}

      {routes.length > 1 && (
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
                    ? "bg-segment-selected font-semibold text-foreground"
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
