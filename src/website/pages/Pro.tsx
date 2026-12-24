import { useLocation } from "react-router-dom";
import { CircleCheck } from "lucide-react";
import { FREE_KEEPS, PRO_INCLUDES } from "@/components/paywall/proIncludesCopy";
import { TRIAL_DAYS } from "@/lib/proPlans";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import { normalisePath, sitePage } from "@/website/sitePages";
import { useLandingContext } from "@/website/useLandingContext";
import { sitePageHead, usePageHead } from "@/website/usePageHead";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import PriceCard from "@/website/parts/PriceCard";
import Questions from "@/website/parts/Questions";
import { WEB_ACCOUNT, WEB_SELLING } from "@/website/switches";

/** Questions a visitor asks before subscribing, answered from the app's
 *  own terms (`proPlans.ts`, `proIncludesCopy.ts`). */
const QUESTIONS = [
  {
    q: "Do I need Pro to use Tropos?",
    a: FREE_KEEPS,
  },
  {
    q: "How does the free trial work?",
    a: `New subscribers get ${TRIAL_DAYS} days free. Payment is taken from your Apple Account when the trial ends. Cancel at least 24 hours before it ends and you pay nothing.`,
  },
  {
    q: "How do I cancel?",
    a: "In your Apple Account’s subscriptions on your iPhone, at least 24 hours before the current period ends.",
  },
  // Off, the page says nothing about cards; on, the price card does.
  ...(WEB_ACCOUNT
    ? []
    : [
        {
          q: "Can I buy Pro on this website?",
          a: "Not yet. Pro is sold in the Tropos app, through the App Store.",
        },
      ]),
];

/**
 * troposfit.com/pro: what Pro adds, in the Pro page's own list
 * (`PRO_INCLUDES`), what stays free (`FREE_KEEPS`), and the price as the
 * app states it (`PRO_PLANS`, the pound prices the paywall shows until the
 * App Store's arrive). Buying by card is one line on the price card, and
 * only with the owner's switch (`switches.ts`).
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
      <section className="site-container grid gap-10 pt-8 pb-14 lg:grid-cols-[1.25fr_1fr] lg:items-start lg:gap-16 lg:pt-14 lg:pb-24">
        <div>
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
            Your plan is free. Pro fits it closer to you.
          </SiteHeadline>
          <p className="site-lede mt-6 max-w-[32em] text-muted-foreground">
            Training costs nothing in Tropos. Pro moves your calorie target with
            your weight, takes race plans past 10K and keeps every chart.
          </p>
        </div>
        <PriceCard web={WEB_SELLING} className="w-full max-w-[520px]" />
      </section>

      <section className="site-white site-section" aria-labelledby="pro-adds">
        <div className="site-container grid gap-10 lg:grid-cols-[1fr_1.25fr] lg:gap-16">
          <h2 id="pro-adds" className="site-h2">
            What Pro adds
          </h2>
          <ul>
            {PRO_INCLUDES.map((line) => (
              <li
                key={line}
                className="flex gap-3 border-t border-border py-4 first:border-0 first:pt-0"
              >
                <CircleCheck
                  className="size-5 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Questions title="Before you pay" items={QUESTIONS} />

      <GetTheApp
        title="Try Pro in the app"
        line={`Download Tropos, set up your plan, and start the ${TRIAL_DAYS}-day free trial in the app when you want it.`}
      />
    </SiteLayout>
  );
}
