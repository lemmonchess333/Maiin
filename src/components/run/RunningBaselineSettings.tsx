import { useState } from "react";
import RecentRunningContext from "./RecentRunningContext";
import {
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import {
  isRunningBaseline,
  longestRunKmIsOff,
  type RunningBaseline,
} from "@/features/program/runningBaseline";
import {
  blankRunningStart,
  newBlockLine,
  type FirstWeek,
} from "@/features/program/runningStartDraft";
import type { RacedPlan } from "@/features/program/afterRace";
import type { RunPlan } from "@/features/program/programTypes";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { longRunDistanceLabel } from "@/lib/runLabels";
import {
  LONGEST_RUN_KM_HELP,
  LONGEST_RUN_KM_OFF,
  longestRunKmFromText,
  longestRunKmText,
} from "@/lib/sizingPace";
import Button from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import InlineNumerals from "@/components/ui/InlineNumerals";
import Select from "@/components/ui/Select";
import SectionHeading from "@/components/ui/SectionHeading";

/**
 * The running a plan starts from, race or none, in the run plan editor. A plan set
 * up or changed with no starting point takes one from the runs recorded in
 * their usual training week, and a new race after a block takes that block's
 * (C2). The editor fills either in and says where it is from (`source`), with
 * a way to change it; with none, it asks for the two numbers, and how far the
 * longest run was, which is optional (C1). What it shows is what the save
 * keeps. Someone new to running
 * starts from setup's "New to running" instead (Run20 (5); the starter goal
 * Run9 reopened for them), not from here.
 */
export default function RunningBaselineSettings({
  value,
  onChange,
  week,
  runWalkWeeks = false,
  source = null,
  fromLastBlock = false,
  plan = null,
  programme = null,
  recentStart = null,
  defaultExperience = "building",
}: {
  value: RunningBaseline | null;
  onChange: (value: RunningBaseline | null) => void;
  /** The first whole week of the plan as edited; null where it has none. */
  week: FirstWeek | null;
  /** Its first weeks are a new runner's run and walk ones. */
  runWalkWeeks?: boolean;
  /** Where the editor's own fill was read from, while it is untouched. */
  source?: string | null;
  /** That fill is where the block they are leaving had got to. */
  fromLastBlock?: boolean;
  /** The run plan they are on. */
  plan?: RunPlan | null;
  /** The programme that plan is in: whether its race was run. */
  programme?: RacedPlan | null;
  /** The starting point the recorded runs give, to go back to. */
  recentStart?: RunningBaseline | null;
  defaultExperience?: RunningBaseline["experience"];
}) {
  const today = localDateString();
  const unit = useDistanceUnit();
  /* The distance as it is being typed ("8."), which its kilometres don't
     hold; the stored figure's own once it isn't. */
  const [distanceText, setDistanceText] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const empty = blankRunningStart(defaultExperience, today);
  const edit = (patch: Partial<RunningBaseline>) => {
    // Typing keeps the questions open, so they don't give way to the
    // summary the moment both numbers are valid.
    setEditing(true);
    const { longestRunKm, ...rest } = { ...(value ?? empty), ...patch };
    onChange({
      ...rest,
      // Left out when it is blank: the save takes no undefined.
      ...(longestRunKm === undefined ? {} : { longestRunKm }),
      confirmedAt: today,
      source: "self_reported",
    });
  };
  const valid = isRunningBaseline(value);
  /* A plan some weeks in runs more than it started from: that is the plan,
     not too many run days. */
  const hasGrown =
    !!value &&
    !!week &&
    week.minutes > value.weeklyMinutes &&
    localWeekKey(parseLocalDate(value.confirmedAt)) <
      localWeekKey(parseLocalDate(today));
  const distanceOff = longestRunKmIsOff(value);
  const asking = value !== null && (editing || !valid);
  return (
    <section aria-label="Running starting point" className="space-y-2">
      <div>
        <SectionHeading size="compact">
          Your running starting point
        </SectionHeading>
        <p className="mt-1 text-xs text-muted-foreground">
          Your recent running. The plan climbs from it each week.
        </p>
      </div>
      {value === null ? (
        <Button variant="outline" onClick={() => onChange(empty)}>
          Add starting point
        </Button>
      ) : !asking ? (
        <div className="space-y-2 text-xs text-muted-foreground leading-relaxed">
          <p className="text-sm text-foreground">
            <InlineNumerals>
              {fromLastBlock && week
                ? newBlockLine(week, unit)
                : `Starting from ${
                    value.source === "recorded"
                      ? "your recent running"
                      : "your running"
                  }: about ${value.weeklyMinutes} min a week, longest run ${
                    value.longestRunMinutes
                  } min${
                    value.longestRunKm
                      ? `, ${longRunDistanceLabel(value.longestRunKm, unit)}`
                      : ""
                  }.`}
            </InlineNumerals>
          </p>
          {source && <p>{source}</p>}
          {week && !fromLastBlock && (
            <p>
              {hasGrown ? (
                <InlineNumerals>
                  {`Your plan has built from ${value.weeklyMinutes} to about ${week.minutes} min a week.`}
                </InlineNumerals>
              ) : (
                <>
                  Previewed week: about{" "}
                  <span className="font-mono tabular-nums">{week.minutes}</span>{" "}
                  min.
                  {week.minutes > value.weeklyMinutes &&
                  week.shortRuns &&
                  !runWalkWeeks
                    ? " This is more than your week: even the shortest runs on your run days add up past it. Fewer run days keep it closer."
                    : ""}
                </>
              )}
            </p>
          )}
          <Button variant="outline" onClick={() => setEditing(true)}>
            Change
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["weeklyMinutes", "Minutes a week", 1200],
                ["longestRunMinutes", "Longest run, min", 300],
              ] as const
            ).map(([key, label, max]) => (
              <label
                key={key}
                className={cn(
                  "block space-y-2 text-xs text-muted-foreground",
                  // The longest run's two boxes share a row, under the week's.
                  key === "weeklyMinutes" && "col-span-2"
                )}
              >
                <span>{label}</span>
                <input
                  className="ds-input min-h-11 w-full font-mono tabular-nums"
                  type="number"
                  inputMode="numeric"
                  min={10}
                  max={max}
                  step={1}
                  aria-invalid={
                    !Number.isInteger(value[key]) ||
                    value[key] < 10 ||
                    value[key] > max ||
                    (key === "longestRunMinutes" &&
                      (value[key] > value.weeklyMinutes || distanceOff))
                  }
                  value={value[key] || ""}
                  onChange={(e) => edit({ [key]: Number(e.target.value) })}
                />
              </label>
            ))}
            <label className="block space-y-2 text-xs text-muted-foreground">
              <span>Longest run, {distanceUnitLabel(unit)}</span>
              <input
                className="ds-input min-h-11 w-full font-mono tabular-nums placeholder:text-muted-foreground"
                inputMode="decimal"
                placeholder="Optional"
                aria-invalid={distanceOff}
                value={
                  distanceText ?? longestRunKmText(value.longestRunKm, unit)
                }
                onChange={(e) => {
                  const typed = e.target.value
                    .replace(/[^\d.,]/g, "")
                    .slice(0, 5);
                  setDistanceText(typed);
                  edit({ longestRunKm: longestRunKmFromText(typed, unit) });
                }}
                onBlur={() => setDistanceText(null)}
              />
            </label>
          </div>
          {!valid && (
            <p
              role="status"
              className={cn(
                "text-xs",
                distanceOff
                  ? "text-destructive-strong"
                  : "text-muted-foreground"
              )}
            >
              {distanceOff
                ? LONGEST_RUN_KM_OFF
                : "Your running in a usual week, and your longest run lately. The longest run is part of the week, so it can’t be more."}
            </p>
          )}
          {value.longestRunKm === undefined && (
            <p className="text-xs text-muted-foreground">
              {LONGEST_RUN_KM_HELP}
            </p>
          )}
          <label className="block space-y-2 text-xs text-muted-foreground">
            <span>Running experience</span>
            <Select
              value={value.experience}
              onChange={(e) =>
                edit({
                  experience: e.target.value as RunningBaseline["experience"],
                })
              }
            >
              <option value="building">Building a running routine</option>
              <option value="returning">Returning after a break</option>
              <option value="regular">
                Running regularly, including faster sessions
              </option>
            </Select>
          </label>
          {value.experience !== "regular" && (
            <p className="text-xs text-muted-foreground">
              Runs stay easy while your running builds towards the plan.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {valid && (
              <Button variant="outline" onClick={() => setEditing(false)}>
                Done
              </Button>
            )}
            {recentStart && (
              <Button
                variant="outline"
                onClick={() => {
                  onChange(recentStart);
                  setEditing(false);
                }}
              >
                Use my recent running
              </Button>
            )}
            <Button variant="ghost" onClick={() => onChange(null)}>
              Remove starting point
            </Button>
          </div>
        </>
      )}
      <RecentRunningContext
        plan={plan}
        programme={programme}
        experience={value?.experience ?? defaultExperience}
        onUse={onChange}
      />
    </section>
  );
}
