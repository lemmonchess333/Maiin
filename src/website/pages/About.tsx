import "./About.css";
import { FREE_TO_DOWNLOAD } from "@/website/downloadLines";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import SiteLink from "@/website/chrome/SiteLink";
import PlatePhoto from "@/website/parts/PlatePhoto";
import SportPhoto from "@/website/parts/SportPhoto";
import TwoTone from "@/website/parts/TwoTone";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** How Tropos treats the people who use it, each true of the app on main
 *  and said in its own terms (the Privacy Policy, Food9, the league's
 *  scoring, the house voice). */
const PROMISES = [
  {
    title: "Your numbers against your own",
    body: "A week is measured against your plan and your usual week, and a league against your own plan, not against people who train twice as much.",
    more: { to: "/social#league", label: "How the league is scored" },
  },
  {
    title: "Meal photos are stored only on your phone",
    body: "A photo goes to Google’s Gemini to be read only once you’ve said yes, and Tropos keeps it on your phone, never on a server.",
    more: { to: "/help#photos", label: "Where a photo goes" },
  },
  {
    title: "No adverts, and your data is not sold",
    body: "Tropos shows no adverts and does not use your data for advertising. The Privacy Policy says what is collected and why.",
    more: { to: "/privacy", label: "Privacy Policy" },
  },
  {
    title: "A missed day is just a day",
    body: "A lift you miss waits for your next lift day, and a planned rest day keeps your streak going.",
    more: { to: "/help#move", label: "Moving and skipping sessions" },
  },
] as const;

/** The three things, side by side as one picture. */
const THREE = [
  {
    name: "home-push-dumbbell-press",
    label: "Lifting",
    alt: "A man pressing two dumbbells on a bench.",
    focus: "24% 40%",
  },
  {
    name: "home-run-long-forest",
    label: "Running",
    alt: "A man running past tall pines.",
    focus: "50% 24%",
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
      <section className="site-container about-opening">
        <SiteHeadline className="max-w-[14em]">
          Why lifting, running and food share one plan
        </SiteHeadline>
      </section>
      <div className="site-wide">
        <ul className="site-picture about-three">
          {THREE.map((one) => (
            <li key={one.name}>
              <SportPhoto
                name={one.name}
                alt={one.alt}
                sizes="(min-width: 1440px) 460px, 33vw"
                focus={one.focus}
                priority
              />
              <span className="about-label">{one.label}</span>
            </li>
          ))}
          <li>
            <PlatePhoto
              alt="Two plates of pasta on a wooden table by a candle."
              sizes="(min-width: 1440px) 460px, 33vw"
              priority
              className="about-plate"
            />
            <span className="about-label">Food</span>
          </li>
        </ul>
      </div>
      <section className="site-section" aria-label="Why one plan">
        <div className="site-container about-why">
          <TwoTone
            size="big"
            lead="A lifting app plans your lifts, a running app plans your runs, and a food app counts your calories."
          >
            None of them knows about the others, so fitting them into one week
            is left to you.
          </TwoTone>
          <TwoTone size="big" lead="Tropos is one plan for all three.">
            Your lifts on the days you choose, your runs fitted around them, and
            a calorie target for your goal. It’s an iPhone app.
          </TwoTone>
        </div>
      </section>

      <section
        className="site-white site-section"
        aria-labelledby="about-promises"
      >
        <div className="site-container about-treats">
          <div>
            <h2 id="about-promises" className="site-h2">
              How Tropos treats you
            </h2>
            <SportPhoto
              name="home-rest-laugh"
              alt="A woman laughing after a session."
              sizes="(min-width: 1200px) 480px, (min-width: 768px) 40vw, 100vw"
              focus="58% 30%"
              className="about-laugh"
            />
          </div>
          <ul>
            {PROMISES.map((promise) => (
              <li key={promise.title}>
                <h3 className="site-h3">{promise.title}</h3>
                <p className="text-muted-foreground">{promise.body}</p>
                <SiteLink to={promise.more.to} className="site-link">
                  {promise.more.label}
                </SiteLink>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="site-section" aria-labelledby="about-who">
        <div className="site-container about-who">
          <h2 id="about-who" className="site-h2">
            Who runs it
          </h2>
          <div>
            <p className="site-lede">
              Tropos is operated by Myles Kennedy. Questions, ideas and problems
              go to{" "}
              <a
                href="mailto:support@troposfit.com"
                className="site-inline-link"
              >
                support@troposfit.com
              </a>
              .
            </p>
            <p className="mt-6">
              <SiteLink to="/press" className="site-link">
                Writing about Tropos?
              </SiteLink>
            </p>
          </div>
        </div>
      </section>

      <GetTheApp
        title="Give it one week"
        line={`Lift, run and eat to one plan for seven days, then look at the week it writes next. ${FREE_TO_DOWNLOAD}`}
        badge
      />
    </SiteLayout>
  );
}
