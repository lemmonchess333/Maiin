import { useRef, useState } from "react";
import { formatDuration } from "@/utils/formatters";
import { EXAMPLE_LINE } from "@/website/copy";
import type { PlannerWeek } from "@/website/data/types";
import { WEEK6, capital, inWords } from "@/website/home/facts";
import { BEFORE_LONG_RUN } from "@/website/hybrid/figures";
import AppScreen from "@/website/parts/AppScreen";
import { SCREENS } from "@/website/screens";
import Segmented from "@/website/parts/Segmented";
import TwoTone from "@/website/parts/TwoTone";
import WeekRow from "@/website/parts/WeekRow";
import { DAY_NAME } from "@/website/parts/weekDays";

const LIFTS = [
  { value: "2", label: "2 lifts" },
  { value: "3", label: "3 lifts" },
  { value: "4", label: "4 lifts" },
] as const;
type Lifts = (typeof LIFTS)[number]["value"];

/** What comes the day before the long run: a rest day, or the lift that is
 *  there and why, where the planner got the order it aims for. */
function before(lifts: Lifts, days: PlannerWeek["days"]) {
  const long = days.findIndex((d) => d.sessions.some((s) => s.kind === "long"));
  const ahead = days[long - 1];
  if (ahead?.sessions[0].kind === "rest")
    return `${DAY_NAME[ahead.key]} is a rest day, the day before the long run.`;
  const eve = BEFORE_LONG_RUN[lifts];
  if (!eve) return null;
  const work = eve.legs ? "the least leg work of the week" : "no leg work";
  return `${eve.session} has ${work}, so it goes on ${DAY_NAME[eve.day]}, the day before the long run.`;
}

/** One week of the 10K plan with two, three or four lifts in it. */
export default function RealWeek() {
  const [chosen, setChosen] = useState<Lifts>("2");
  const [drawn, setDrawn] = useState<{
    lifts: Lifts;
    week: Pick<
      PlannerWeek,
      "days" | "runs" | "lifts" | "runMinutes" | "liftMinutes" | "week"
    >;
  }>({ lifts: "2", week: WEEK6 });
  const [pressed, setPressed] = useState(false);
  /** The last press: two quick ones can finish loading out of order. */
  const last = useRef<Lifts>("2");

  const choose = async (lifts: Lifts) => {
    last.current = lifts;
    setChosen(lifts);
    setPressed(true);
    try {
      const { PLANNER } = await import("@/website/data/planner");
      if (last.current === lifts)
        setDrawn({ lifts, week: PLANNER["10k"][lifts] });
    } catch {
      // Offline: the choice goes back to the week that is drawn.
      if (last.current === lifts) setChosen(drawn.lifts);
    }
  };

  const { week } = drawn;
  return (
    <section className="site-white site-section" aria-labelledby="week-title">
      <div className="site-container">
        <div className="hybrid-head">
          <h2 id="week-title" className="site-h2">
            A real week
          </h2>
          <Segmented
            label="Lifts beside three runs"
            options={LIFTS}
            value={chosen}
            onChange={(lifts) => void choose(lifts)}
          />
        </div>
        <WeekRow
          week={week}
          label={`Week ${String(week.week)} of a 10K plan`}
          className="hybrid-week"
        />
        <div className="hybrid-week-says">
          <div aria-live={pressed ? "polite" : "off"}>
            <TwoTone
              lead={
                <>
                  {capital(inWords(week.runs))} runs and {inWords(week.lifts)}{" "}
                  lifts, about{" "}
                  <span className="whitespace-nowrap">
                    {formatDuration((week.runMinutes + week.liftMinutes) * 60)}.
                  </span>
                </>
              }
            >
              {before(drawn.lifts, week.days)}
            </TwoTone>
          </div>{" "}
          <div className="hybrid-app">
            <AppScreen
              {...SCREENS["train-week"]}
              alt="The top of the Train page, week 6 of 10: lifts marked on Monday and Friday, runs on Tuesday, Wednesday and Saturday."
              from={0.03}
              shape="2.32"
            />
            <p className="site-small text-muted-foreground">
              Week {week.week} of a 10K plan, and its Monday in the app with two
              lifts. {EXAMPLE_LINE}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
