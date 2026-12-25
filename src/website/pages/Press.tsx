import "./Press.css";
import { PRO_PLANS, TRIAL_DAYS, getInlinePriceSummary } from "@/lib/proPlans";
import { DOWNLOAD_LINE } from "@/website/downloadLines";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import CopyText from "@/website/press/CopyText";
import later from "@/website/parts/later";
import { BEFORE_RELEASE } from "@/website/switches";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";
import PageOpening from "@/website/blocks/PageOpening";

/** The paragraph to quote, short and long, in the App Store listing's
 *  words (docs/app-store/listing.md). */
const SHORT =
  "Tropos is an iPhone app that plans lifting, running and food together. It builds a weekly plan of lift sessions and runs around the days you can train, and works out a daily calorie target from your numbers.";
const LONG = [
  "Tell Tropos your goal, the days you can train, your equipment and your experience. It plans lift sessions for those days, fits your runs around them, and suggests the next step from what you log: each lift starts from what you did last time, and race plans for 5K to marathon are built back from race day.",
  "Food is logged by typing a meal, searching or scanning a barcode, against a daily calorie target with protein, carbs and fat. People share sessions with their followers, train together in Circles of up to 8, and join challenges, Spaces for races and a weekly league scored against their own plan. Tropos Pro adds photo food logging, a calorie target that adapts to what you log and weigh, and plans for a half marathon or longer.",
];

const FACTS: readonly [string, string][] = [
  ["Name", "Tropos"],
  ["What it is", "A lifting, running and food planner"],
  ["Platform", "iPhone, iOS 15.4 or later"],
  ...(BEFORE_RELEASE ? [["Released", "Not yet"] as [string, string]] : []),
  ["Category", "Health & Fitness"],
  [
    "Price",
    `${DOWNLOAD_LINE} Tropos Pro is ${getInlinePriceSummary(PRO_PLANS)} in the UK, with a ${TRIAL_DAYS}-day free trial for new subscribers. There are no adverts on any plan.`,
  ],
  ["Website", "troposfit.com"],
  ["Press contact", "support@troposfit.com, with “Press” in the subject"],
];
const Downloads = later(
  "press-downloads",
  () => import("@/website/press/Downloads")
);

/**
 * troposfit.com/press: MacroFactor's press kit's shape (research.md): the
 * facts, the paragraph to quote, the app's screens, a table of the plans,
 * the logo files one by one, the colours and who to ask. The site's
 * photographs are not offered: their Unsplash+ licence is Tropos’s, not a
 * publication's.
 */
export default function Press() {
  usePageHead(sitePageHead(sitePage("press")));
  return (
    <SiteLayout>
      <PageOpening
        title="Writing about Tropos"
        lede="The facts, a paragraph to quote, the app’s screens and the logo. Use them as they are, and ask if you need something else."
      />

      <section
        className="site-white site-section"
        aria-labelledby="press-facts"
      >
        <div className="site-container press-facts">
          <div>
            <h2 id="press-facts" className="site-h2">
              The facts
            </h2>
            <dl>
              {FACTS.map(([term, value]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <h2 className="site-h2">In a paragraph</h2>
            <CopyText label="Short" text={[SHORT]} />
            <CopyText label="Long" text={LONG} />
          </div>
        </div>
      </section>

      <Downloads />

      <GetTheApp title="Try it before you write" badge />
    </SiteLayout>
  );
}
