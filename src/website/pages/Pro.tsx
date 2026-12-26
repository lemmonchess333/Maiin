import "@/website/pages/Pro.css";
import { useLocation } from "react-router-dom";
import { CircleCheck } from "lucide-react";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import { FREE_DAYS } from "@/website/copy";
import FreePro from "@/website/parts/FreePro";
import PriceCard from "@/website/parts/PriceCard";
import Questions from "@/website/parts/Questions";
import SportPhoto from "@/website/parts/SportPhoto";
import Differences from "@/website/pro/Differences";
import FreeWeek from "@/website/pro/FreeWeek";
import { LINES } from "@/website/pro/lines";
import { QUESTIONS } from "@/website/pro/questions";
import { normalisePath, sitePage } from "@/website/sitePages";
import { WEB_SELLING } from "@/website/switches";
import { useLandingContext } from "@/website/useLandingContext";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/**
 * troposfit.com/pro: the reason and the price on one screen, the six
 * things Pro changes under one switch, the free days as a calendar, every
 * line of both, and what a lifter who never photographs a meal gets.
 *
 * Prices are the app's own plans (`proPlans.ts`), the figures its own
 * planner's (`data/`). Buying by card is one line on the price card and
 * two answers, and only with the owner's switches (`switches.ts`).
 */
export default function Pro() {
  const { pathname } = useLocation();
  // At the app's old Pro address (`/upgrade`) the page names /pro as its
  // canonical copy and asks not to be indexed itself.
  usePageHead({
    ...sitePageHead(sitePage("pro")),
    noindex: normalisePath(pathname) !== "/pro",
  });
  const { note } = useLandingContext();
  return (
    <SiteLayout>
      <section className="pro-opening site-container">
        <div className="pro-opening-says">
          {note === "checkoutDone" && (
            <div
              role="status"
              className="site-card mb-6 flex items-start gap-3 p-4 text-base"
            >
              <CircleCheck
                className="size-5 shrink-0 mt-0.5 text-success-strong"
                aria-hidden="true"
              />
              <span>
                If you just paid, Pro is on for your account in the Tropos app.
              </span>
            </div>
          )}
          <SiteHeadline>
            Your plan is free. <span className="xl:block">Pro fits it</span>{" "}
            <span className="xl:block">closer to you.</span>
          </SiteHeadline>
          <p className="site-lede mt-4 text-muted-foreground md:mt-6">
            Training costs nothing in Tropos. Pro moves your calorie target with
            your weight, takes race plans past 10K and keeps every chart.
          </p>
        </div>
        <PriceCard web={WEB_SELLING} className="pro-opening-price" />
        <SportPhoto
          name="home-pull-pull-up"
          alt="A woman at the top of a pull-up, from behind."
          sizes="(min-width: 1200px) 600px, (min-width: 768px) 300px, 100vw"
          focus="50% 22%"
          priority
          className="pro-opening-photo site-picture"
        />
      </section>

      <Differences />
      <FreeWeek />

      <section className="site-section" aria-labelledby="line-by-line">
        <div className="site-container">
          <h2 id="line-by-line" className="site-h2 mb-4">
            Line by line
          </h2>
          <FreePro
            groups={LINES}
            caption="What Tropos does on Free and on Pro"
          />
        </div>
      </section>

      <section className="site-lavender" aria-labelledby="only-lift">
        <div className="pro-lifter">
          <div>
            <h2 id="only-lift" className="site-h2">
              If you only lift
            </h2>
            <p className="site-lede mt-4 text-muted-foreground md:mt-6">
              <b className="font-semibold text-foreground">
                Your plan, your log and your next weights are free,
              </b>{" "}
              and paying changes nothing about them.
            </p>
            <p className="site-lede mt-4 text-muted-foreground">
              <b className="font-semibold text-foreground">
                What Pro gives a lifter is the long view:
              </b>{" "}
              every lift charted back to your first session, twelve weeks of
              your score, and a calorie target that follows your weight while
              you build or cut.
            </p>
          </div>
          <SportPhoto
            name="home-legs-front-squat"
            alt="A man under a barbell in a front squat."
            sizes="(min-width: 1024px) 50vw, 100vw"
            focus="50% 16%"
          />
        </div>
      </section>

      <Questions title="Before you pay" items={QUESTIONS} />

      <GetTheApp
        title="Start with the free plan"
        line={`If you want Pro later, a new subscriber’s ${String(FREE_DAYS)} free days begin inside the app.`}
      />
    </SiteLayout>
  );
}
