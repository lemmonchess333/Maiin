import type { ReactNode } from "react";
import { Compass, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { DistanceUnit } from "@/lib/distanceUnits";
import type { Split } from "@/lib/gps";
import { haptic } from "@/lib/haptic";
import { paceMinSec } from "@/lib/runLabels";
import { cn } from "@/lib/utils";

interface RunRouteMapOverlaysProps {
  /** Active split currently highlighted on the map, or null when showing the full route. */
  selectedSplit: Split | null;
  lapUnit: DistanceUnit;
  unit: DistanceUnit;
  onClearSplit: () => void;
  splitPillTestId: string;
  /** Whether the 3D Flyover button should appear. */
  showFlyover: boolean;
  onOpenFlyover: () => void;
  /** Inset distance from the map edges ("band" clears the negative -inset-x-4 bleed). */
  inset?: "edge" | "band";
  /** Optional sibling controls beside the 3D Flyover button (e.g. Replay on RunDetail). */
  extraRightActions?: ReactNode;
}

export default function RunRouteMapOverlays({
  selectedSplit,
  lapUnit,
  unit,
  onClearSplit,
  splitPillTestId,
  showFlyover,
  onOpenFlyover,
  inset = "edge",
  extraRightActions,
}: RunRouteMapOverlaysProps) {
  const hasRight = Boolean(showFlyover || extraRightActions);
  if (!selectedSplit && !hasRight) return null;

  const horizontalInset = inset === "band" ? "inset-x-6" : "inset-x-3";

  return (
    <div
      className={cn(
        "pointer-events-none absolute bottom-3 z-10 flex flex-wrap-reverse items-end justify-between gap-2",
        horizontalInset
      )}
    >
      {selectedSplit ? (
        <div className="pointer-events-auto">
          <Button
            variant="ghost"
            size="md"
            rightIcon={<X className="size-3.5" aria-hidden="true" />}
            onClick={() => {
              haptic("light");
              onClearSplit();
            }}
            aria-label={`Clear ${lapUnit === "mi" ? "mile" : "km"} ${selectedSplit.km} highlight and show full route`}
            data-testid={splitPillTestId}
            className="rounded-full border border-white/15 bg-black/65 px-3 text-xs font-medium text-white hover:bg-black/80 backdrop-blur-md transparency-reduce:backdrop-blur-none transparency-reduce:bg-black"
          >
            <span className="font-mono tabular-nums">
              {lapUnit === "mi" ? "Mi" : "Km"} {selectedSplit.km}
            </span>
            {Number.isFinite(selectedSplit.paceSeconds) &&
              selectedSplit.paceSeconds > 0 && (
                <>
                  {" · "}
                  <span className="font-mono tabular-nums">
                    {paceMinSec(selectedSplit.paceSeconds, unit)}
                  </span>
                </>
              )}
          </Button>
        </div>
      ) : (
        <span aria-hidden="true" />
      )}
      {hasRight && (
        <div className="pointer-events-auto ml-auto flex flex-wrap items-center justify-end gap-2">
          {showFlyover && (
            <Button
              variant="sport"
              size="md"
              leftIcon={<Compass className="size-4" aria-hidden="true" />}
              onClick={() => {
                haptic("light");
                onOpenFlyover();
              }}
              className="px-3 text-xs elevated-shadow"
            >
              3D Flyover
            </Button>
          )}
          {extraRightActions}
        </div>
      )}
    </div>
  );
}
