import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatDuration } from "@/utils/formatters";
import SiteLink from "@/website/chrome/SiteLink";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { PlanKey, PlannerWeek } from "@/website/data/types";
import { WEEK6, capital, inWords, raceIn } from "@/website/home/facts";
import Segmented from "@/website/parts/Segmented";
import WeekRow from "@/website/parts/WeekRow";
import { sitePage, type SitePageKey } from "@/website/sitePages";

const RACES = [
  { value: "5k", label: "5K" },
  { value: "10k", label: "10K" },
  { value: "half", label: "Half" },
  { value: "marathon", label: "Marathon" },
] as const;
const LIFTS = [
  { value: "0", label: "None" },
  { value: "2", label: "2" },
  { value: "3", label: "3" },
  { value: "4", label: "4" },
] as const;
type Lifts = (typeof LIFTS)[number]["value"];

const PAGE: Record<PlanKey, SitePageKey> = {
  "5k": "plan5k",
  "10k": "plan10k",
  half: "planHalf",
  marathon: "planMarathon",
};

interface Drawn {
  race: PlanKey;
  lifts: Lifts;
  week: Pick<
    PlannerWeek,
    "days" | "runs" | "lifts" | "runMinutes" | "liftMinutes" | "week"
  >;
}

/** A week nearer the visitor's own: the planner's, printed for each race
 *  and number of lifts, and fetched on the first press. */
export default function Closer() {
  const [drawn, setDrawn] = useState<Drawn>({
    race: "10k",
    lifts: "2",
    week: WEEK6,
  });
  const [chosen, setChosen] = useState<Pick<Drawn, "race" | "lifts">>(drawn);
  const [pressed, setPressed] = useState(false);

  const choose = async (change: Partial<Pick<Drawn, "race" | "lifts">>) => {
    const next = { race: chosen.race, lifts: chosen.lifts, ...change };
    setChosen(next);
    setPressed(true);
    try {
      const { PLANNER } = await import("@/website/data/planner");
      setDrawn({ ...next, week: PLANNER[next.race][next.lifts] });
    } catch {
      // Offline: the choice goes back to the week that is drawn.
      setChosen(drawn);
    }
  };

  const { week } = drawn;
  const facts = PLAN_FACTS[drawn.race];
  const label = `Week ${String(week.week)} of a ${raceIn(facts.race)} plan`;
  const count = (n: number, what: string) =>
    `${inWords(n)} ${what}${n === 1 ? "" : "s"}`;
  return (
    <section className="site-white site-section" aria-labelledby="closer-title">
      <div className="site-container">
        <h2 id="closer-title" className="site-h2 max-w-[18em]">
          That was one runner. This is closer to yours.
        </h2>
        <p className="site-lede mt-4 max-w-[36em] text-muted-foreground">
          Pick a race and how often you lift. The week is laid out again by the
          planner in the app.
        </p>
        <div className="mt-7 flex flex-wrap gap-x-10 gap-y-5">
          <Segmented
            label="Training for"
            showLabel
            options={RACES}
            value={chosen.race}
            onChange={(race) => void choose({ race })}
          />
          <Segmented
            label="Lifts a week"
            showLabel
            options={LIFTS}
            value={chosen.lifts}
            onChange={(lifts) => void choose({ lifts })}
          />
        </div>
        <WeekRow week={week} label={label} className="closer-week" />
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-10 gap-y-2">
          <p aria-live={pressed ? "polite" : "off"}>
            <b className="font-semibold">
              {capital(count(week.runs, "run"))}
              {week.lifts > 0 && ` and ${count(week.lifts, "lift")}`}, about{" "}
              {formatDuration((week.runMinutes + week.liftMinutes) * 60)}.
            </b>{" "}
            <span className="text-muted-foreground">
              {facts.free === "whole"
                ? "Free to race day."
                : "Week 1 is free, then it’s part of Pro."}
            </span>
          </p>
          <SiteLink to={sitePage(PAGE[drawn.race]).path} className="site-link">
            See the whole {raceIn(facts.race)} plan
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </div>
      </div>
    </section>
  );
}
