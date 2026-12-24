import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";
import PageOpening from "@/website/blocks/PageOpening";

/** How Tropos treats the people who use it, each true of the app on main
 *  and said in its own terms (the Privacy Policy, Food9, the league's
 *  scoring, the house voice). */
const PROMISES = [
  {
    title: "Your numbers against your own",
    body: "A week is measured against your plan and your usual week, and a league against your own plan, not against people who train twice as much.",
  },
  {
    title: "Meal photos are stored only on your phone",
    body: "A photo goes to Google’s Gemini to be read only once you’ve said yes, and Tropos keeps it on your phone, never on a server.",
  },
  {
    title: "No adverts, and your data is not sold",
    body: "Tropos shows no adverts and does not use your data for advertising. The Privacy Policy says what is collected and why.",
  },
  {
    title: "A missed day is just a day",
    body: "A lift you miss waits for your next lift day, and a planned rest day keeps your streak going.",
  },
] as const;

/**
 * troposfit.com/about: what Tropos is for, how it treats people and who
 * runs it (the operator the Terms name, section 12).
 */
export default function About() {
  usePageHead(sitePageHead(sitePage("about")));
  return (
    <SiteLayout>
      <PageOpening
        title="Why lifting, running and food share one plan"
        lede={
          <>
            A lifting app plans your lifts, a running app plans your runs and a
            food app counts your calories, and none of them knows about the
            others. Tropos is one plan for all three: your lifts on the days you
            choose, your runs fitted around them, and a calorie target for your
            goal. It is an iPhone app.
          </>
        }
      />

      <section className="site-section" aria-labelledby="about-promises">
        <div className="site-container grid gap-8 md:grid-cols-[1fr_1.6fr] md:gap-12">
          <div>
            <h2 id="about-promises" className="site-h2">
              How Tropos treats you
            </h2>
          </div>
          <ul className="border-t border-border/60 divide-y divide-border/60">
            {PROMISES.map((promise) => (
              <li key={promise.title} className="py-6 first:pt-4">
                <h3 className="text-lg font-bold">{promise.title}</h3>
                <p className="mt-2 text-base text-muted-foreground max-w-[38rem]">
                  {promise.body}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="site-section" aria-labelledby="about-who">
        <div className="site-container max-w-[48rem]">
          <h2 id="about-who" className="site-h2">
            Who runs it
          </h2>
          <p className="site-lede mt-4 text-muted-foreground">
            Tropos is operated by Myles Kennedy. Questions, ideas and problems
            go to{" "}
            <a
              href="mailto:support@troposfit.com"
              className="font-semibold text-foreground underline underline-offset-4"
            >
              support@troposfit.com
            </a>
            .
          </p>
        </div>
      </section>

      <GetTheApp badge />
    </SiteLayout>
  );
}
