import { useMemo } from "react";
import LongRunNotice from "@/components/program/LongRunNotice";
import { SettingsGroup } from "@/components/settings/SettingsList";
import { prescriptivePaceTableFromFitness } from "@/lib/runPaces";
import { raceTargetFromProfile, resolveRaceEnrichment } from "@/lib/racePace";
import { plannedSessionSegments } from "@/lib/runPlanMetadata";
import { runSessionPlan } from "@/lib/runSessionPlan";
import RunDayRows from "./RunDayRows";
import RunSessionCard from "./RunSessionCard";
import RunSessionPlan from "./RunSessionPlan";
import { hasRunDayRows, useRunDay, type RunDayInput } from "./useRunDay";

/**
 * A run's own page, under its header (owner, 25 December 2026): the
 * run on its photograph with Start, the session in its parts, and what can
 * be changed about it. Home's day sheet (`DayActionContent`) draws the same
 * day (`useRunDay`) and the same rows, without the photograph Home has just
 * shown and with the day's lift beside it.
 */
export default function RunSessionContent(props: RunDayInput) {
  const { profile, programState } = props;
  const day = useRunDay(props);
  const { template, unit, byFeel, pace } = day;
  const [heartRate = null] = day.heartRate(true);
  const parts = useMemo(
    () =>
      template &&
      runSessionPlan(
        plannedSessionSegments(
          template,
          unit,
          prescriptivePaceTableFromFitness(profile?.runFitness),
          resolveRaceEnrichment(
            profile?.runMode ?? "freeform",
            raceTargetFromProfile(profile),
            programState?.runPlan
          )
        ),
        {
          type: template.type,
          estimatedMinutes: template.estimatedDuration,
          unit,
          pace,
          heartRate,
          byFeel,
        }
      ),
    [template, unit, profile, programState?.runPlan, pace, heartRate, byFeel]
  );
  const restoreOnCard = day.canRestore && !day.status?.done;

  return (
    <>
      {/* D4: Monday's page offers Sunday's long run over the run it would
          take the place of, and Sunday's the way back from tomorrow. */}
      {day.isToday && (day.moved || day.longRunOffer?.when === "today") && (
        <LongRunNotice
          offer={day.longRunOffer}
          moved={day.moved}
          liftLine={day.mondayLift}
          unit={unit}
          onCarry={(id) => day.act(() => day.commands.carryRunToMonday(id))}
          onUndo={(id) => day.act(() => day.commands.undoCarriedRun(id))}
        />
      )}
      {day.runDay ? (
        <>
          <RunSessionCard
            day={day}
            profile={profile}
            programState={programState}
          />
          <RunSessionPlan day={day} parts={parts} />
          {hasRunDayRows(day, restoreOnCard) && (
            <SettingsGroup title="This run">
              <RunDayRows day={day} restoreElsewhere={restoreOnCard} />
            </SettingsGroup>
          )}
          {day.open && day.isRace && (
            <p className="text-sm text-muted-foreground">
              {day.goalDay} keeps its template.
            </p>
          )}
        </>
      ) : (
        !day.moved && (
          <p className="py-4 text-center text-sm text-muted-foreground">
            No run scheduled for this day.
          </p>
        )
      )}
    </>
  );
}
