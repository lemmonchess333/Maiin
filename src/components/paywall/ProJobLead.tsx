import type { ReactNode } from "react";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useMacroPalette } from "@/hooks/useMacroPalette";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatLoad } from "@/lib/liftLoad";
import { finishTimeLabel } from "@/lib/runLabels";
import type {
  LiftExample,
  MacroExample,
  ProExamples,
  RaceExample,
  TargetExample,
} from "@/lib/proExamples";
import { personalTargetWords } from "@/lib/personalTargetWords";
import { cn } from "@/lib/utils";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import {
  formatDayMonth,
  formatDayMonthYear,
  keepHyphens,
} from "@/utils/formatters";
import GhostRoute from "./GhostRoute";
import HistoryLine from "./HistoryLine";
import ProLeadCard from "./ProLeadCard";
import TargetSteps from "./TargetSteps";
import {
  SAMPLE_LIFT,
  SAMPLE_MACROS,
  SAMPLE_RACE_TIMES,
  SAMPLE_RACE_WEEKS,
  SAMPLE_TARGET,
} from "./proSamples";
import type { ProJob } from "./proIncludesCopy";

/**
 * The picture the offer opens on, for the job that leads: the person's own
 * target, plan, lift or day, drawn with what Pro would do to it. The meal
 * photo is the one job with a picture already (`ScanDemo`, `ScanTile`), so
 * the caller hands in the size it has room for.
 *
 * With nothing of the person's to draw it says "Example" on the card, and
 * while that is being found out it holds the card's place (`ProLeadCard`).
 */
export default function ProJobLead({
  job,
  examples,
  meal,
}: {
  job: ProJob;
  examples: ProExamples;
  /** The meal photo's picture, at the caller's size. */
  meal: ReactNode;
}) {
  const loading = examples.reading.has(job);
  switch (job) {
    case "adaptive_target":
      if (loading) return <TargetLead target={TARGET_STAND_IN} loading />;
      return examples.target ? (
        <TargetLead target={examples.target} />
      ) : (
        <TargetLead target={SAMPLE_TARGET} sample />
      );
    case "race_plan":
      return <RaceLead race={examples.race} loading={loading} />;
    case "training_macros":
      return <MacroLead macros={examples.macros} loading={loading} />;
    case "race_times":
      return <RaceTimesLead />;
    case "live_ghost":
      return <GhostLead />;
    case "long_charts":
      return <LiftLead lift={examples.lift} loading={loading} />;
    default:
      return meal;
  }
}

/** Holds the target card's height while the logs are read: a target on its
 *  way somewhere, whose sentence is as long as most people's. */
const TARGET_STAND_IN: TargetExample = {
  now: 2450,
  personal: 2100,
  weeks: [2300, 2150, 2100],
  gathered: 1,
};

const Reading = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <p
    className={cn(
      "text-sm leading-snug text-muted-foreground text-pretty",
      className
    )}
  >
    {children}
  </p>
);

function TargetLead({
  target,
  sample = false,
  loading = false,
}: {
  target: TargetExample;
  sample?: boolean;
  loading?: boolean;
}) {
  if (target.personal === null)
    return (
      <ProLeadCard name="adaptive_target" kicker="Your target now">
        <p className="text-3xl font-extrabold leading-none text-foreground font-figure">
          {formatCalories(target.now)}{" "}
          <span className="text-sm font-medium text-muted-foreground">
            {CALORIE_UNIT} a day
          </span>
        </p>
        {target.gathered > 0 ? (
          <span
            aria-hidden="true"
            className="block h-2 overflow-hidden rounded-full track-cut"
          >
            <span
              className="block h-full origin-left rounded-full bg-nutrition"
              style={{ transform: `scaleX(${target.gathered})` }}
            />
          </span>
        ) : null}
        <Reading>
          {target.gathered > 0
            ? keepHyphens(
                `You’ve logged ${Math.round(target.gathered * 100)}% of the meals and weigh-ins Pro needs to start adapting it.`
              )
            : keepHyphens(
                "Log about two weeks of meals and weigh-ins, and Pro starts adapting it."
              )}
        </Reading>
      </ProLeadCard>
    );
  const words = personalTargetWords(
    target.personal,
    target.now,
    false,
    target.weeks[0]
  );
  const steps = [target.now, ...target.weeks];
  return (
    <ProLeadCard
      name="adaptive_target"
      kicker={sample ? "A target that moved" : "Your target, week by week"}
      sample={sample}
      loading={loading}
    >
      <div className="@container space-y-2">
        <ol className="flex gap-2">
          {steps.map((value, i) => (
            <li
              key={i}
              className={cn(
                "min-w-0 flex-1",
                // In em, so large text leaves the two ends their figures.
                i > 0 && i < steps.length - 1 && "@max-[15.5em]:hidden"
              )}
            >
              <p
                className={cn(
                  "text-sm font-bold font-mono tabular-nums",
                  i === 0 ? "text-muted-foreground" : "text-foreground"
                )}
              >
                {formatCalories(value)}
              </p>
              <p className="text-xs text-muted-foreground">
                {i === 0 ? "Now" : `Week ${i}`}
              </p>
            </li>
          ))}
        </ol>
        <TargetSteps steps={steps} className="h-[36px]" />
      </div>
      <Reading>
        {sample
          ? `Losing weight, but steady for two weeks at ${formatCalories(target.now)} ${CALORIE_UNIT}, so the target came down ${formatCalories(target.now - target.weeks[0])} ${CALORIE_UNIT}.`
          : keepHyphens(`${words.line} ${words.pro}`)}
      </Reading>
    </ProLeadCard>
  );
}

