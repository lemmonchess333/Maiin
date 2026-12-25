import { useState, type ReactNode } from "react";
import { clsx } from "clsx";
import { AI_READS_A_DAY, PHOTO_WORDS } from "@/website/copy";
import Segmented from "@/website/parts/Segmented";
import CarbsTile from "@/website/pro/CarbsTile";
import ChartsTile from "@/website/pro/ChartsTile";
import MealTile from "@/website/pro/MealTile";
import RacePlanTile from "@/website/pro/RacePlanTile";
import ReadinessTile from "@/website/pro/ReadinessTile";
import Swap from "@/website/pro/Swap";
import TargetTile from "@/website/pro/TargetTile";

type Side = "free" | "pro";
const SIDES = [
  { value: "free", label: "Free" },
  { value: "pro", label: "Pro" },
] as const;

interface Difference {
  title: string;
  free: string;
  pro: string;
  picture: ReactNode;
  className: string;
}

/** Pro's six jobs (`PRO_JOB_LINES`), ordered for someone who never
 *  photographs a meal. */
const DIFFERENCES: readonly Difference[] = [
  {
    title: "Your calorie target",
    free: "Worked out on day one from your details.",
    pro: "Reset each week from your weight and what you ate. It starts after 14 days of logging.",
    picture: <TargetTile />,
    className: "lg:col-span-7",
  },
  {
    title: "Race plans",
    free: "5K and 10K to race day. Longer plans for week 1.",
    pro: "Half marathon, marathon and ultra, every week.",
    picture: <RacePlanTile />,
    className: "lg:col-span-5",
  },
  {
    title: "How far back charts go",
    free: "The last 3 months of every chart.",
    pro: "Back to your first session, with 12 weeks of your score and what moved it.",
    picture: <ChartsTile />,
    className: "lg:col-span-6",
  },
  {
    title: "Logging a meal",
    free: "Type it, search for it or scan the barcode.",
    pro: `Or photograph it. Up to ${String(AI_READS_A_DAY)} reads a day, labels and longer descriptions included.`,
    picture: <MealTile />,
    className: "lg:col-span-6",
  },
  {
    title: "Carbs through the week",
    free: "The same each day of an ordinary week.",
    pro: "More on the days you train hardest, at the same calories.",
    picture: <CarbsTile />,
    className: "lg:col-span-6",
  },
  {
    title: "Readiness",
    free: "Read from your training.",
    pro: "And from your sleep and heart rate in Apple Health.",
    picture: <ReadinessTile />,
    className: "lg:col-span-6",
  },
];

/**
 * One switch and the six things it changes, drawn rather than ticked off.
 * The page arrives on Pro. The radio does the changing in CSS (`Swap`);
 * the script only says which side is showing.
 */
export default function Differences() {
  const [side, setSide] = useState<Side>("pro");
  const [said, setSaid] = useState("");
  return (
    <section
      id="compare"
      className="pro-differences site-section site-section--join"
      aria-labelledby="differences"
    >
      <div className="site-container">
        <h2 id="differences" className="site-h2 max-w-[13em]">
          Six things. Five of them never ask for a photo.
        </h2>
        <p className="site-lede mt-4 max-w-[34em] text-muted-foreground md:mt-6">
          Move the switch. These six change, and everything else in the app is
          the same on both.
        </p>
      </div>
      <div className="mt-6 md:mt-8">
        <div className="pro-switch">
          <div className="site-container">
            <Segmented
              label="Show the app with"
              options={SIDES}
              value={side}
              onChange={(next: Side) => {
                setSide(next);
                setSaid(next === "pro" ? "Showing Pro." : "Showing Free.");
              }}
            />
            <p role="status" className="sr-only">
              {said}
            </p>
          </div>
        </div>
        <div className="site-container">
          <div className="pro-tiles">
            {DIFFERENCES.map((d) => (
              <article
                key={d.title}
                className={clsx("site-card pro-tile", d.className)}
              >
                <h3 className="site-h3">{d.title}</h3>
                <Swap
                  className="pro-tile-says"
                  free={<p>{d.free}</p>}
                  pro={<p>{d.pro}</p>}
                />
                <div className="pro-tile-picture">{d.picture}</div>
              </article>
            ))}
          </div>
          <div className="site-small mt-6 space-y-1 text-muted-foreground">
            <p>Example figures. The race plan is the app’s own.</p>
            <p>Meal photos: {PHOTO_WORDS}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
