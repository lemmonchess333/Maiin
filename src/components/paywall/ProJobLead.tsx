import type { ReactNode } from "react";
import { cardClasses } from "@/components/ui/cardClasses";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useMacroPalette } from "@/hooks/useMacroPalette";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatLoad } from "@/lib/liftLoad";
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
import { formatDayMonth, formatDayMonthYear } from "@/utils/formatters";
import HistoryLine from "./HistoryLine";
import {
  SAMPLE_LIFT,
  SAMPLE_MACROS,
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
 * With nothing of the person's to draw it says "Example" on the card, and a
 * screen reader hears "Sample" first.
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
  switch (job) {
    case "adaptive_target":
      return examples.target ? (
        <TargetLead target={examples.target} />
      ) : (
        <TargetLead target={SAMPLE_TARGET} sample />
      );
    case "race_plan":
      return <RaceLead race={examples.race} />;
    case "training_macros":
      return <MacroLead macros={examples.macros} />;
    case "long_charts":
      return <LiftLead lift={examples.lift} />;
    default:
      return meal;
  }
}

/** The card: a kicker, the example, and the sentence that reads it. */
function Lead({
  job,
  kicker,
  sample,
  children,
}: {
  job: ProJob;
  kicker: string;
  sample: boolean;
  children: ReactNode;
}) {
  return (
    <section
      data-pro-lead={job}
      data-sample={sample || undefined}
      aria-label={sample ? `Sample: ${kicker}` : kicker}
      className={cardClasses({ tone: "flat", className: "space-y-3" })}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm font-semibold text-foreground">{kicker}</p>
        {sample ? (
          <p className="text-xs text-muted-foreground">Example</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

const Reading = ({ children }: { children: ReactNode }) => (
  <p className="text-sm leading-snug text-muted-foreground text-pretty">
    {children}
  </p>
);

function TargetLead({
  target,
  sample = false,
}: {
  target: TargetExample;
  sample?: boolean;
}) {
  if (target.personal === null)
    return (
      <Lead job="adaptive_target" kicker="Your target now" sample={false}>
        <p className="text-3xl font-extrabold leading-none text-foreground font-figure tabular-nums">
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
            ? `You’ve logged ${Math.round(target.gathered * 100)}% of the meals and weigh-ins Pro needs to start adapting it.`
            : "Log about two weeks of meals and weigh-ins, and Pro starts adapting it."}
        </Reading>
      </Lead>
    );
  const words = personalTargetWords(
    target.personal,
    target.now,
    false,
    target.weeks[0]
  );
  const steps = [target.now, ...target.weeks];
  const lo = Math.min(...steps);
  const span = Math.max(...steps) - lo || 1;
  return (
    <Lead
      job="adaptive_target"
      kicker={sample ? "A target that moved" : "Your target, week by week"}
      sample={sample}
    >
      <div className="@container">
        <ol className="flex items-end gap-2">
          {steps.map((value, i) => (
            <li
              key={i}
              className={cn(
                "min-w-0 flex-1 space-y-1 text-center",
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
              <span
                aria-hidden="true"
                className={cn(
                  "block rounded-lg",
                  i === 0 ? "bg-muted-foreground/30" : "bg-nutrition"
                )}
                // A figure's whole height would hide a 5% change, so the
                // columns show the difference and the figures say the size.
                style={{ height: 36 + ((value - lo) / span) * 36 }}
              />
              <p className="text-xs text-muted-foreground">
                {i === 0 ? "Now" : `Week ${i}`}
              </p>
            </li>
          ))}
        </ol>
      </div>
      <Reading>
        {sample
          ? `Weight steady for two weeks at ${formatCalories(target.now)} ${CALORIE_UNIT}, so the target moved to match.`
          : `${words.line} ${words.pro}`}
      </Reading>
    </Lead>
  );
}

function RaceLead({ race }: { race: RaceExample | null }) {
  const { week, totalWeeks } = race ?? SAMPLE_RACE_WEEKS;
  const date = race?.targetDate
    ? formatDayMonthYear(parseLocalDate(race.targetDate))
    : null;
  const name = race
    ? (race.eventName ?? `Your ${race.race}`)
    : "A half marathon";
  return (
    <Lead
      job="race_plan"
      kicker={date ? `${name}, ${date}` : name}
      sample={!race}
    >
      <p className="text-3xl font-extrabold leading-none text-foreground font-figure tabular-nums">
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
    </Lead>
  );
}

function MacroLead({ macros }: { macros: MacroExample | null }) {
  const { split } = useMacroPalette();
  const days = macros ?? SAMPLE_MACROS;
  return (
    <Lead
      job="training_macros"
      kicker="Same calories, two kinds of day"
      sample={!macros}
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
    </Lead>
  );
}

function LiftLead({ lift }: { lift: LiftExample | null }) {
  const unit = useLiftUnit();
  const { points, freeFrom } = lift ?? SAMPLE_LIFT;
  return (
    <Lead
      job="long_charts"
      kicker={lift?.name ?? "A lift over nine months"}
      sample={!lift}
    >
      <div>
        <HistoryLine
          points={points}
          freeFrom={freeFrom}
          width={300}
          height={96}
        />
        {/* The two parts named under the line, in its colours. */}
        <div className="mt-1.5 flex justify-between gap-3 text-xs">
          <span className="font-medium text-lifting-strong">With Pro</span>
          <span className="text-muted-foreground">Last 3 months</span>
        </div>
      </div>
      <Reading>
        {lift
          ? `${formatLoad(lift.first.weight, unit)} × ${lift.first.reps} on ${formatDayMonth(
              parseLocalDate(lift.first.date)
            )}, ${formatLoad(lift.latest.weight, unit)} × ${lift.latest.reps} on ${formatDayMonth(
              parseLocalDate(lift.latest.date)
            )}.`
          : "Free charts show the last 3 months. Pro draws every month before them."}
      </Reading>
    </Lead>
  );
}
