import type { CSSProperties } from "react";
import AppStoreBadge from "@/website/AppStoreBadge";
import { DOWNLOAD_LINE } from "@/website/downloadLines";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLink from "@/website/chrome/SiteLink";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { PlanKey } from "@/website/data/types";
import CoverWord from "@/website/parts/CoverWord";
import SportPhoto from "@/website/parts/SportPhoto";
import { RACE_KM } from "@/website/running/raceKm";
import { sitePage, type SitePageKey } from "@/website/sitePages";

const RACES: readonly { key: PlanKey; name: string; page: SitePageKey }[] = [
  { key: "5k", name: "5K", page: "plan5k" },
  { key: "10k", name: "10K", page: "plan10k" },
  { key: "half", name: "Half", page: "planHalf" },
  { key: "marathon", name: "Marathon", page: "planMarathon" },
];

/** The first screen: a runner at night, and four races on one road, each as
 *  far along it as it is long. */
export default function RunHero() {
  return (
    <section className="dark site-dark run-hero">
      <div className="site-container run-hero-word">
        <CoverWord word="Running" tone="run" as="p" />
      </div>
      <SportPhoto
        name="home-run-city-night"
        alt="A woman running through a city at night."
        sizes="(min-width: 1024px) 820px, 100vw"
        focus="50% 16%"
        priority
        className="run-hero-photo"
      />
      <div className="site-container run-hero-words">
        <SiteHeadline className="site-h1--named max-w-[11em]">
          From your first 5K to your next marathon
        </SiteHeadline>
        <p className="site-lede mt-4 max-w-[28em] text-muted-foreground md:mt-6">
          Pick a distance and a date. Tropos builds the weeks back from it, sets
          your paces from a run you’ve already done, and fits your lifting
          around them.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 md:mt-7">
          <AppStoreBadge />
          <p className="site-small text-muted-foreground">{DOWNLOAD_LINE}</p>
        </div>
      </div>
      <nav className="run-road" aria-label="Race plans">
        <i aria-hidden="true" />
        <ol>
          {RACES.map(({ key, name, page }) => (
            <li
              key={key}
              style={
                {
                  "--at": (RACE_KM[key] / RACE_KM.marathon).toFixed(4),
                } as CSSProperties
              }
            >
              <SiteLink to={sitePage(page).path}>
                <b className="site-session">{name}</b>
                <span>{PLAN_FACTS[key].weeks} weeks</span>
                <em>
                  {PLAN_FACTS[key].free === "whole"
                    ? "Free"
                    : "First week free"}
                </em>
              </SiteLink>
            </li>
          ))}
        </ol>
      </nav>
    </section>
  );
}
