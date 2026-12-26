/**
 * One day's training to manage, in Home's day sheet (`DayActionSheet`,
 * opened from DayPeekCard's "Manage day"): the run and the lift, why each
 * is in the week, and what can be done to it. Home stays glance-first; the
 * sheet handles the editing.
 *
 * A run's own page (`/program/run/:date`, TrainWk1 call 2) draws the same
 * day from the same hook and the same rows (`RunSessionContent`). This keeps
 * its words and not the page's photograph and parts: it opens over Home,
 * whose hero is that photograph, and holds the lift beside the run.
 *
 * These are the only path to manual completion, a run's skip and a day's
 * restore outside Settings's retake-onboarding flow. What each status allows
 * is `useRunDay`'s. A lift's skip is also on the lift's own page, with
 * SkipConfirmSheet.
 */

import { useMemo } from "react";
import { Check, RotateCcw, SkipForward, TriangleAlert, X } from "lucide-react";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import LiftPurpose from "@/components/program/LiftPurpose";
import LongRunNotice from "@/components/program/LongRunNotice";
import RunPlanPurpose from "@/components/run/RunPlanPurpose";
import {
  SettingsGroup,
  SettingsItem,
  SettingsRow,
} from "@/components/settings/SettingsList";
import { IconButton } from "@/components/ui/IconButton";
import MetaLine from "@/components/ui/MetaLine";
import SectionLabel from "@/components/ui/SectionLabel";
import type { ProgramOutcome } from "@/features/program/programOutcome";
import { parseLocalDate } from "@/lib/dateHelpers";
import { liftDayNameIn } from "@/lib/liftDayLabel";
import { hasHybridInterference } from "@/lib/runProgrammeViewModel";
import type { ResolvedLift } from "@/lib/trainingResolver";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";
import RunDayRows from "./RunDayRows";
import { useRunDay, type RunDayInput } from "./useRunDay";

export interface DayActionContentProps extends RunDayInput {
  skipWorkoutDay: (dayIndex: number) => Promise<ProgramOutcome>;
  /** SESSION-RESTORE-01: a skipped lift day back to `planned`. */
  restoreWorkoutDay: (dayIndex: number) => Promise<ProgramOutcome>;
  /** The day's lift, as Home's week lays it out (`manageLiftOn`): the one
   *  the day card names, so Skip skips the session Home shows there, and a
   *  passed day's skipped lift can be restored there. Absent reads as no
   *  lift. */
  lift?: ResolvedLift;
}

const NO_LIFT: ResolvedLift = {
  index: null,
  workout: null,
  status: "none",
  isTerminal: false,
  isStartable: false,
};

/** Done, with a tick, or what else became of it. */
function Badge({ done, label }: { done: boolean; label: string }) {
  return done ? (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
      <Check className="size-3.5 text-success-strong" aria-hidden="true" />
      {label}
    </span>
  ) : (
    <span className="text-xs font-medium text-muted-foreground">{label}</span>
  );
}

