import "./Home.css";
// The styles of the parts fetched on their own: their HTML is here first.
import "@/website/parts/RouteFlight.css";
import "@/website/parts/VoiceClip.css";
import "@/website/parts/WeekRow.css";
import { Suspense, useState } from "react";
import { useLocation } from "react-router-dom";
import { Mail, MapPin } from "lucide-react";
import { lazyRetry } from "@/lib/lazyRetry";
import AppStoreBadge from "@/website/AppStoreBadge";
import { DOWNLOAD_LINE } from "@/website/downloadLines";
import HeroWeek, { type HeroPlanWeek } from "@/website/blocks/HeroWeek";
import AppScreen from "@/website/parts/AppScreen";
import { HOME_TODAY } from "@/website/screens/homeToday";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import { EXAMPLE_LINE } from "@/website/copy";
import { FOOD_LEFT } from "@/website/data/food";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { PlanKey } from "@/website/data/types";
import Friday from "@/website/home/Friday";
import Monday from "@/website/home/Monday";
import Saturday from "@/website/home/Saturday";
import Sunday from "@/website/home/Sunday";
import Thursday from "@/website/home/Thursday";
import Tuesday from "@/website/home/Tuesday";
import Wednesday from "@/website/home/Wednesday";
import {
  EXAMPLE,
  PLAN_PAGE,
  WEEK6,
  capital,
  inWords,
  raceIn,
} from "@/website/home/facts";
import { grouped } from "@/website/parts/grouped";
import later from "@/website/parts/later";
import Segmented from "@/website/parts/Segmented";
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

/** What follows the week waits for a visitor to come near: its HTML is
 *  whole without it. The days do not, because the header follows them. */
const AfterTheWeek = later(
  "after-the-week",
  () => import("@/website/home/AfterTheWeek")
);

const RACES = [
  { value: "5k", label: "5K" },
  { value: "10k", label: "10K" },
  { value: "half", label: "Half" },
  { value: "marathon", label: "Marathon" },
] as const;

/** The week under the headline, and the race it is for. */
function Week() {
  const [drawn, setDrawn] = useState<{ race: PlanKey; week: HeroPlanWeek }>({
    race: "10k",
    week: WEEK6,
  });
  const [chosen, setChosen] = useState<PlanKey>("10k");
  const [swapped, setSwapped] = useState(false);

  const choose = async (race: PlanKey) => {
    setChosen(race);
    setSwapped(true);
    try {
      const { HERO_WEEKS } = await import("@/website/data/heroWeeks");
      setDrawn({ race, week: race === "10k" ? WEEK6 : HERO_WEEKS[race] });
    } catch {
      // Offline: the choice goes back to the week that is drawn.
      setChosen(drawn.race);
    }
  };

  const facts = PLAN_FACTS[drawn.race];
  const label = `Week ${String(drawn.week.week)} of a ${raceIn(facts.race)} plan`;
  return (
    <div className="hero-plan">
      <div className="site-container hero-plan-bar">
        <p className="text-lg font-bold">{label}</p>
        <Segmented
          label="The race the week is for"
          options={RACES}
          value={chosen}
          onChange={(race) => void choose(race)}
        />
      </div>
      <div className="site-wide">
        <HeroWeek
          plan={drawn.race}
          week={drawn.week}
          label={label}
          to={
            drawn.race === "10k"
              ? undefined
              : sitePage(PLAN_PAGE[drawn.race]).path
          }
          foodLeft={grouped(FOOD_LEFT.kcal)}
          swapped={swapped}
        />
      </div>
      <div className="site-container">
        <p className="site-small hero-plan-note">
          {EXAMPLE_LINE}{" "}
          <span aria-live={swapped ? "polite" : "off"}>
            {facts.free === "whole"
              ? "This plan is free to race day."
              : "The first week of this plan is free. The rest is part of Pro."}
          </span>
        </p>
      </div>
    </div>
  );
}

/**
 * troposfit.com's Home: one week of the app's own plan, Monday to Sunday,
 * with the header carrying the days. Every address of the app's own also
 * lands here (App1 Q52), with a line for an invite or a shared Space; the
 * app's Pro page (`/upgrade`) opens Pro. Each chapter is a file in `home/`,
 * and every figure in them is printed by the planner (`data/`).
 */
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
    <SiteLayout week>
      <section className="hero">
        <div className="site-container">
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
          <SiteHeadline>
            Lifting, running and food, planned as one week
          </SiteHeadline>
          <div className="hero-words">
            <p className="site-lede max-w-[31em] text-muted-foreground">
              Tell Tropos your goal and the days you can train. It lays your
              lifts and runs across one week, and works out how much to eat each
              day.
            </p>
            <div className="hero-get">
              <AppStoreBadge />
              <p className="site-small text-muted-foreground">
                {DOWNLOAD_LINE}
                <br />
                Pro is optional.
              </p>
            </div>
          </div>
        </div>
        <Week />
      </section>

      <section
        className="site-section answers"
        aria-label="The answers it was planned from"
      >
        <div className="site-container">
          <div>
            <p className="site-h2 max-w-[17em]">
              A{" "}
              <span className="text-running-strong">
                {EXAMPLE.race} race in {inWords(EXAMPLE.weeks)} weeks
              </span>
              . The last one took {EXAMPLE.tenK}.{" "}
              <span className="text-lifting-strong">
                {capital(inWords(WEEK6.lifts))} lifts
              </span>
              , {inWords(WEEK6.runs)} runs, about an hour a day, and Thursdays
              are always busy.
            </p>
            <p className="site-lede mt-6 max-w-[36em] text-muted-foreground">
              Those are the answers we gave the app. What follows is week{" "}
              {EXAMPLE.week} of the {inWords(EXAMPLE.weeks)} it planned from
              them, with the sessions, weights, paces and calories as Tropos
              worked them out.
            </p>
          </div>
          <div className="answers-app">
            <AppScreen
              {...HOME_TODAY}
              alt="Home in the Tropos app on Monday 8 February, week 6 of 10: Full Body A, about 49 minutes, opening with the barbell squat at 52.5 kg for 8, 2.5 kg more than last time."
              from={0}
              // Ends above the Start button, whose top edge is no picture.
              shape="0.81"
            />
            <p className="site-small">The app that Monday morning.</p>
          </div>
        </div>
      </section>

      <Monday />
      <Tuesday />
      <Wednesday />
      <Thursday />
      <Friday />
      <Saturday />
      <Sunday />

      <AfterTheWeek />
    </SiteLayout>
  );
}
