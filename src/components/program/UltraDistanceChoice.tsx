import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type {
  RaceDistance,
  UltraRaceDistance,
} from "@/features/program/programTypes";
import {
  getRaceMinWeeks,
  isUltraDistance,
} from "@/features/program/runPlanTiming";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { raceLengthLabel } from "@/lib/runLabels";

/** The ultras, by the names a race lists them under. */
const ULTRA_OPTIONS: { value: UltraRaceDistance; label: string }[] = [
  { value: "50k", label: "50K" },
  { value: "50mi", label: "50 mi" },
  { value: "100k", label: "100K" },
];

/**
 * Run26 (2): the ultras, under the road races in setup and the run-plan
 * editor: one row, none chosen while the race is a road one, and the chosen
 * one's length under it as the road races' cards give theirs. 100 miles is
 * named as not offered, since a runner choosing an ultra looks for it.
 */
export default function UltraDistanceChoice({
  distance,
  onChange,
  unit,
  labelClassName = "text-sm",
}: {
  distance: RaceDistance;
  onChange: (next: UltraRaceDistance) => void;
  /** The reader's unit, for the chosen race's length. */
  unit: DistanceUnit;
  labelClassName?: string;
}) {
  const chosen = isUltraDistance(distance) ? distance : null;
  return (
    <div className="space-y-2">
      <p className={labelClassName}>Ultra</p>
      <SegmentedControl<UltraRaceDistance>
        ariaLabel="Ultra distance"
        value={chosen}
        onChange={onChange}
        options={ULTRA_OPTIONS}
      />
      <p className="text-xs text-muted-foreground text-pretty">
        {chosen
          ? `${raceLengthLabel(chosen, unit)} · ${getRaceMinWeeks(chosen)}+ weeks. No 100-mile plan yet.`
          : "No 100-mile plan yet."}
      </p>
    </div>
  );
}
