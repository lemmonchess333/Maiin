import "@/website/tools/tools.css";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import TwoTone from "@/website/parts/TwoTone";
import { sitePage } from "@/website/sitePages";
import MaxTool from "@/website/tools/MaxTool";
import OtherTools from "@/website/tools/OtherTools";
import TheSum from "@/website/tools/TheSum";
import ToolOpening from "@/website/tools/ToolOpening";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** Reps to failure at three quarters of a max, the fewest and the most of
 *  the lifters measured (`OneRepMaxRange` in `src/lib/analytics.ts`). */
const LIFTERS = [
  { name: "One lifter", reps: 7 },
  { name: "Another", reps: 24 },
] as const;

/** troposfit.com/tools/one-rep-max. */
export default function OneRepMax() {
  usePageHead(sitePageHead(sitePage("toolMax")));
  return (
    <SiteLayout>
      <ToolOpening title="Your one-rep max, as a range">
        One set tells you roughly what you could lift once. The more reps it
        had, the less it can say, so the range widens and then stops.
      </ToolOpening>
      <MaxTool />
      <section className="site-section" aria-labelledby="why-a-range">
        <div className="site-container grid gap-10 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <div>
            <h2 id="why-a-range" className="site-h2 max-w-[9em]">
              Why it isn’t one number
            </h2>
            <p className="site-lede mt-5 text-muted-foreground">
              Give a room of lifters three quarters of their own max and ask for
              every rep they have. Some stop at 7. Some reach 24. A set of 10
              can’t tell you which you are.
            </p>
          </div>
          <div className="tool-dots">
            {LIFTERS.map(({ name, reps }) => (
              <div key={name}>
                <p>
                  <b>{reps} reps</b>{" "}
                  <span className="text-muted-foreground">
                    {name}, at 75% of a max
                  </span>
                </p>
                <span aria-hidden="true">
                  {Array.from({ length: reps }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>
              </div>
            ))}
            <p className="site-small text-muted-foreground">
              From Brad Schoenfeld, Science and Development of Muscle
              Hypertrophy, second edition.
            </p>
          </div>
        </div>
      </section>
      <TheSum
        title="How the range is worked out"
        steps={[
          {
            name: "The middle",
            what: "Epley’s formula: the weight, plus a thirtieth of it for every rep.",
          },
          {
            name: "2 to 6 reps",
            what: "5% either way. If you want one number to plan from, use a set in here.",
          },
          { name: "7 to 10 reps", what: "10% either way." },
          { name: "11 to 15 reps", what: "20% either way." },
          {
            name: "16 and up",
            what: "No answer. A wider range would still leave you reading the middle of it. The widths are our judgement, set against measured lifters, not a law.",
          },
        ]}
      >
        <TwoTone lead="In the app, your bests show a range too.">
          The best set of each weighted lift has it underneath, from the same
          sum, and a set of 16 or more has none.
        </TwoTone>
      </TheSum>
      <OtherTools here="toolMax" />
      <GetTheApp
        title="Skip the sums"
        line="Tropos starts every set from your last one, and adds reps, then weight, when you’ve earned it."
        next={{ to: "/lifting", label: "See lifting" }}
        badge
      />
    </SiteLayout>
  );
}
