import { ArrowRight } from "lucide-react";
import { SCAN_DEMO_RESULT as SCAN } from "@/components/paywall/scanDemoResult";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import SiteLink from "@/website/chrome/SiteLink";
import { AI_READS_A_DAY, PHOTO_WORDS } from "@/website/copy";
import { TARGET_LINE } from "@/website/data/pro";
import { inWords } from "@/website/home/facts";
import PlatePhoto from "@/website/parts/PlatePhoto";
import { grouped } from "@/website/parts/grouped";
import { gramsWords } from "@/website/parts/portionWords";
import { sitePage } from "@/website/sitePages";

const { burns, weeks } = TARGET_LINE;
const LAST = weeks[weeks.length - 1];
/** A little under the free line, and a little over the highest week. */
const LOW = Math.min(...weeks.map((week) => week.free)) - 70;
const HIGH = Math.max(burns, ...weeks.map((week) => week.pro)) + 45;
const WIDE = 600;
const TALL = 260;
const x = (i: number) => (i / weeks.length) * WIDE;
const y = (kcal: number) => ((HIGH - kcal) / (HIGH - LOW)) * TALL;
/** A target holds for its week, so the line is steps. */
const steps = (of: "free" | "pro") =>
  weeks
    .map(
      (week, i) =>
        `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(week[of]).toFixed(1)}H${x(i + 1).toFixed(1)}`
    )
    .join("");

/** What Pro adds to a day of food: a target that moves, and a photo read. */
export default function WithPro() {
  return (
    <section
      className="dark site-dark site-section"
      aria-labelledby="pro-title"
    >
      <div className="site-container food-pro">
        <div className="food-pro-words">
          <h2 id="pro-title" className="site-h2">
            A target that adapts, with Pro
          </h2>
          <p className="site-lede mt-4 text-muted-foreground">
            After 14 days of logging, your target follows what you eat and how
            your weight moves.
          </p>
          <SiteLink to={sitePage("pro").path} className="site-link mt-6">
            See what Pro adds
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </div>
        <figure className="target-line">
          <svg
            viewBox={`0 0 ${String(WIDE)} ${String(TALL)}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`Over ${inWords(weeks.length)} weeks the free target is ${grouped(LAST.free)} ${CALORIE_UNIT}. Pro’s moves to ${grouped(LAST.pro)}, near the ${grouped(burns)} this person burns.`}
          >
            <line
              className="target-burns"
              x1="0"
              x2={WIDE}
              y1={y(burns)}
              y2={y(burns)}
            />
            <path className="target-free" d={steps("free")} />
            <path className="target-pro" d={steps("pro")} />
          </svg>
          <figcaption>
            <p data-line="pro">
              <b>{grouped(LAST.pro)}</b> {CALORIE_UNIT} with Pro in week{" "}
              {LAST.week}
            </p>
            <p data-line="free">
              <b>{grouped(LAST.free)}</b> {CALORIE_UNIT} on free
            </p>
            <p data-line="burns">What this person burns</p>
            <p className="site-small text-muted-foreground">
              An example with no race booked, for someone who burns more than
              the formula says.
            </p>
          </figcaption>
        </figure>

        <figure className="photo-read">
          <span className="photo-read-frame">
            <PlatePhoto
              alt="A plate of rigatoni with basil, close up."
              sizes="(min-width: 768px) 680px, 140vw"
            />
          </span>
          <figcaption className="site-card">
            <p className="photo-read-head">
              <b>{SCAN.title}</b>
              <span>
                <b>{SCAN.calories}</b> {CALORIE_UNIT}
              </span>
            </p>
            <ul>
              {SCAN.items.map((item) => (
                <li key={item.name}>
                  <span>
                    {item.name}{" "}
                    <span className="text-muted-foreground">
                      {gramsWords(item.portion)}
                    </span>
                  </span>
                  <span>
                    {item.calories} {CALORIE_UNIT}
                  </span>
                </li>
              ))}
            </ul>
            <p className="site-small text-muted-foreground">
              An example. You check it before it’s logged.
            </p>
          </figcaption>
        </figure>
        <div className="food-pro-words">
          <h2 className="site-h2">A photo of the meal, with Pro</h2>
          <p className="site-lede mt-4 text-muted-foreground">
            A plate, a label or a longer description, up to {AI_READS_A_DAY} a
            day.
          </p>
          <p className="mt-4 max-w-[32em] text-muted-foreground">
            {PHOTO_WORDS}
          </p>
        </div>
      </div>
    </section>
  );
}
