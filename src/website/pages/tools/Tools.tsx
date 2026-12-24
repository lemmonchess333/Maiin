import "@/website/tools/Tools.css";
import type { CSSProperties, ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import { formatClock } from "@/utils/formatters";
import SiteLayout from "@/website/chrome/SiteLayout";
import SiteLink from "@/website/chrome/SiteLink";
import { grouped } from "@/website/parts/grouped";
import { sitePage } from "@/website/sitePages";
import Fan from "@/website/tools/Fan";
import LoadedBar from "@/website/tools/LoadedBar";
import { calorieAnswer, CALORIE_ADDRESS } from "@/website/tools/calories";
import { MAX_ADDRESS, maxRange } from "@/website/tools/oneRepMax";
import { PACE_ADDRESS, paceAnswer } from "@/website/tools/pace";
import { PLATE_ADDRESS, plateAnswer } from "@/website/tools/plates";
import { TOOLS, type ToolKey } from "@/website/tools/toolList";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** 55:00 for 10K, as the paces it sets: the slower, the longer the bar. */
function Paces() {
  const { race, time } = PACE_ADDRESS.example;
  const paces = paceAnswer(race, time);
  if ("error" in paces) return null;
  const runs = [
    ["Easy", paces.easy],
    ["Marathon", paces.marathon],
    ["Tempo", paces.tempo],
    ["Intervals", paces.interval],
  ] as const;
  return (
    <>
      <p className="tools-figure">
        {time} <small>for 10K</small>
      </p>
      <dl className="tools-paces">
        {runs.map(([name, [fast, slow]]) => (
          <div
            key={name}
            style={
              {
                "--share": ((slow / paces.easy[1]) * 100).toFixed(1),
              } as CSSProperties
            }
          >
            <dt>{name}</dt>
            <dd>
              {formatClock(fast)} to {formatClock(slow)} /km
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** 80 kg for 5, as the range it gives. */
function Max() {
  const { weight, reps } = MAX_ADDRESS.example;
  const range = maxRange(Number(weight), reps);
  return (
    <>
      <p className="tools-figure">
        {range?.low} <small>to</small> {range?.high} <small>kg</small>
      </p>
      <p>
        From {weight} kg for {reps} reps.
      </p>
      <Fan weight={Number(weight)} at={reps} />
    </>
  );
}

function Calories() {
  const day = calorieAnswer(CALORIE_ADDRESS.example);
  if ("none" in day) return null;
  const { cm, weight } = CALORIE_ADDRESS.example;
  return (
    <>
      <p className="tools-figure">
        {grouped(day.targetCalories)} <small>kcal</small>
      </p>
      <p>
        To hold {weight} kg at {cm} cm, training 3 to 5 days a week.
      </p>
      <dl className="tools-macros">
        {(["protein", "carbs", "fat"] as const).map((key) => (
          <div
            key={key}
            style={{ flexGrow: day[key] * (key === "fat" ? 9 : 4) }}
          >
            <dt>{key}</dt>
            <dd>{day[key]}g</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Plates() {
  const { example } = PLATE_ADDRESS;
  const bar = plateAnswer(example);
  if ("problem" in bar) return null;
  return (
    <>
      <p className="tools-figure">
        {bar.total} <small>kg</small>
      </p>
      <p>25, 5 and 1.25 kg on each side.</p>
      <LoadedBar perSide={bar.perSide} largest={25} />
    </>
  );
}

const EXAMPLES: Record<ToolKey, { ground: string; drawn: ReactNode }> = {
  toolPace: { ground: "site-card", drawn: <Paces /> },
  toolMax: { ground: "tools-lavender", drawn: <Max /> },
  toolCalories: { ground: "tools-orange", drawn: <Calories /> },
  toolPlates: { ground: "dark tools-dark", drawn: <Plates /> },
};

/** troposfit.com/tools: the four calculators, each shown at work. */
export default function Tools() {
  usePageHead(sitePageHead(sitePage("tools")));
  return (
    <SiteLayout>
      <div className="site-container pb-10 pt-10 md:pb-14 md:pt-16">
        <SiteHeadline className="max-w-[11em]">
          The sums Tropos does, free to use
        </SiteHeadline>
        <p className="site-lede mt-5 max-w-[34em] text-muted-foreground">
          Four calculators that use the same sums as the app. What you type
          stays in your browser, and the page’s address keeps it, so you can
          save or send a link.
        </p>
      </div>
      <ul className="site-container tools-grid">
        {TOOLS.map(({ key, name, line }) => {
          const { ground, drawn } = EXAMPLES[key];
          return (
            <li key={key} data-tool={key}>
              <article className={`tools-tile ${ground}`}>
                <h2>
                  <SiteLink to={sitePage(key).path}>
                    {name}
                    <ArrowRight className="size-6" aria-hidden="true" />
                  </SiteLink>
                </h2>
                <p>{line}</p>
                <div className="tools-drawn">{drawn}</div>
              </article>
            </li>
          );
        })}
      </ul>
      <div className="h-20 md:h-32" />
      <GetTheApp
        title="Or let the app do them"
        line="Tropos works these out as you go: paces in every run, plates for every set, a calorie target from day 1."
        badge
      />
    </SiteLayout>
  );
}
