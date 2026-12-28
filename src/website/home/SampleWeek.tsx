import "./SampleWeek.css";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatDuration } from "@/utils/formatters";
import SiteLink from "@/website/chrome/SiteLink";
import { PLAN_FACTS } from "@/website/data/planFacts";
import { LIFTING_ONLY, PLANNER } from "@/website/data/planner";
import type { PlanKey, PlannerWeek } from "@/website/data/types";
import { PLAN_PAGE, capital, inWords, raceIn } from "@/website/home/facts";
import Segmented from "@/website/parts/Segmented";
import { DAY_NAME, DAY_SHORT } from "@/website/parts/weekDays";
import { sitePage } from "@/website/sitePages";

const RACES = [
  { value: "5k", label: "5K" },
  { value: "10k", label: "10K" },
  { value: "half", label: "Half" },
  { value: "marathon", label: "Marathon" },
] as const;
const ALL_RACES = [...RACES, { value: "none", label: "No race" }] as const;
const LIFTS = [
  { value: "2", label: "2" },
  { value: "3", label: "3" },
  { value: "4", label: "4" },
] as const;

const ALL_LIFTS = [{ value: "0", label: "None" }, ...LIFTS] as const;

type Session = PlannerWeek["days"][number]["sessions"][number];

function drawing({ kind, short }: Session) {
  if (kind === "rest") return "rest-walk";
  if (kind === "hard" || kind === "race") return "run-fast";
  if (kind !== "lift") return "run-easy";
  switch (short) {
    case "Full B":
    case "Upper B":
      return "overhead-press";
    case "Full C":
    case "Upper A":
      return "bench-press";
    case "Lower B":
      return "deadlift";
    default:
      return "squat";
  }
}

/** The minutes are in their own column. Keep the strides on an easy run. */
function sessionName({ kind, name, km }: Session) {
  if (kind === "easy") return name.replace(/^Easy \d+ min/, "Easy run");
  if (kind === "long" && km) return `Long run · ${String(km)} km`;
  return name;
}

/** The same weeks the app's planner prints, including both sessions when
 * a long-distance plan puts a lift and a run on the same day. */
export default function SampleWeek({
  extended = false,
}: {
  extended?: boolean;
}) {
  const [race, setRace] = useState<PlanKey | "none">("10k");
  const [lifts, setLifts] = useState<(typeof ALL_LIFTS)[number]["value"]>("2");
  // With no race, show at least two lifts. Keep the run-only choice for
  // someone who switches back to a race.
  const gymDays = lifts === "0" ? "2" : lifts;
  const week = race === "none" ? LIFTING_ONLY[gymDays] : PLANNER[race][lifts];
  const facts = race === "none" ? null : PLAN_FACTS[race];
  const title = facts
    ? `Week ${String(week.week)} of ${String(facts.weeks)}`
    : `Week ${String(week.week)}`;
  const duration = formatDuration((week.runMinutes + week.liftMinutes) * 60);
  const training = capital(
    [
      week.runs && `${inWords(week.runs)} runs`,
      week.lifts && `${inWords(week.lifts)} lifts`,
    ]
      .filter(Boolean)
      .join(" and ")
  );
  const differentLifts = facts && week.lifts !== facts.liftsAWeek;

  return (
    <section
      id="sample-week"
      tabIndex={-1}
      data-extended={extended ? "" : undefined}
      aria-labelledby="sample-title"
      className="site-container sample-week"
    >
      <div className="sample-choices">
        <p className="font-semibold text-lifting-strong" id="sample-title">
          Sample week
        </p>
        {extended ? (
          <>
            <h2>How would training fit your week?</h2>
            <p className="sample-intro" aria-live="polite" aria-atomic="true">
              {training}, about {duration}.
            </p>
          </>
        ) : (
          <>
            <h2>
              <span>{capital(inWords(week.lifts))} lifts.</span>{" "}
              <span>{capital(inWords(week.runs))} runs.</span>
            </h2>
            <p className="sample-intro">
              Choose a race and the number of gym days to see how your week
              could fit together.
            </p>
          </>
        )}
        <Segmented
          label="Training for"
          options={extended ? ALL_RACES : RACES}
          value={race}
          onChange={setRace}
        />
        <div className="sample-lifts">
          <span aria-hidden="true">Lifts per week</span>
          <Segmented
            label="Lifts per week"
            options={extended && facts ? ALL_LIFTS : LIFTS}
            value={facts ? lifts : gymDays}
            onChange={setLifts}
          />
        </div>
      </div>

      <div className="sample-plan">
        <div
          className="sample-totals"
          aria-live={extended ? "off" : "polite"}
          aria-atomic="true"
        >
          <h3>{title}</h3>
          <p>
            <span className="sr-only">
              {facts?.race ?? "Lifting"}, {training}.{" "}
            </span>
            {facts ? `${String(week.km)} km` : "Lifting"}
            {!extended && ` · ${duration}`}
          </p>
        </div>
        <ol aria-label={`${facts?.race ?? "Lifting"}, ${title}`}>
          {week.days.map(({ key, sessions }) => (
            <li key={key} id={DAY_NAME[key].toLowerCase()}>
              <span className="sample-day">
                <span aria-hidden="true">{DAY_SHORT[key]}</span>
                <span className="sr-only">{DAY_NAME[key]}</span>
              </span>
              <div>
                {sessions.map((session) => (
                  <div className="sample-session" key={session.name}>
                    <img
                      src={`/form-art/${drawing(session)}.webp`}
                      alt=""
                      width={65}
                      height={65}
                      loading="lazy"
                      fetchPriority="low"
                      decoding="async"
                    />
                    <span
                      className={
                        session.kind === "rest"
                          ? "text-muted-foreground"
                          : "font-semibold"
                      }
                    >
                      {sessionName(session)}
                    </span>
                    {session.minutes > 0 && (
                      <span className="sample-time">{session.minutes} min</span>
                    )}
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="sample-more">
        {extended && (
          <p className="mb-2 text-muted-foreground">
            {!facts
              ? "Free, every week of it."
              : facts.free === "whole"
                ? "Free to race day."
                : "The first week of your first longer plan is free. The rest is part of Pro."}
          </p>
        )}
        <SiteLink
          to={sitePage(facts ? PLAN_PAGE[facts.key] : "lifting").path}
          className="site-link"
          aria-describedby={differentLifts ? "sample-example" : undefined}
        >
          {facts
            ? `See the full ${raceIn(facts.race)} plan`
            : "See lifting in Tropos"}
          <ArrowRight aria-hidden="true" size={20} />
        </SiteLink>
        {differentLifts && (
          <p className="site-small text-muted-foreground" id="sample-example">
            Example plan with {inWords(facts.liftsAWeek)} lifts a week.
          </p>
        )}
      </div>
    </section>
  );
}
