import friends from "@/assets/plan/plan-starter-cover.webp";
import { Link, useLocation } from "react-router-dom";
import { ArrowUpRight, CircleCheck } from "lucide-react";
import { PRO_INCLUDES } from "@/components/paywall/proIncludesCopy";
import AppStoreBadge from "@/website/AppStoreBadge";
import WebsiteInvite from "@/website/WebsiteInvite";
import AppScreen from "@/website/blocks/AppScreen";
import Feature from "@/website/blocks/Feature";
import HeroPhotos from "@/website/blocks/HeroPhotos";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import AppTour from "@/website/blocks/AppTour";
import challengeBoard from "@/website/screens/challenge-board.webp";
import { sitePage } from "@/website/sitePages";
import { usePageHead } from "@/website/usePageHead";
import { landingHead } from "@/website/websiteHead";
import { useLandingContext } from "@/website/useLandingContext";
import SiteHeadline from "@/website/blocks/SiteHeadline";

/** Home also handles app links, including invites and shared Spaces. */
export default function Home() {
  const { pathname, search } = useLocation();
  const home = sitePage("home");
  usePageHead({
    title: home.title,
    description: home.description,
    ...landingHead(pathname, search),
  });
  const { invite, note } = useLandingContext();

  return (
    <SiteLayout overPhoto>
      <section className="home-hero" aria-labelledby="home-title">
        <div className="site-container home-hero-copy">
          <div className="hero-message">
            {note === "space" && (
              <p className="p-3 rounded-xl bg-stage-raised text-sm font-semibold">
                Get Tropos on your iPhone to open this Space.
              </p>
            )}
            {note === "fromEmail" && (
              <p className="p-3 rounded-xl bg-stage-raised text-sm font-semibold">
                Opened on your iPhone, this link goes straight to the Tropos
                app.
              </p>
            )}
            <SiteHeadline id="home-title">
              Your training <br />
              and food, <br />
              <span>planned together</span>
            </SiteHeadline>
            <p className="site-lede">
              Tell Tropos your goal and when you can train. Get a weekly plan
              for lifting and running, plus a daily calorie target.
            </p>
            {invite && <WebsiteInvite code={invite} />}
            <div className="hero-download">
              <AppStoreBadge />
              <p>
                Free on iPhone
                <br />
                Pro is optional
              </p>
            </div>
          </div>
        </div>
        <HeroPhotos />
      </section>

      <AppTour />

      <Feature
        flip
        title="Train with friends"
        points={[
          "Give props and comment on each other’s sessions",
          "Plan a run or a lift with up to 8 people in a Circle",
          "Earn medals in challenges and join the weekly league",
        ]}
        picture={
          <div className="friends-preview">
            <img
              src={friends}
              width={1200}
              height={667}
              alt=""
              loading="lazy"
            />
            <AppScreen
              src={challengeBoard}
              alt="A weekly challenge in Tropos: Weekly Warrior, 3 days left, with its bronze medal and a board of who has trained most this week."
              width={722}
              height={886}
            />
          </div>
        }
      >
        <p>Share a workout with your friends and choose who sees it.</p>
        <Link to="/social" className="site-more text-base text-foreground">
          How Social works <ArrowUpRight size={18} aria-hidden="true" />
        </Link>
      </Feature>

      <section className="site-section" aria-labelledby="pro-title">
        <div className="site-container grid gap-10 md:grid-cols-[1fr_1.15fr] md:items-start">
          <div>
            <h2 id="pro-title" className="site-h2 mt-2">
              What Tropos Pro adds
            </h2>
            <p className="site-lede mt-4 text-muted-foreground">
              Your lifting plan, 5K and 10K race plans, run tracking, and typed
              and barcode food logging are free. Tropos has no adverts on any
              plan.
            </p>
            <Link to="/pro" className="site-more">
              See everything in Pro
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <ul className="border-t border-border/60 divide-y divide-border/60">
            {PRO_INCLUDES.slice(0, 4).map((line) => (
              <li key={line} className="flex gap-3 py-4 text-base">
                <CircleCheck
                  className="size-5 shrink-0 mt-0.5 text-lifting-strong"
                  aria-hidden="true"
                />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <GetTheApp next={{ to: "/lifting", label: "Start with lifting" }} />
    </SiteLayout>
  );
}
