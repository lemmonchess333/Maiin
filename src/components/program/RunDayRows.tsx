import { useState, type ReactNode } from "react";
import {
  ArrowLeftRight,
  CalendarDays,
  Check,
  Flag,
  RotateCcw,
  SkipForward,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import { SettingsRow } from "@/components/settings/SettingsList";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { SelectOver } from "@/components/ui/Select";
import {
  RAN_ALL_OPTIONS,
  RAN_ALL_QUESTION,
} from "@/features/program/ranAllOfIt";
import { runCalled } from "@/lib/crowdedWeek";
import { parseLocalDate } from "@/lib/dateHelpers";
import { runTemplateName } from "@/lib/runLabels";
import { swapsPlannedRun, type MoveWarning } from "@/lib/runReschedule";
import { cn } from "@/lib/utils";
import { formatWeekday } from "@/utils/formatters";
import type { RunDay } from "./useRunDay";

/** What a swap trades off, in the picker's few words. */
const SWAP_WARNING: Record<MoveWarning, string> = {
  clashes_lift: "Puts a hard run on a lift day.",
  beside_hard: "Puts two hard runs on days in a row.",
};

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/**
 * What can be done to a planned run, a row each, inside a `SettingsGroup`:
 * the run's own page and Home's day sheet draw the same ones. A row that
 * opens under itself has a chevron, and one that acts at once has none.
 * Which rows a run has is `useRunDay`'s to say.
 */
export default function RunDayRows({
  day,
  restoreElsewhere = false,
}: {
  day: RunDay;
  /** The page's card offers "Restore to plan" itself. */
  restoreElsewhere?: boolean;
}) {
  const { act, commands, id, open, pending, runDay } = day;
  const [moving, setMoving] = useState(false);
  // Mark as done, on a run-walk session, asks how it went first.
  const [askingRanAll, setAskingRanAll] = useState(false);
  if (!runDay) return null;

  const canMove = open && !day.isRace && !day.carried;
  const canSwap = open && !day.isRace;
  return (
    <>
      {canMove && (
        <>
          <SettingsRow
            icon={CalendarDays}
            label="Move to another day"
            onClick={() => setMoving((v) => !v)}
            expanded={moving}
            divider={!moving}
            disabled={pending}
          />
          <Panel open={moving}>{() => <MoveChoices day={day} />}</Panel>
        </>
      )}
      {open && day.carried && runDay.id && (
        <SettingsRow
          icon={Undo2}
          label={
            day.carried.inPlaceOf
              ? `Put Monday’s ${runCalled(day.carried.inPlaceOf)} back`
              : "Take it off Monday"
          }
          description="This is Sunday’s long run. It can only be done on Monday."
          chevron={false}
          disabled={pending}
          onClick={() => void act(() => commands.undoCarriedRun(runDay.id!))}
        />
      )}
      {day.repeatLast && (
        <SettingsRow
          icon={RotateCcw}
          label={day.repeatLast.label}
          description={day.repeatLast.note}
          chevron={false}
          disabled={pending}
          onClick={() =>
            commands.overrideRunDay(id, day.repeatLast!.templateId)
          }
        />
      )}
      {canSwap && <SwapRow day={day} />}
      {day.canMark && (
        <>
          <SettingsRow
            icon={Check}
            label={
              day.pairWith?.date
                ? `Count ${formatWeekday(parseLocalDate(day.pairWith.date))}’s run for this`
                : "Mark as done"
            }
            description={
              day.extraToday
                ? `An extra run is logged for this date. Mark this ${
                    day.run.status === "skipped" ? "skipped" : "planned"
                  } slot as done?`
                : undefined
            }
            {...(day.markAsksRanAll
              ? { expanded: askingRanAll, divider: !askingRanAll }
              : { chevron: false })}
            disabled={pending}
            onClick={() => {
              if (day.markAsksRanAll) {
                setAskingRanAll((asking) => !asking);
                return;
              }
              void act(async () => {
                if (!runDay.id) return;
                // Eng2 call 2: the pairing the person chose, or a mark.
                await (day.pairWith
                  ? commands.markManualComplete(runDay.id, {
                      savedRunId: day.pairWith.id,
                    })
                  : commands.markManualComplete(runDay.id));
              });
            }}
          />
          {/* The run-walk ladder counts a mark by its answer
              (`countsForLadder`), so each answer is the mark. */}
          {day.markAsksRanAll && (
            <Panel open={askingRanAll}>
              {() => (
                <div role="group" aria-label={RAN_ALL_QUESTION}>
                  <p className="text-sm font-semibold text-foreground">
                    {RAN_ALL_QUESTION}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {RAN_ALL_OPTIONS.map((option) => (
                      <Button
                        key={option.value}
                        variant="secondary"
                        className="max-w-full flex-1 whitespace-nowrap"
                        disabled={pending}
                        onClick={() =>
                          void act(async () => {
                            if (!runDay.id) return;
                            await commands.markManualComplete(runDay.id, {
                              ranAll: option.value,
                            });
                          })
                        }
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </Panel>
          )}
        </>
      )}
      {/* Run8 PR1d: a race has two ways not to be run, in race-day words.
          Both are a skip to the plan. There is no "Finished" here: only a
          saved race completes one (Q1 P4, Q2 P21). */}
      {open &&
        (day.isRace
          ? [
              { icon: Flag, label: "DNF: started but didn’t finish" },
              { icon: SkipForward, label: "DNS: didn’t start" },
            ]
          : [{ icon: SkipForward, label: "Skip this run" }]
        ).map(({ icon, label }) => (
          <SettingsRow
            key={label}
            icon={icon}
            label={label}
            chevron={false}
            disabled={pending}
            onClick={() => void act(() => commands.skipRunDay(id))}
          />
        ))}
      {day.canRestore && !restoreElsewhere && (
        <SettingsRow
          icon={RotateCcw}
          label="Restore to plan"
          chevron={false}
          disabled={pending}
          onClick={() => void act(() => commands.restoreRunDay(id))}
        />
      )}
    </>
  );
}

/** What a row opens under itself. Its line is the group's, once open. */
function Panel({
  open,
  children,
}: {
  open: boolean;
  children: () => ReactNode;
}) {
  return (
    <li className={cn(open && "row-divider [--row-start:16px]")}>
      <Collapse open={open} className="px-[16px] pb-4">
        {children}
      </Collapse>
    </li>
  );
}

/** Swap the day's session for another, for this day only. */
function SwapRow({ day }: { day: RunDay }) {
  const { id, pending, runDay, unit, swapTemplates, commands } = day;
  const label = "Swap for another run";
  return (
    <SettingsRow
      icon={ArrowLeftRight}
      label={label}
      description="Changes this day only."
      chevron
      expanded={false}
    >
      <SelectOver
        aria-label={label}
        value={runDay!.userOverride || runDay!.templateId}
        disabled={pending}
        onChange={(event) => commands.overrideRunDay(id, event.target.value)}
      >
        {swapTemplates.map((t) => (
          <option key={t.id} value={t.id}>
            {runTemplateName(t.name, unit)} ({t.type})
          </option>
        ))}
      </SelectOver>
    </SettingsRow>
  );
}

/**
 * RUN-RESCHEDULE-01: where the run can go in its week. A free day by its
 * letter, a day with a run of its own as a swap in words, and Sunday's long
 * run to tomorrow (D4). A day that costs something (a hard run onto a lift
 * day, or beside another hard run) is flagged and still open to choose.
 */
function MoveChoices({ day }: { day: RunDay }) {
  const { act, commands, id, moveOptions, pending, swaps, tomorrow } = day;
  const free = moveOptions.some(
    (option) => option.available && !swapsPlannedRun(option)
  );
  return (
    <div className="space-y-2">
      {tomorrow && (
        <div className="space-y-1">
          <Button
            variant="secondary"
            fullWidth
            disabled={pending}
            onClick={() =>
              void act(() => commands.carryRunToMonday(tomorrow.run.id!))
            }
          >
            Tomorrow
          </Button>
          {day.mondayRuns && (
            <p className="text-xs text-muted-foreground">
              Monday’s own run comes out, and next week’s other runs are
              lighter.
            </p>
          )}
          {day.mondayLift && (
            <p className="text-xs text-muted-foreground">{day.mondayLift}</p>
          )}
        </div>
      )}
      {free && (
        <div
          className="grid grid-cols-7 gap-1.5"
          role="group"
          aria-label="Move to which day"
        >
          {moveOptions.map((option) => {
            // A swap is offered below, in words.
            const open = option.available && !swapsPlannedRun(option);
            const warned = open && option.warning;
            const name = DAYS[option.dayIndex];
            return (
              <Button
                key={option.dayIndex}
                variant="secondary"
                aria-label={`${name}${!open ? ", unavailable" : warned ? ", has a trade-off" : ""}`}
                disabled={!open || pending}
                onClick={() =>
                  void act(() => commands.moveRunDay(id, option.dayIndex))
                }
                className={cn(
                  "min-w-0 flex-col gap-0.5 rounded-lg px-0 text-xs font-bold",
                  warned && "ring-1 ring-inset ring-warning"
                )}
              >
                <span>{name[0]}</span>
                {warned && (
                  <TriangleAlert
                    className="size-3 text-warning"
                    aria-hidden="true"
                  />
                )}
              </Button>
            );
          })}
        </div>
      )}
      {swaps.map((option) => (
        <div key={option.dayIndex} className="space-y-1">
          <Button
            variant="secondary"
            fullWidth
            disabled={pending}
            leftIcon={<ArrowLeftRight className="size-4" />}
            onClick={() =>
              void act(() => commands.moveRunDay(id, option.dayIndex))
            }
          >
            Swap with {formatWeekday(parseLocalDate(option.date))}’s{" "}
            {runCalled(option.swapWith!)}
          </Button>
          {option.warning && (
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <TriangleAlert
                className="mt-0.5 size-3 shrink-0 text-warning-strong"
                aria-hidden="true"
              />
              {SWAP_WARNING[option.warning]}
            </p>
          )}
        </div>
      ))}
      {!tomorrow && !moveOptions.some((option) => option.available) && (
        <p className="text-sm text-muted-foreground">
          No day left this week can take it.
        </p>
      )}
    </div>
  );
}
