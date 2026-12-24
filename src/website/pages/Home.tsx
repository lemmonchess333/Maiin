import "./Home.css";
// The styles of the two parts fetched on their own: their HTML is here first.
import "@/website/parts/RouteFlight.css";
import "@/website/parts/VoiceClip.css";
import { Suspense, lazy, useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowRight, Mail, MapPin } from "lucide-react";
import AppStoreBadge from "@/website/AppStoreBadge";
import GetTheApp from "@/website/blocks/GetTheApp";
import HeroWeek, { type HeroPlanWeek } from "@/website/blocks/HeroWeek";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import SiteLink from "@/website/chrome/SiteLink";
import { EXAMPLE_LINE, PHOTO_WORDS, PRICES } from "@/website/copy";
import { FACTS } from "@/website/data/facts";
import { FOOD_LEFT } from "@/website/data/food";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { PlanKey } from "@/website/data/types";
import Closer from "@/website/home/Closer";
import ComesUp from "@/website/home/ComesUp";
import FreeAndPro from "@/website/home/FreeAndPro";
import Friday from "@/website/home/Friday";
import Monday from "@/website/home/Monday";
import Saturday from "@/website/home/Saturday";
import Sunday from "@/website/home/Sunday";
import Thursday from "@/website/home/Thursday";
import Tuesday from "@/website/home/Tuesday";
import Wednesday from "@/website/home/Wednesday";
import YourHistory from "@/website/home/YourHistory";
import { EXAMPLE, WEEK6, capital, inWords, raceIn } from "@/website/home/facts";
import { grouped } from "@/website/parts/grouped";
import Questions from "@/website/parts/Questions";
import Segmented from "@/website/parts/Segmented";
import { sitePage } from "@/website/sitePages";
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
const WebsiteInvite = lazy(loadInvite);
// Asked for with the page's own script, so the card is not a step behind.
if (
  typeof window !== "undefined" &&
  landingContext(window.location.pathname, window.location.search).invite
)
  void loadInvite();

const RACES = [
  { value: "5k", label: "5K" },
  { value: "10k", label: "10K" },
  { value: "half", label: "Half" },
  { value: "marathon", label: "Marathon" },
] as const;

const QUESTIONS = [
  {
    q: "Is it free?",
    a: `Yes. The plan, the workout log, GPS runs, 5K and 10K race plans and the food log are free, with no adverts. Pro is ${PRICES.monthly} a month or ${PRICES.yearly} a year.`,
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
        It isn’t sold, and you can export or delete all of it. If you photograph
        a meal with Pro: {PHOTO_WORDS.charAt(0).toLowerCase()}
        {PHOTO_WORDS.slice(1)}
      </>
    ),
  },
];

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
    description: home.description,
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
              Get Tropos on your iPhone to open this Space.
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
                Free to download.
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
          <p className="site-h2 max-w-[17em]">
            A{" "}
            <span className="text-running-strong">
              {EXAMPLE.race} race in {inWords(EXAMPLE.weeks)} weeks
            </span>
            . The last one took {EXAMPLE.tenK}.{" "}
            <span className="text-lifting-strong">
              {capital(inWords(WEEK6.lifts))} lifts
            </span>
            , {inWords(WEEK6.runs)} runs, about an hour a day, and Thursdays are
            always busy.
          </p>
          <p className="site-lede mt-6 max-w-[36em] text-muted-foreground">
            Those are the answers we gave the app. What follows is week{" "}
            {EXAMPLE.week} of the {inWords(EXAMPLE.weeks)} it planned from them,
            with the sessions, weights, paces and calories as Tropos worked them
            out.
          </p>
        </div>
      </section>

      <Monday />
      <Tuesday />
      <Wednesday />
      <Thursday />
      <Friday />
      <Saturday />
      <Sunday />

      <ComesUp />
      <FreeAndPro />
      <Closer />
      <YourHistory />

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
        title="See you Monday"
        line="Or start today. Setup takes a few questions, and your first week is ready at the end of them."
      />
    </SiteLayout>
  );
}
