import "@/website/tools/toolsPage.css";
import type { CSSProperties, ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import { formatClock } from "@/utils/formatters";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import SiteLayout from "@/website/chrome/SiteLayout";
import SiteLink from "@/website/chrome/SiteLink";
import { grouped } from "@/website/parts/grouped";
import { sitePage } from "@/website/sitePages";
import { listed } from "@/website/tools/listed";
import { EXAMPLES } from "@/website/tools/examples";
import { maxRange } from "@/website/tools/oneRepMax";
import Fan from "@/website/tools/Fan";
import LoadedBar from "@/website/tools/LoadedBar";
import { TOOLS, type ToolKey } from "@/website/tools/toolList";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** The pace calculator's own line, slow to fast (`PaceLadder.tsx`), cut to
 *  the paces this example has. */
const SLOW = 460;
const FAST = 280;

/** 55:00 for 10K, as the paces it sets: the slower, the longer the bar. */
function Paces() {
  const { time, runs } = EXAMPLES.pace;
  return (
    <>
      <p className="tools-figure">
        {time} <small>for 10K</small>
      </p>
      <dl className="tools-paces">
        {runs.map(({ name, band: [fast, slow] }) => (
          <div
            key={name}
            style={
              {
                "--from": `${(((SLOW - slow) / (SLOW - FAST)) * 100).toFixed(2)}%`,
                "--wide": `${(((slow - fast) / (SLOW - FAST)) * 100).toFixed(2)}%`,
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
  const { weight, reps } = EXAMPLES.max;
  const range = maxRange(weight, reps);
  return (
    <>
      <p className="tools-figure">
        {range?.low} <small>to</small> {range?.high} <small>kg</small>
      </p>
      <p>
        From {weight} kg for {reps} reps.
      </p>
      <Fan weight={weight} at={reps} />
    </>
  );
}

function Calories() {
  const { cm, kg, kcal, macros } = EXAMPLES.calories;
  return (
    <>
      <p className="tools-figure">
        {grouped(kcal)} <small>{CALORIE_UNIT}</small>
      </p>
      <p>
        To hold {kg} kg at {cm} cm, training 3 to 5 days a week.
      </p>
      <dl className="tools-macros">
        {macros.map((macro) => (
          <div key={macro.name} style={{ flexGrow: macro.kcal }}>
            <dt>{macro.name}</dt>
            <dd>{macro.grams}g</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Plates() {
  const { kg, perSide } = EXAMPLES.plates;
  return (
    <>
      <p className="tools-figure">
        {kg} <small>kg</small>
      </p>
      <p>{listed(perSide)} kg on each side.</p>
      <LoadedBar perSide={perSide} largest={25} />
    </>
  );
}

const TILES: Record<ToolKey, { ground: string; drawn: ReactNode }> = {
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
          The app’s calculators, free to use
        </SiteHeadline>
        <p className="site-lede mt-5 max-w-[34em] text-muted-foreground">
          Four calculators that use the same sums as the app. What you type
          stays in your browser, and the page’s address keeps it, so you can
          save or send a link.
        </p>
      </div>
      <ul className="site-container tools-grid">
        {TOOLS.map(({ key, name, line }) => {
          const { ground, drawn } = TILES[key];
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
