import "./Home.css";
import { Suspense } from "react";
import { useLocation } from "react-router-dom";
import { ArrowDown, Mail, MapPin } from "lucide-react";
import { lazyRetry } from "@/lib/lazyRetry";
import AppStoreBadge from "@/website/AppStoreBadge";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import AppStories from "@/website/home/AppStories";
import SampleWeek from "@/website/home/SampleWeek";
import SportPhoto from "@/website/parts/SportPhoto";
import { sitePage } from "@/website/sitePages";
import { BEFORE_RELEASE } from "@/website/switches";
import { useLandingContext } from "@/website/useLandingContext";
import { usePageHead } from "@/website/usePageHead";
import { landingContext } from "@/website/websiteAddress";
import { landingHead } from "@/website/websiteHead";

/** Fetched only by a visitor a friend's invite brought. If it cannot be,
 *  the code still has to be there: nothing else on the page holds it. */
const loadInvite = () =>
  import("@/website/WebsiteInvite").catch(() => ({
    default: ({ code }: { code: string }) => (
      <p className="text-lg">
        A friend’s invite code: <b className="select-all">{code}</b>
      </p>
    ),
  }));
const WebsiteInvite = lazyRetry(loadInvite);
// Asked for with the page's own script, so the card is not a step behind.
if (
  typeof window !== "undefined" &&
  landingContext(window.location.pathname, window.location.search).invite
)
  void loadInvite();

/** App links also land here. Put the invite or Space explanation first
 *  when present, and keep the same route into the planner for everyone. */
export default function Home() {
  const { pathname, search } = useLocation();
  const home = sitePage("home");
  usePageHead({
    title: home.title,
    page: "home",
    ...landingHead(pathname, search),
  });
  const { invite, note } = useLandingContext();

  return (
    <SiteLayout ground="photo">
      <section className="home-hero">
        <SportPhoto
          name="home-run-intervals"
          alt=""
          priority
          className="home-sprinter"
          sizes="(min-width: 768px) 77vw, 100vw"
          focus="50% var(--start-line)"
        />
        <div className="site-container home-intro">
          {note === "space" && (
            <p className="hero-note">
              <MapPin aria-hidden="true" />
              {BEFORE_RELEASE
                ? "This Space opens in the Tropos app, which isn’t on the App Store yet."
                : "Get Tropos on your iPhone to open this Space."}
            </p>
          )}
          {note === "fromEmail" && (
            <p className="hero-note">
              <Mail aria-hidden="true" />
              Opened on your iPhone, this link goes straight to the Tropos app.
            </p>
          )}
          {invite && (
            <div className="mb-8 max-w-[40rem]">
              <Suspense>
                <WebsiteInvite code={invite} />
              </Suspense>
            </div>
          )}
          <p className="home-platform">For iPhone</p>
          <SiteHeadline className="home-title">
            Your runs. <br />
            Your lifts. <br />
            <span>One plan.</span>
          </SiteHeadline>
          <p className="home-promise">
            Pick your training days. Tropos fits your runs around your gym
            sessions and sets a daily calorie target to match.
          </p>
          <div className="home-actions">
            <a href="#sample-week" className="site-button">
              Try a sample week <ArrowDown aria-hidden="true" />
            </a>
            <AppStoreBadge />
          </div>
        </div>
      </section>
      <SampleWeek />
      <AppStories />
    </SiteLayout>
  );
}
