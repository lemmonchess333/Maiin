import { Card } from "@/components/ui/Card";
import PlanShapeChart from "@/components/program/PlanShapeChart";
import { usePlanShape } from "@/features/program/usePlanShape";
import type { ProgramState } from "@/features/program/programTypes";
import type { UserProfile } from "@/lib/auth";
import type { DistanceUnit } from "@/lib/distanceUnits";

/**
 * A race plan's season on setup's plan reveal (DS12 call 3): the plan's
 * weeks to its race, the lifting and the running each, the phases and the
 * lighter weeks, drawn by Your plan's own chart from the plan setup has
 * built and not yet saved. The weeks are worked out after the first paint
 * (`usePlanShape`), and the chart holds its place until then. Loaded on
 * its own: only a race plan draws it.
 */
export default function RevealSeason({
  profile,
  programState,
  today,
  unit,
  prediction,
}: {
  /** The profile the plan will save with (`profileUpdates`). */
  profile: UserProfile;
  programState: ProgramState;
  /** Local "YYYY-MM-DD". */
  today: string;
  unit: DistanceUnit;
  /** A recent race's implied time, as today's fitness; null with none. */
  prediction: string | null;
}) {
  const view = usePlanShape({
    profile,
    programState,
    recentLayoff: "none",
    recentRuns: null,
    today,
  });
  if (!view.outline) return null;
  return (
    <section aria-label="Your season" className="space-y-2">
      <Card size="compact" tone="flat">
        <PlanShapeChart
          outline={view.outline}
          shape={view.shape}
          unit={unit}
          /* The lighter weeks are said once, on the lifting card. */
          rule={null}
        />
      </Card>
      {prediction && <p className="text-sm">{prediction}</p>}
    </section>
  );
}
