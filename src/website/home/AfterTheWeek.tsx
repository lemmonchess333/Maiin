import { ArrowRight } from "lucide-react";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLink from "@/website/chrome/SiteLink";
import { PHOTO_WORDS, PRICES } from "@/website/copy";
import { FACTS } from "@/website/data/facts";
import Closer from "@/website/home/Closer";
import FreeAndPro from "@/website/home/FreeAndPro";
import CoverWord from "@/website/parts/CoverWord";
import Questions from "@/website/parts/Questions";
import { sitePage } from "@/website/sitePages";
import { BEFORE_RELEASE } from "@/website/switches";

const QUESTIONS = [
  {
    q: "Is it free?",
    a: `Yes. The plan, the workout log, GPS runs, 5K and 10K race plans and the food log are free, with no adverts, and so is the first week of your first longer plan. Pro is ${PRICES.monthly} a month or ${PRICES.yearly} a year.`,
  },
  {
    q: "Do I have to do all three?",
    a: "No. Use one, two or all three. A plan can be lifting only, running only or both.",
  },
  {
    q: "Does it work with Apple Watch?",
    a: "There is no Watch app. Tropos records runs on your iPhone.",
  },
  {
    q: "Is there an Android app?",
    a: `No. Tropos is an iPhone app, for iOS ${FACTS.iosVersion} or later.`,
  },
  {
    q: "What happens to my data?",
    a: (
      <>
        It isn’t sold, and you can export it or delete your account whenever you
        like. The{" "}
        <SiteLink to={sitePage("privacy").path} className="site-inline-link">
          Privacy Policy
        </SiteLink>{" "}
        lists the few records that are kept. If you photograph a meal with Pro:{" "}
        {PHOTO_WORDS.charAt(0).toLowerCase()}
        {PHOTO_WORDS.slice(1)}
      </>
    ),
  },
];

/** Home past Sunday: a week closer to the visitor's own, what is free, what
 *  they have already logged, the questions and the way out. */
export default function AfterTheWeek() {
  return (
    <>
      <Closer />
      <FreeAndPro />

      <div className="site-container already">
        <p className="site-lede text-muted-foreground">
          <b>Already logging somewhere else?</b> Bring your runs, lifts, meals
          and weight with you.{" "}
          <SiteLink to={sitePage("history").path} className="site-link">
            Which apps it reads
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </p>
      </div>

      <Questions
        title="Before you download"
        items={QUESTIONS}
        className="site-section--join"
      >
        <SiteLink to={sitePage("help").path} className="site-link">
          Something else? Help
          <ArrowRight className="size-[18px]" aria-hidden="true" />
        </SiteLink>
      </Questions>

      <GetTheApp
        title={
          <>
            See you
            <CoverWord
              as="span"
              word="Monday"
              tone="white"
              className="see-you"
            />
          </>
        }
        line={`${BEFORE_RELEASE ? "" : "Or start today. "}Setup takes a few questions, and your first week is ready at the end of them.`}
      />
    </>
  );
}
