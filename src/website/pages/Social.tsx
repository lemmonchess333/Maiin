import "./Social.css";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import CoverWord from "@/website/parts/CoverWord";
import SportPhoto from "@/website/parts/SportPhoto";
import { sitePage } from "@/website/sitePages";
import Challenges from "@/website/social/Challenges";
import CircleOfEight from "@/website/social/CircleOfEight";
import League from "@/website/social/League";
import RaceAStretch from "@/website/social/RaceAStretch";
import RaceSpaces from "@/website/social/RaceSpaces";
import SendACard from "@/website/social/SendACard";
import WhoSees from "@/website/social/WhoSees";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/**
 * troposfit.com/social: the people you train with, nearest first. A Circle
 * and its run on Saturday, a stretch raced against the people you follow,
 * your race's Space, challenges, the league, then who sees what and a card
 * for someone outside it. Each is worked on the page, and everyone named is
 * made up.
 */
export default function Social() {
  usePageHead(sitePageHead(sitePage("social")));
  return (
    <SiteLayout>
      <section className="social-opening site-container">
        <CoverWord word="Social" tone="ink" as="p" className="social-word" />
        <div className="social-words">
          <SiteHeadline className="site-h1--named">
            Train with the people you know
          </SiteHeadline>
          <p className="site-lede mt-4 max-w-[30em] text-muted-foreground md:mt-5">
            Plan Saturday’s run together, race a stretch you both know, and keep
            the week in front of the few people who’ll ask about it.
          </p>
        </div>
        <SportPhoto
          name="home-run-street-crew"
          alt="Three women running down a stone street."
          sizes="(min-width: 1200px) 700px, (min-width: 768px) 50vw, 100vw"
          focus="50% 46%"
          priority
          className="social-photo"
        />
      </section>
      <CircleOfEight />
      <RaceAStretch />
      <RaceSpaces />
      <Challenges />
      <League />
      <WhoSees />
      <SendACard />
      <GetTheApp
        title="Bring someone with you"
        line="Tropos is free to download. Set up your plan, then send a friend your invite link."
        badge
        next={{ to: sitePage("racePlans").path, label: "See the race plans" }}
      />
    </SiteLayout>
  );
}
