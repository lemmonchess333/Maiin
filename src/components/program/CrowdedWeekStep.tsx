/**
 * "My week is crowded" on the Adjust this week sheet (D1): how many runs
 * fit, then the week with the rest marked "Not this week". Which runs stay
 * is `planCrowdedWeek`'s; this draws its answer and hands it back to save.
 *
 * It used to re-plan the race from today, which gave back the same week in
 * 2,578 of 2,592 weeks tried and said "Plan realigned".
 */
import { useState } from "react";
import { CalendarMinus } from "lucide-react";
import Button from "@/components/ui/Button";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import {
  crowdedWeekChoices,
  crowdedWeekLine,
  crowdedWeekMove,
  planCrowdedWeek,
  type CrowdedRun,
  type CrowdedWeek,
  type CrowdedWeekContext,
} from "@/lib/crowdedWeek";
import { parseLocalDate } from "@/lib/dateHelpers";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { runTemplateName } from "@/lib/runLabels";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import { cn } from "@/lib/utils";
import { formatShortWeekday, formatWeekday } from "@/utils/formatters";

const dayName = (run: { date: string }) =>
  formatWeekday(parseLocalDate(run.date));

export default function CrowdedWeekStep({
  runDays,
  todayKey,
  context,
  weekSchedule,
  unit,
  busy,
  saving,
  onBack,
  onSave,
}: {
  runDays: readonly ScheduledRunDay[];
  /** Local "YYYY-MM-DD". */
  todayKey: string;
  context: CrowdedWeekContext;
  weekSchedule: ScheduleDay[];
  unit: DistanceUnit;
  busy: boolean;
  saving: boolean;
  onBack: () => void;
  onSave: (week: CrowdedWeek) => void;
}) {
  const [keep, setKeep] = useState<number | null>(null);
  // The run days change on screen while the save is on its way; the week
  // being saved is the one that was looked at.
  const [sent, setSent] = useState<{
    choices: number[];
    week: CrowdedWeek;
  } | null>(null);
  const held = saving ? sent : null;
  const choices =
    held?.choices ?? crowdedWeekChoices(runDays, todayKey, context);
  const week =
    held?.week ??
    (keep === null ? null : planCrowdedWeek(runDays, todayKey, keep, context));
  const move =
    week && !held
      ? crowdedWeekMove(runDays, week, weekSchedule, todayKey)
      : null;
  const name = (run: CrowdedRun) => runTemplateName(run.template.name, unit);

  return (
    <>
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <CalendarMinus className="size-4 text-running" aria-hidden="true" />
        How many runs fit this week?
      </div>
      <div className="flex flex-wrap gap-2">
        {choices.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={keep === n}
            disabled={busy}
            onClick={() => setKeep(n)}
            className={cn(
              "min-h-[44px] flex-1 rounded-xl px-4 text-sm font-semibold active:scale-[0.97] transition-transform disabled:opacity-50 disabled:pointer-events-none",
              keep === n
                ? "bg-segment-selected text-segment-selected-foreground"
                : "bg-muted text-foreground chip-edge"
            )}
          >
            {n === 1 ? "1 run" : `${n} runs`}
          </button>
        ))}
      </div>
      {week && (
        <>
          <p aria-live="polite" className="pt-1 text-sm text-foreground">
            {crowdedWeekLine(week)}
          </p>
          {week.easyInPlace && (
            <p className="text-sm text-muted-foreground">
              Your weeks have been crowded for a while, so this one keeps an
              easy run in place of a faster one.
            </p>
          )}
          <ul aria-label="Your runs this week" className="space-y-2">
            {[...week.kept, ...week.out]
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((run) => {
                const out = week.out.includes(run);
                return (
                  <li
                    key={run.id}
                    className="flex flex-wrap items-center gap-x-2 rounded-xl bg-muted px-3 py-2 text-sm chip-edge"
                  >
                    <span className="w-9 shrink-0 text-muted-foreground">
                      {formatShortWeekday(parseLocalDate(run.date))}
                    </span>
                    <span
                      className={cn(
                        // Wide enough for a run's name at the largest text,
                        // where "Not this week" goes under it.
                        "min-w-24 flex-1",
                        out
                          ? "text-muted-foreground"
                          : "font-semibold text-foreground"
                      )}
                    >
                      {name(run)}
                    </span>
                    {out && (
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                        Not this week
                      </span>
                    )}
                  </li>
                );
              })}
          </ul>
          {move && (
            <p className="text-sm text-muted-foreground">
              {`${dayName(move.run)}’s run is the day ${
                move.run.date < move.beside.date ? "before" : "after"
              } your long run. ${dayName({ date: move.to })} is free if you want to move it.`}
            </p>
          )}
          {week.missed.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {week.missed.length === 1
                ? `${dayName(week.missed[0])}’s run wasn’t done, so it comes out too.`
                : "The runs not done earlier this week come out too."}
            </p>
          )}
          <p className="text-micro text-muted-foreground">
            Changes this week only. Next week follows your plan as normal.
          </p>
        </>
      )}
      <div className="flex gap-2 pt-1">
        <Button variant="outline" fullWidth onClick={onBack} disabled={busy}>
          Back
        </Button>
        {week && (
          <Button
            variant="sport"
            fullWidth
            loading={saving}
            aria-label="Save my week"
            disabled={busy}
            onClick={() => {
              setSent({ choices, week });
              onSave(week);
            }}
          >
            Save my week
          </Button>
        )}
      </div>
    </>
  );
}