export default function DayActionContent({
  skipWorkoutDay,
  restoreWorkoutDay,
  lift = NO_LIFT,
  ...input
}: DayActionContentProps) {
  const { dateKey, onClose, profile, programState } = input;
  const day = useRunDay(input);
  const { act, pending, runDay, status, template } = day;
  const dayLabel = useMemo(
    () => formatShortWeekdayDayMonth(parseLocalDate(dateKey)),
    [dateKey]
  );
  const hasLift = lift.workout !== null && lift.index !== null;

  return (
    <>
      <div className="flex items-center justify-between">
        <div>
          <SectionLabel>Manage day</SectionLabel>
          <p className="mt-0.5 text-base font-semibold text-foreground">
            {dayLabel}
          </p>
        </div>
        <IconButton
          onClick={onClose}
          aria-label="Close"
          icon={<X />}
          className="-m-1.5 text-muted-foreground"
        />
      </div>

      {!day.moved && !hasLift && !runDay && (
        <p className="py-4 text-center text-sm text-muted-foreground">
          Nothing scheduled for this day.
        </p>
      )}

      {/* A quality run and a lift share this day. The scheduler avoids it
          where it can; where it cannot, one calm line says so. */}
      {hasHybridInterference({ hasLift, runType: template?.type ?? null }) && (
        <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-warning-strong">
          <TriangleAlert
            className="mt-0.5 size-3.5 shrink-0"
            aria-hidden="true"
          />
          A quality run and a lift share this day. If you’re tired, go easier on
          one.
        </p>
      )}

      {/* D4: Monday is offered Sunday's long run here, above the run it would
          take the place of, and Sunday the way back from tomorrow. */}
      {day.isToday && (day.moved || day.longRunOffer?.when === "today") && (
        <LongRunNotice
          offer={day.longRunOffer}
          moved={day.moved}
          liftLine={day.mondayLift}
          unit={day.unit}
          onCarry={(id) => act(() => day.commands.carryRunToMonday(id))}
          onUndo={(id) => act(() => day.commands.undoCarriedRun(id))}
        />
      )}

      {runDay && (
        <section aria-label="Run actions">
          <SettingsGroup>
            <SettingsItem>
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1 basis-40">
                  <div className="flex items-center gap-1.5">
                    <RunIcon
                      className="size-4 shrink-0 text-running"
                      aria-hidden="true"
                    />
                    <SectionLabel>Run</SectionLabel>
                  </div>
                  <p className="mt-0.5 text-h3 font-bold text-foreground text-balance">
                    {day.name}
                  </p>
                  {/* Run21 (2): the session's one feel line. Its shape is
                      "What it is", in "Why this run" below. */}
                  {day.feel && (
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {day.feel}
                    </p>
                  )}
                  <RunPlanPurpose
                    purpose={day.why}
                    template={template}
                    racePace={day.racePace}
                    easyAdvice={day.easyAdvice}
                    run={runDay}
                    runDays={day.runDays}
                  />
                  {day.fuelling && (
                    <p className="mt-1.5 text-xs leading-snug text-muted-foreground">
                      {day.fuelling}
                    </p>
                  )}
                  {/* Facts about the session, so one line of words and not
                      a row of pills. */}
                  <MetaLine
                    size="xs"
                    className="mt-2"
                    items={[
                      ...day.dose,
                      ...(day.pace ? [day.pace] : []),
                      ...day.heartRate(false),
                    ]}
                  />
                </div>
                {status && (
                  <div className="shrink-0 pt-1">
                    <Badge {...status} />
                  </div>
                )}
              </div>
            </SettingsItem>
            <RunDayRows day={day} />
          </SettingsGroup>
          {day.open && day.isRace && (
            <p className="mt-2 px-1 text-micro text-muted-foreground">
              {day.goalDay} keeps its template.
            </p>
          )}
        </section>
      )}

      {hasLift && lift.workout && lift.index !== null && (
        <section aria-label="Lift actions">
          <SettingsGroup>
            <SettingsItem>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <LiftIcon
                      className="size-4 shrink-0 text-lifting"
                      aria-hidden="true"
                    />
                    <SectionLabel>Lift</SectionLabel>
                  </div>
                  <p className="mt-0.5 text-h3 font-bold text-foreground text-balance">
                    {liftDayNameIn(
                      (programState?.workouts ?? []).map((w) => w.dayName),
                      lift.index,
                      lift.workout.dayName
                    ) || "Lift"}
                  </p>
                  <LiftPurpose
                    programme={programState}
                    day={lift.workout}
                    date={dateKey}
                    experience={profile?.experience}
                  />
                </div>
                {(lift.status === "completed" || lift.status === "skipped") && (
                  <div className="shrink-0 pt-1">
                    <Badge
                      done={lift.status === "completed"}
                      label={
                        lift.status === "completed" ? "Completed" : "Skipped"
                      }
                    />
                  </div>
                )}
              </div>
            </SettingsItem>
            {lift.isStartable && (
              <SettingsRow
                icon={SkipForward}
                label="Skip this lift"
                chevron={false}
                disabled={pending}
                onClick={() => void act(() => skipWorkoutDay(lift.index!))}
              />
            )}
            {/* SESSION-RESTORE-01: only a day genuinely skipped, not done;
                the writer does nothing otherwise. */}
            {lift.status === "skipped" && (
              <SettingsRow
                icon={RotateCcw}
                label="Restore to plan"
                chevron={false}
                disabled={pending}
                onClick={() => void act(() => restoreWorkoutDay(lift.index!))}
              />
            )}
          </SettingsGroup>
        </section>
      )}
    </>
  );
}
