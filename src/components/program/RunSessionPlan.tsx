import { Repeat, Sunrise, Wind } from "lucide-react";
import { RunIcon } from "@/components/icons/TroposIcons";
import RunPlanPurpose from "@/components/run/RunPlanPurpose";
import InlineNumerals from "@/components/ui/InlineNumerals";
import SectionHeading from "@/components/ui/SectionHeading";
import type { PlanBar, PlanPart, PlanPiece } from "@/lib/runSessionPlan";
import { cn } from "@/lib/utils";
import type { RunDay } from "./useRunDay";

/* Its margins are px, as a row's are: in rem they doubled with the text. */
const CARD = "@container rounded-2xl bg-card p-[16px] surface-flat";

const STEP_ICON = { warmup: Sunrise, easy: RunIcon, cooldown: Wind } as const;

/** The pace and the heart rate a part asks for, each on a line it keeps
 *  whole where there is room. */
function Targets({ piece }: { piece: PlanPiece }) {
  const targets = [piece.pace, piece.heartRate].filter(
    (target): target is string => target !== null
  );
  return targets.map((target) => (
    <p key={target} className="text-sm text-muted-foreground">
      <InlineNumerals>{target}</InlineNumerals>
    </p>
  ));
}

/** Easy running before, after or around the work: a row on the page. */
function Step({ part }: { part: PlanPart & { kind: "step" } }) {
  const Icon = STEP_ICON[part.at];
  return (
    <li className="@container">
      {/* The amount goes under the words where larger text leaves no room
          beside them. */}
      <div className="flex flex-wrap items-start gap-x-[12px] gap-y-1 px-[4px] py-3">
        <Icon
          className="mt-0.5 size-[22px] shrink-0 text-muted-foreground @max-[13em]:hidden"
          aria-hidden="true"
        />
        <div className="min-w-min flex-1">
          <p className="text-base font-semibold whitespace-nowrap text-foreground">
            {part.name}
          </p>
          {part.how && (
            <p className="text-sm text-muted-foreground">{part.how}</p>
          )}
          <Targets piece={part} />
        </div>
        <p className="ml-auto text-base text-muted-foreground">
          <InlineNumerals>{part.amounts.join(", ")}</InlineNumerals>
        </p>
      </div>
    </li>
  );
}

type Fact = [name: string, value: string];

/** What to hold, as facts: the pace, and the heart rate with its zone. */
function targetFacts({
  pace,
  heartRate,
}: Pick<PlanPiece, "pace" | "heartRate">): Fact[] {
  const [, zone, range] = /^(?:Z(\d) )?(.+)$/.exec(heartRate ?? "") ?? [];
  return [
    ...(pace ? [["Pace", pace] satisfies Fact] : []),
    ...(range
      ? ([
          [zone ? `Heart rate, zone ${zone}` : "Heart rate", range],
        ] satisfies Fact[])
      : []),
  ];
}

/** A distance or a time, under which of the two it is. */
const amountFact = (amount: string): Fact => [
  /\b(min|s)$/.test(amount) ? "Time" : "Distance",
  amount.replace(/^a/, "A"),
];

