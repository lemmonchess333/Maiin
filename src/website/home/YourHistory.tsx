import { ArrowRight } from "lucide-react";
import SiteLink from "@/website/chrome/SiteLink";
import { sitePage } from "@/website/sitePages";

/** What the app reads from the apps someone used before it. */
export default function YourHistory() {
  return (
    <section className="site-section" aria-labelledby="history-title">
      <div className="site-container">
        <h2 id="history-title" className="site-h2">
          Bring what you’ve already logged
        </h2>
        <p className="your-history">
          <i data-of="run" className="text-running" aria-hidden="true" /> Runs
          from <b>Strava</b>, <b>Garmin</b> and <b>Coros</b> files.{" "}
          <i data-of="lift" className="text-lifting" aria-hidden="true" /> Lifts
          from <b>Hevy</b> and <b>Strong</b>.{" "}
          <i data-of="food" className="text-nutrition" aria-hidden="true" />{" "}
          Meals from <b>MyFitnessPal</b>, <b>Cronometer</b> and <b>Lose It!</b>.{" "}
          <i data-of="weight" className="text-foreground" aria-hidden="true" />{" "}
          Weight from <b>Happy Scale</b>, <b>Withings</b> and <b>Renpho</b>.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-2">
          <p className="site-lede text-muted-foreground">
            Open the file the other app exports. Everything you log in Tropos
            can be exported too.
          </p>
          <SiteLink to={sitePage("history").path} className="site-link">
            How importing works
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </div>
      </div>
    </section>
  );
}
