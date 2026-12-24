import "./Press.css";
import { Download } from "lucide-react";
import appIconSvg from "@/assets/brand/app-icon.svg";
import { PRO_PLANS, TRIAL_DAYS, getInlinePriceSummary } from "@/lib/proPlans";
import { THEME } from "@/lib/theme";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import { shows } from "@/website/claims";
import { EXAMPLE_LINE } from "@/website/copy";
import { PLAN_FACTS } from "@/website/data/planFacts";
import { flight } from "@/website/home/flight";
import CopyText from "@/website/press/CopyText";
import appIconPng from "@/website/press/tropos-app-icon-1024.png";
import lockupInk from "@/website/press/tropos-lockup-ink.png";
import lockupWhite from "@/website/press/tropos-lockup-white.png";
import markSvg from "@/website/press/tropos-mark.svg";
import { SCREENS } from "@/website/screens";
import type { ScreenName } from "@/website/screens/names";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";
import PageOpening from "@/website/blocks/PageOpening";

/** The paragraph to quote, short and long, in the App Store listing's
 *  words (docs/app-store/listing.md). */
const SHORT =
  "Tropos is an iPhone app that plans lifting, running and food together. It builds a weekly plan of lift sessions and runs around the days you can train, and works out a daily calorie target from your numbers.";
const LONG = [
  "Tell Tropos your goal, the days you can train, your equipment and your experience. It plans lift sessions for those days, fits your runs around them, and suggests the next step from what you log: each lift starts from what you did last time, and race plans for 5K to marathon are built back from race day.",
  "Food is logged by typing a meal, searching or scanning a barcode, against a daily calorie target with protein, carbs and fat. People share sessions with their followers, train together in Circles of up to 8, and join challenges, Spaces for races and a weekly league scored against their own plan. Tropos Pro adds photo food logging, a calorie target that adapts to what you log and weigh, and plans for a half marathon or longer.",
];

const FACTS: readonly [string, string][] = [
  ["Name", "Tropos"],
  ["What it is", "A lifting, running and food planner"],
  ["Platform", "iPhone, iOS 15.4 or later"],
  ["Category", "Health & Fitness"],
  [
    "Price",
    `Free to download. Tropos Pro is ${getInlinePriceSummary(PRO_PLANS)} in the UK, with a ${TRIAL_DAYS}-day free trial for new subscribers. There are no adverts on any plan.`,
  ],
  ["Website", "troposfit.com"],
  ["Press contact", "support@troposfit.com, with “Press” in the subject"],
];

const FILES = [
  {
    href: lockupWhite,
    name: "tropos-lockup-white.png",
    label: "Lockup, white, for dark backgrounds",
    preview: "dark",
  },
  {
    href: lockupInk,
    name: "tropos-lockup-ink.png",
    label: "Lockup, ink, for light backgrounds",
    preview: "light",
  },
  {
    href: markSvg,
    name: "tropos-mark.svg",
    label: "The mark, brand purple (SVG)",
    preview: "dark",
  },
  {
    href: appIconSvg,
    name: "tropos-app-icon.svg",
    label: "App icon (SVG)",
    preview: "dark",
  },
  {
    href: appIconPng,
    name: "tropos-app-icon-1024.png",
    label: "App icon, 1024 px (PNG)",
    preview: "dark",
  },
  {
    href: "/form-art/squat.webp",
    name: "tropos-squat.webp",
    label: "The barbell squat, as the app draws it",
    preview: "dark",
  },
] as const;

/** Each screen to download, and what it is, in the words a caption needs. */
const SHOTS: readonly { name: ScreenName; label: string }[] = [
  { name: "home-today", label: "Home, on a lift day" },
  { name: "train-week", label: "The week’s lifts and runs" },
  { name: "set-log", label: "Logging a set" },
  { name: "run-detail", label: "A finished run" },
  { name: "food-day", label: "A day’s food" },
  { name: "muscle-map", label: "The week, muscle by muscle" },
];

const COLOURS = [
  {
    name: "Purple",
    use: "Lifting and the brand",
    hex: THEME.lifting,
  },
  { name: "Coral", use: "Running", hex: THEME.running },
  {
    name: "Orange",
    use: "Food",
    hex: THEME.semantic.nutrition,
  },
] as const;

