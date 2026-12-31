import { useMemo } from "react";
import { SlidersHorizontal } from "lucide-react";
import { RunIcon } from "@/components/icons/TroposIcons";
import { Card } from "@/components/ui/Card";
import SectionLabel from "@/components/ui/SectionLabel";
import type { UserProfile } from "@/lib/auth";
import type { DatedRun, LayoffClass } from "@/features/program/layoffDetection";
import type { ProgramState } from "@/features/program/programTypes";
import {
  ROLLING_GOAL_NAMES,
  type RollingGoal,
} from "@/features/program/rollingPlan";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { resolveRunCoverPhoto } from "@/lib/planPhotos";
import PlanCardRow from "./PlanCardRow";
import { planRunDaysLine } from "@/lib/planRunDaysLine";
import { rollingPlanLine } from "@/features/program/keepFitHold";
import { keepFitQuestion } from "@/features/program/keepFitQuestion";
import KeepFitHeld from "./KeepFitHeld";
import RollingWeeksAhead from "./RollingWeeksAhead";

/**
 * A plan with no race date on Train's Run tab (Run24 (3), deep dive D7),
 * opening on the chosen goal's editorial photograph just as `RaceCockpitCard`
 * opens on its race cover: the goal, what its weeks hold in a line, and the
 * weeks ahead (`RollingWeeksAhead`), and the way to change this one. A
 * regular runner's Keep fit asks here, once they have held its top week for
 * a month, whether to build (B7).
 */
export default function RollingPlanCard({
  goal,
  profile,
  programState,
  recentLayoff,
  recentRuns,
  monthRuns,
  today,
  onAdjustWeek,
}: {
  goal: RollingGoal;
  profile: UserProfile;
  programState: ProgramState | null;
  recentLayoff: LayoffClass;
  recentRuns?: readonly DatedRun[] | null;
  /** Every run of the last 30 days, or null until they are read. */
  monthRuns?: readonly DatedRun[] | null;
  /** Local "YYYY-MM-DD". */
  today: string;
  /** Opens Adjust this week, as the race card's row does (D1). */
  onAdjustWeek: () => void;
}) {
  const runDaysLine = useMemo(
    () =>
      planRunDaysLine({
        profile,
        programState,
        recentLayoff,
        recentRuns,
        today,
      }),
    [profile, programState, recentLayoff, recentRuns, today]
  );
  const question = useMemo(
    () =>
      keepFitQuestion({
        goal,
        profile,
        programState,
        runs: monthRuns,
        recentLayoff,
        today,
      }),
    [goal, profile, programState, monthRuns, recentLayoff, today]
  );
  const unit = resolveDistanceUnit(profile.preferredDistanceUnit);
  const cover = resolveRunCoverPhoto({ rollingGoal: goal });
  return (
    <Card
      as="section"
      tone="flat"
      aria-label="Run plan"
      className="overflow-hidden space-y-3"
    >
      <div className="relative isolate -mx-4 -mt-4 flex min-h-[96px] flex-col justify-end gap-0.5 px-4 pb-3 pt-6 text-stage-foreground">
        <img
          src={cover.src}
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          className="absolute inset-0 -z-10 size-full object-cover"
          style={{ objectPosition: cover.focus }}
        />
        <span aria-hidden="true" className="race-band-scrim -z-10" />
        <SectionLabel
          as="span"
          className="inline-flex items-center gap-1.5 font-bold text-stage-foreground/85"
        >
          <RunIcon className="size-3.5" aria-hidden="true" />
          Ongoing plan
        </SectionLabel>
        <h3 className="text-h3 font-bold text-stage-foreground">
          {ROLLING_GOAL_NAMES[goal]}
        </h3>
      </div>
      <p className="text-sm text-muted-foreground">
        {rollingPlanLine(goal, profile.runningBaseline, unit)}
      </p>
      {runDaysLine && (
        <p className="text-sm text-muted-foreground">{runDaysLine}</p>
      )}
      {question && monthRuns && programState && (
        <KeepFitHeld
          question={question}
          runs={monthRuns}
          profile={profile}
          programState={programState}
          recentLayoff={recentLayoff}
          today={today}
        />
      )}
      <RollingWeeksAhead
        profile={profile}
        programState={programState}
        recentLayoff={recentLayoff}
        recentRuns={recentRuns}
        today={today}
      />
      <div className="-mx-4">
        <PlanCardRow
          icon={SlidersHorizontal}
          label="Adjust this week"
          onClick={onAdjustWeek}
        />
      </div>
    </Card>
  );
}
