import "./BringYourHistory.css";
import AppScreen from "@/website/parts/AppScreen";
import { FREE_TO_DOWNLOAD } from "@/website/downloadLines";
import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { shows } from "@/website/claims";
import ComingFrom from "@/website/history/ComingFrom";
import { EXPORTS } from "@/website/history/files";
import { SCREENS } from "@/website/screens";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const STEPS = [
  {
    title: "Export it there",
    line: "Look for export in the other app’s settings, or on its website, and save the file to your iPhone.",
  },
  {
    title: "Open Tropos’s settings",
    line: "Account, then Import & export data.",
  },
  {
    title: "Choose the file",
    line: "Each kind has a row of its own, so runs go to runs and meals to meals.",
  },
  {
    title: "Check the count",
    line: "Tropos says how many it added. A run you already have isn’t added twice.",
  },
] as const;

/** troposfit.com/bring-your-history: what Tropos reads from other apps’
 *  files, how to bring one in, and how to take everything out again. */
export default function BringYourHistory() {
  usePageHead(sitePageHead(sitePage("history")));
  return (
    <SiteLayout>
      <div className="bring-opening">
        <PageOpening
          title="Bring what you’ve already logged"
          lede="Your runs, lifts, weight and meals can come with you, from the files your other apps export."
        />
      </div>
      <ComingFrom />
      <section className="site-dark dark site-section" aria-labelledby="bring">
        <div className="site-container bring-steps">
          <AppScreen {...SCREENS["import-count"]} />
          <div>
            <h2 id="bring" className="site-h2">
              Four steps, on your iPhone
            </h2>
            <ol>
              {STEPS.map((step) => (
                <li key={step.title}>
                  <h3 className="site-h3">{step.title}</h3>
                  <p className="text-muted-foreground">{step.line}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
      {shows("healthRuns") && (
        <section
          className="site-lavender site-section"
          aria-labelledby="bring-health"
        >
          <div className="site-container bring-head">
            <h2 id="bring-health" className="site-h2">
              Runs from Apple Health
            </h2>
            <p className="site-lede text-muted-foreground">
              Say yes once and runs from your other apps are added as they
              arrive. They come without a route or splits.
            </p>
          </div>
        </section>
      )}
      <section className="site-section" aria-labelledby="bring-out">
        <div className="site-container">
          <div className="bring-head">
            <h2 id="bring-out" className="site-h2">
              And out again
            </h2>
            <p className="site-lede text-muted-foreground">
              The same screen exports everything you’ve logged, free or Pro. The
              one big file can be read back into Tropos.
            </p>
          </div>
          <ul className="bring-files">
            {EXPORTS.map((one) => (
              <li key={one.what} className="site-card">
                <span className="bring-type">.{one.file}</span>
                <b>{one.what}</b>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-muted-foreground">
            A run with a route can also be saved as GPX or TCX, from its own
            page.
          </p>
        </div>
      </section>
      <GetTheApp
        title="Start from where you are"
        line={`${FREE_TO_DOWNLOAD} Bring your files in whenever you like, before your first session or after it.`}
        badge
      />
    </SiteLayout>
  );
}