/**
 * troposfit.com/press: MacroFactor's press kit's shape (research.md): the
 * facts, the paragraph to quote, the app's screens, a table of the plans,
 * the logo files one by one, the colours and who to ask. The site's
 * photographs are not offered: their Unsplash+ licence is Tropos’s, not a
 * publication's.
 */
export default function Press() {
  usePageHead(sitePageHead(sitePage("press")));
  const film = shows("flight") ? flight : null;
  return (
    <SiteLayout>
      <PageOpening
        title="Writing about Tropos"
        lede="The facts, a paragraph to quote, the app’s screens and the logo. Use them as they are, and ask if you need something else."
      />

      <section
        className="site-white site-section"
        aria-labelledby="press-facts"
      >
        <div className="site-container press-facts">
          <div>
            <h2 id="press-facts" className="site-h2">
              The facts
            </h2>
            <dl>
              {FACTS.map(([term, value]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <h2 className="site-h2">In a paragraph</h2>
            <CopyText label="Short" text={[SHORT]} />
            <CopyText label="Long" text={LONG} />
          </div>
        </div>
      </section>

      <section className="site-section" aria-labelledby="press-screens">
        <div className="site-container">
          <h2 id="press-screens" className="site-h2">
            App screens
          </h2>
          <p className="site-lede mt-4 max-w-[36em] text-muted-foreground">
            Captured from the app on a demo account: the names and numbers on
            them are made up.
          </p>
          <ul className="press-screens">
            {SHOTS.map(({ name, label }) => {
              const shot = SCREENS[name];
              return (
                <li key={name}>
                  <img
                    src={shot.src}
                    alt={shot.alt}
                    width={shot.width}
                    height={shot.height}
                    loading="lazy"
                    decoding="async"
                  />
                  <a href={shot.src} download={`tropos-${name}.webp`}>
                    {label}
                    <Download className="size-5" aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
          {film && (
            <figure className="press-film">
              <video
                src={film.film.wide.mp4}
                poster={film.poster.wide}
                controls
                muted
                playsInline
                preload="none"
                aria-label={film.about}
              />
              <a href={film.film.wide.mp4} download="tropos-flight.mp4">
                A finished run, flown over the map
                <Download className="size-5" aria-hidden="true" />
              </a>
            </figure>
          )}
        </div>
      </section>

      <section
        className="site-white site-section"
        aria-labelledby="press-plans"
      >
        <div className="site-container press-plans">
          <div>
            <h2 id="press-plans" className="site-h2">
              The race plans, in figures
            </h2>
            <p className="mt-4 text-muted-foreground">
              {EXAMPLE_LINE} A plan for a half marathon or longer is free for
              its first week, then part of Pro.
            </p>
          </div>
          <table>
            <caption className="sr-only">
              Each race plan’s weeks, runs, lifts and longest run
            </caption>
            <thead>
              <tr>
                <th scope="col">Race</th>
                <th scope="col">Weeks</th>
                <th scope="col">Runs a week</th>
                <th scope="col">Lifts a week</th>
                <th scope="col">Longest run</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(PLAN_FACTS).map((plan) => (
                <tr key={plan.key}>
                  <th scope="row">{plan.race}</th>
                  <td>{plan.weeks}</td>
                  <td>{plan.runsAWeek}</td>
                  <td>{plan.liftsAWeek}</td>
                  <td>{plan.longestKm} km</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="site-section" aria-labelledby="press-logo">
        <div className="site-container">
          <h2 id="press-logo" className="site-h2">
            The logo and the drawings
          </h2>
          <p className="site-lede mt-4 max-w-[36em] text-muted-foreground">
            The lockup is the mark beside the name. Keep the mark in brand
            purple, and don’t stretch, recolour or redraw any of these.
          </p>
          <ul className="press-files">
            {FILES.map((file) => (
              <li key={file.name}>
                <div data-on={file.preview}>
                  <img src={file.href} alt="" loading="lazy" decoding="async" />
                </div>
                <a href={file.href} download={file.name}>
                  {file.label}
                  <Download className="size-5" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
          <ul className="press-colours" aria-label="Brand colours">
            {COLOURS.map((colour) => (
              <li key={colour.name}>
                <span style={{ background: colour.hex }} aria-hidden="true" />
                <p>
                  <b>{colour.name}</b> {colour.hex}
                  <br />
                  <span className="text-muted-foreground">{colour.use}</span>
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <GetTheApp badge />
    </SiteLayout>
  );
}