/** A race plan's weeks to race day, the ones reached in the running coral.
 *  The trial offer draws it too, where the plan leads there. */
export function RaceLead({
  race,
  loading = false,
}: {
  race: RaceExample | null;
  loading?: boolean;
}) {
  const { week, totalWeeks } = race ?? SAMPLE_RACE_WEEKS;
  const date = race?.targetDate
    ? formatDayMonthYear(parseLocalDate(race.targetDate))
    : null;
  const name = race
    ? (race.eventName ?? `Your ${race.race}`)
    : "A half marathon";
  return (
    <ProLeadCard
      name="race_plan"
      kicker={date ? `${name}, ${date}` : name}
      sample={!race}
      loading={loading}
    >
      <p className="text-3xl font-extrabold leading-none text-foreground font-figure">
        Week {week}{" "}
        <span className="text-sm font-medium text-muted-foreground">
          of {totalWeeks}
        </span>
      </p>
      <div aria-hidden="true">
        <div
          className="grid gap-[4px]"
          style={{
            gridTemplateColumns: `repeat(${totalWeeks}, minmax(0, 1fr))`,
          }}
        >
          {Array.from({ length: totalWeeks }, (_, i) => (
            <span
              key={i}
              className={cn(
                "h-2.5 rounded-full",
                i < week ? "bg-running" : "bg-muted-foreground/25"
              )}
            />
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
          <span>Week 1</span>
          <span>Race day</span>
        </div>
      </div>
      <Reading>
        {race
          ? "Pro plans every week from here to race day."
          : "Pro plans every week from the second to race day."}
      </Reading>
    </ProLeadCard>
  );
}

/** A runner ahead of their best on a route. Always the sample: finding this
 *  person's own route would read weeks of their runs with every trace. */
function RaceTimesLead() {
  return (
    <ProLeadCard name="race_times" kicker="From a 5K in 25:00" sample>
      <dl>
        {SAMPLE_RACE_TIMES.map(({ race, seconds }) => (
          <div
            key={race}
            className="row-divider flex flex-wrap items-baseline justify-between gap-x-3 py-2 first:pt-0 [--row-start:0px] [--row-end:0px]"
          >
            <dt className="text-sm text-muted-foreground">{race}</dt>
            <dd className="ml-auto text-h3 font-bold text-foreground font-figure">
              {finishTimeLabel(seconds)}
            </dd>
          </div>
        ))}
      </dl>
      <Reading>
        Worked out from a race, time trial or tempo you run, or a time you set.
        The 5K is free.
      </Reading>
    </ProLeadCard>
  );
}

function GhostLead() {
  return (
    <ProLeadCard name="live_ghost" kicker="A route you’ve run before" sample>
      <p className="text-3xl font-extrabold leading-none text-foreground font-figure">
        14 s{" "}
        <span className="text-sm font-medium text-muted-foreground">
          ahead of your best
        </span>
      </p>
      <GhostRoute />
      <Reading>
        Your best run follows the route with you, and the voice says the gap as
        you go. Watching it back after a run is free.
      </Reading>
    </ProLeadCard>
  );
}

function MacroLead({
  macros,
  loading,
}: {
  macros: MacroExample | null;
  loading: boolean;
}) {
  const { split } = useMacroPalette();
  const days = macros ?? SAMPLE_MACROS;
  return (
    <ProLeadCard
      name="training_macros"
      kicker="Same calories, two kinds of day"
      sample={!macros}
      loading={loading}
    >
      <ul className="space-y-3">
        {(
          [
            ["Hardest training day", days.training],
            ["Rest day", days.rest],
          ] as const
        ).map(([label, day]) => (
          <li key={label} className="space-y-1">
            <p className="flex flex-wrap justify-between gap-x-3 text-sm text-foreground">
              <span>{label}</span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {day.carbs}g carbs, {day.fat}g fat
              </span>
            </p>
            <span
              aria-hidden="true"
              className="flex h-3 gap-[2px] overflow-hidden rounded-full"
            >
              <span
                style={{ flexGrow: day.carbs * 4, background: split.carbs }}
              />
              <span style={{ flexGrow: day.fat * 9, background: split.fat }} />
            </span>
          </li>
        ))}
      </ul>
    </ProLeadCard>
  );
}

function LiftLead({
  lift,
  loading,
}: {
  lift: LiftExample | null;
  loading: boolean;
}) {
  const unit = useLiftUnit();
  const { points, freeFrom } = lift ?? SAMPLE_LIFT;
  return (
    <ProLeadCard
      name="long_charts"
      kicker={lift?.name ?? "A lift over nine months"}
      sample={!lift}
      loading={loading}
    >
      <div>
        <HistoryLine
          points={points}
          freeFrom={freeFrom}
          width={300}
          height={96}
        />
        {/* The two parts named under the line, as the score's are. */}
        <div className="mt-1.5 flex justify-between gap-3 text-xs">
          <span className="font-medium text-foreground">With Pro</span>
          <span className="text-muted-foreground">Last 3 months</span>
        </div>
      </div>
      {/* Two lines' room, for the sentence of either length. */}
      <Reading className="min-h-[2.75em]">
        {lift
          ? `${formatLoad(lift.first.weight, unit)} × ${lift.first.reps} on ${formatDayMonth(
              parseLocalDate(lift.first.date)
            )}, ${formatLoad(lift.latest.weight, unit)} × ${lift.latest.reps} on ${formatDayMonth(
              parseLocalDate(lift.latest.date)
            )}.`
          : "Free charts show the last 3 months. Pro draws every month before them."}
      </Reading>
    </ProLeadCard>
  );
}
