import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatDuration } from "@/utils/formatters";
import SiteLink from "@/website/chrome/SiteLink";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { PlanKey, PlannerWeek } from "@/website/data/types";
import { WEEK6, capital, inWords, raceIn } from "@/website/home/facts";
import Segmented from "@/website/parts/Segmented";
import TwoTone from "@/website/parts/TwoTone";
import WeekRow from "@/website/parts/WeekRow";
import { sitePage, type SitePageKey } from "@/website/sitePages";

const RACES = [
  { value: "5k", label: "5K" },
  { value: "10k", label: "10K" },
  { value: "half", label: "Half" },
  { value: "marathon", label: "Marathon" },
  { value: "none", label: "No race" },
] as const;
type Race = (typeof RACES)[number]["value"];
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
  race: Race;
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
    // Somebody with no race to train for has lifts, or there is no week.
    if (next.race === "none" && next.lifts === "0") next.lifts = "2";
    setChosen(next);
    setPressed(true);
    try {
      const { LIFTING_ONLY, PLANNER } = await import("@/website/data/planner");
      setDrawn({
        ...next,
        week:
          next.race === "none"
            ? LIFTING_ONLY[next.lifts as Exclude<Lifts, "0">]
            : PLANNER[next.race][next.lifts],
      });
    } catch {
      // Offline: the choice goes back to the week that is drawn.
      setChosen(drawn);
    }
  };

  const { week } = drawn;
  const facts = drawn.race === "none" ? null : PLAN_FACTS[drawn.race];
  const label = facts
    ? `Week ${String(week.week)} of a ${raceIn(facts.race)} plan`
    : `Week ${String(week.week)} of a lifting plan`;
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
            options={chosen.race === "none" ? LIFTS.slice(1) : LIFTS}
            value={chosen.lifts}
            onChange={(lifts) => void choose({ lifts })}
          />
        </div>
        <WeekRow week={week} label={label} className="closer-week" />
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-10 gap-y-2">
          <p aria-live={pressed ? "polite" : "off"}>
            <b className="font-semibold">
              {" "}
              {capital(
                [
                  week.runs > 0 && count(week.runs, "run"),
                  week.lifts > 0 && count(week.lifts, "lift"),
                ]
                  .filter(Boolean)
                  .join(" and ")
              )}
              , about{" "}
              {formatDuration((week.runMinutes + week.liftMinutes) * 60)}.
            </b>{" "}
            <span className="text-muted-foreground">
              {" "}
              {!facts
                ? "Free, every week of it."
                : facts.free === "whole"
                  ? "Free to race day."
                  : "The first week of your first longer plan is free. The rest is part of Pro."}
            </span>
          </p>{" "}
          <SiteLink
            to={
              sitePage(drawn.race === "none" ? "lifting" : PAGE[drawn.race])
                .path
            }
            className="site-link"
          >
            {facts
              ? `See the whole ${raceIn(facts.race)} plan`
              : "See lifting in Tropos"}{" "}
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </div>
        <div className="closer-miss flex flex-wrap items-baseline justify-between gap-x-10 gap-y-2">
          <TwoTone
            lead="Miss a lift and it waits for you."
            className="max-w-[34em]"
          >
            Lifts keep their order, runs keep their dates and race day doesn’t
            move.
          </TwoTone>
          <SiteLink to={sitePage("hybrid").path} className="site-link">
            See a week with one missed
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </div>
      </div>
    </section>
  );
}
