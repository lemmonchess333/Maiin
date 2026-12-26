import "./Social.css";
import { FREE_TO_DOWNLOAD } from "@/website/downloadLines";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import SportOpening from "@/website/lifting/SportOpening";
import SportPhoto from "@/website/parts/SportPhoto";
import later from "@/website/parts/later";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const Rest = later("social-rest", () => import("@/website/social/Rest"));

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
      <div className="social-opening">
        <SportOpening
          word="Social"
          tone="ink"
          title="Train with the people you know"
          lede="Plan Saturday’s run together, race a stretch you both know, and keep the week in front of the few people who’ll ask about it."
          screen={{
            name: "circle",
            from: 0.165,
            shape: "1.07",
            alt: "A Circle called Riverside runners, its five members by name, and a button for the weekly focus.",
          }}
          note="A Circle in the app. Example names."
          picture={
            <SportPhoto
              name="home-run-street-crew"
              alt="Three women running down a stone street."
              sizes="(min-width: 1200px) 700px, (min-width: 768px) 50vw, 100vw"
              focus="50% 46%"
              priority
            />
          }
        />
      </div>
      <Rest />
      <GetTheApp
        title="Bring someone with you"
        line={`${FREE_TO_DOWNLOAD} Set up your plan, then send a friend your invite link.`}
        badge
        next={{ to: sitePage("racePlans").path, label: "See the race plans" }}
      />
    </SiteLayout>
  );
}
