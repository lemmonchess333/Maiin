import { Download } from "lucide-react";
import appIconSvg from "@/assets/brand/app-icon.svg";
import { shows } from "@/website/claims";
import { EXAMPLE_LINE } from "@/website/copy";
import { PLAN_FACTS } from "@/website/data/planFacts";
import { flight } from "@/website/home/flight";
import appIconPng from "@/website/press/tropos-app-icon-1024.png";
import { COLOURS } from "@/website/press/colours";
import lockupInk from "@/website/press/tropos-lockup-ink.png";
import lockupWhite from "@/website/press/tropos-lockup-white.png";
import markSvg from "@/website/press/tropos-mark.svg";
import { SCREENS } from "@/website/screens";
import type { ScreenName } from "@/website/screens/names";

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

/** Each one small, to look at here: the file itself comes on its download
 *  (`scripts/website/pressScreens.ts`). */
const SMALL = import.meta.glob<string>("./small/*.webp", {
  eager: true,
  import: "default",
});

/** The press kit below its facts: the plans in figures, the app’s screens,
 *  the flight once it is filmed, the logo files and the colours. */
export default function Downloads() {
  const film = shows("flight") ? flight : null;
  return (
    <>
      <section className="site-section" aria-labelledby="press-plans">
        <div className="site-container press-plans">
          <div>
            <h2 id="press-plans" className="site-h2">
              The race plans, in figures
            </h2>
            <p className="mt-4 text-muted-foreground">
              {EXAMPLE_LINE} The first week of a person’s first plan for a half
              marathon or longer is free, and the rest is part of Pro.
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

      <section
        className="site-white site-section"
        aria-labelledby="press-screens"
      >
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
              const small = SMALL[`./small/${name}.webp`];
              return (
                <li key={name}>
                  <img
                    src={small}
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
          {(["light", "dark"] as const).map((ground) => (
            <div key={ground} className="press-colours">
              <h3 id={`colours-${ground}`}>
                {ground === "light" ? "Brand colours" : "On a dark ground"}
              </h3>
              <ul aria-labelledby={`colours-${ground}`}>
                {COLOURS.map((colour) => (
                  <li key={colour.name}>
                    <span
                      style={{ background: colour[ground] }}
                      aria-hidden="true"
                    />
                    <p>
                      <b>{colour.name}</b> {colour[ground]}
                      <br />
                      <span className="text-muted-foreground">
                        {colour.use}
                      </span>
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
