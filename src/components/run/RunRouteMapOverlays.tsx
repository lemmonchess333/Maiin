import { Play, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { DistanceUnit } from "@/lib/distanceUnits";
import type { Split } from "@/lib/gps";
import { haptic } from "@/lib/haptic";
import { paceMinSec } from "@/lib/runLabels";
import { cn } from "@/lib/utils";
import MapDisc from "./MapDisc";

interface RunRouteMapOverlaysProps {
  /** Active split currently highlighted on the map, or null when showing the full route. */
  selectedSplit: Split | null;
  lapUnit: DistanceUnit;
  unit: DistanceUnit;
  onClearSplit: () => void;
  splitPillTestId: string;
  /** Whether the disc that plays the 3D flyover should appear. */
  showFlyover: boolean;
  onOpenFlyover: () => void;
  /** Inset distance from the map edges ("band" clears the negative -inset-x-4 bleed). */
  inset?: "edge" | "band";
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
}: RunRouteMapOverlaysProps) {
  if (!selectedSplit && !showFlyover) return null;

  /* 16px in from the map's edges. A band runs a page margin past the
     column each side already, so its inset counts that too. */
  const horizontalInset =
    inset === "band" ? "inset-x-[32px]" : "inset-x-[16px]";

  return (
    <div
      className={cn(
        "pointer-events-none absolute bottom-[16px] z-10 flex flex-wrap-reverse items-end justify-between gap-2",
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
      {/* One disc plays the run back over the ground it covered. It was a
          coral button with its name on it beside a second for Replay, and
          the two of them stood on the bottom of the route. */}
      {showFlyover && (
        <MapDisc
          aria-label="3D flyover"
          size="lg"
          icon={Play}
          iconClassName="translate-x-px fill-running text-running"
          onClick={() => {
            haptic("light");
            onOpenFlyover();
          }}
          className="pointer-events-auto ml-auto"
        />
      )}
    </div>
  );
}