/** Figures side by side, each under its name. */
function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-[12px] gap-y-3 @max-[13em]:grid-cols-1">
      {facts.map(([name, value]) => (
        <div key={name} className="min-w-0">
          <dt className="text-sm text-muted-foreground">
            <InlineNumerals>{name}</InlineNumerals>
          </dt>
          <dd className="text-h3 font-bold text-foreground">
            <InlineNumerals>{value}</InlineNumerals>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** One side of a repeat: what it is, how much of it, and how fast. */
function Side({ piece }: { piece: PlanPiece }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-muted-foreground">{piece.name}</p>
      <p
        className={cn(
          "font-bold text-foreground",
          piece.amounts.length > 1 ? "text-base" : "text-h3"
        )}
      >
        <InlineNumerals>{piece.amounts.join(", ")}</InlineNumerals>
      </p>
      <Targets piece={piece} />
      {piece.how && (
        <p className="text-sm text-muted-foreground">{piece.how}</p>
      )}
    </div>
  );
}

/** Past this many repeats the bars stand closer, or each was thinner than
 *  the gap beside it. */
const WIDE_GAP_BARS = 8;

/** The repeats as they are run: a tall bar for the work, a short one for
 *  what is between, each as wide as the time it takes. The words above say
 *  the same, so it is not read out. */
function Bars({ bars }: { bars: PlanBar[] }) {
  return (
    <div
      aria-hidden="true"
      data-session-bars=""
      className={cn(
        "mt-4 flex h-[34px] items-end",
        bars.length > WIDE_GAP_BARS * 2 ? "gap-[2px]" : "gap-[4px]"
      )}
    >
      {bars.map((bar, i) => (
        <span
          key={i}
          style={{ flexGrow: bar.seconds }}
          className={cn(
            "min-w-[2px] basis-0",
            bars.length > WIDE_GAP_BARS * 2 ? "rounded-[2px]" : "rounded-[3px]",
            bar.work ? "h-full bg-running" : "h-[34%] bg-running/45"
          )}
        />
      ))}
    </div>
  );
}

function Part({ part }: { part: PlanPart }) {
  if (part.kind === "step") return <Step part={part} />;
  if (part.kind === "work")
    return (
      <li className={CARD}>
        <p className="text-base font-semibold text-running-strong">
          {part.name}
        </p>
        {part.how && (
          <p className="text-sm text-muted-foreground">{part.how}</p>
        )}
        <div className="mt-3">
          <Facts
            facts={[...part.amounts.map(amountFact), ...targetFacts(part)]}
          />
        </div>
      </li>
    );
  return (
    <li className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-base font-semibold text-running-strong">
          <InlineNumerals>
            {part.alike
              ? `Repeat ${part.times} times`
              : `${part.times} runs, with walks between`}
          </InlineNumerals>
        </p>
        <Repeat
          className="size-5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-[12px] @max-[13em]:grid-cols-1">
        <Side piece={part.work} />
        {part.rest && <Side piece={part.rest} />}
      </div>
      <Bars bars={part.bars} />
    </li>
  );
}

/**
 * "Session plan" on a run's own page: how the run should feel, its parts in
 * order, its fuelling when it is a long one, and why it is in the week.
 */
export default function RunSessionPlan({
  day,
  parts,
}: {
  day: RunDay;
  /** Null for a run that is one effort (`runSessionPlan`). */
  parts: PlanPart[] | null;
}) {
  const [heartRate = null] = day.heartRate(true);
  const whole = [
    ...day.dose.map(amountFact),
    ...targetFacts({ pace: day.pace, heartRate }),
  ];
  return (
    <section>
      <SectionHeading>Session plan</SectionHeading>
      <Quiet text={day.feel} className="mt-1" />
      {parts ? (
        <ol className="mt-2 space-y-1">
          {parts.map((part, i) => (
            <Part key={i} part={part} />
          ))}
        </ol>
      ) : (
        whole.length > 0 && (
          <div className={cn(CARD, "mt-3")} data-session-whole="">
            <Facts facts={whole} />
          </div>
        )
      )}
      <Quiet text={day.fuelling} className="mt-3" />
      <RunPlanPurpose
        purpose={day.why}
        template={day.template}
        racePace={day.racePace}
        easyAdvice={day.easyAdvice}
        run={day.runDay}
        runDays={day.runDays}
      />
    </section>
  );
}

/** A quiet line of the section, or nothing. */
function Quiet({
  text,
  className,
}: {
  text: string | null;
  className: string;
}) {
  return text ? (
    <p className={cn("text-sm text-muted-foreground", className)}>
      <InlineNumerals>{text}</InlineNumerals>
    </p>
  ) : null;
}
