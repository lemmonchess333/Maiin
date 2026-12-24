import AppScreen from "@/website/blocks/AppScreen";
import PageOpening from "@/website/blocks/PageOpening";
import SportPhoto from "@/website/parts/SportPhoto";
import Feature from "@/website/blocks/Feature";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import savedRun from "@/website/screens/run.webp";
import trainRun from "@/website/screens/train-run.webp";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** The goals a run plan is built for (the listing's race plans). */
const GOALS = ["5K", "10K", "Half marathon", "Marathon"] as const;

/**
 * troposfit.com/running: the race plan, the run itself and sharing it
 * safely. The plans for a half marathon or longer are Pro after their
 * first week (Q85, Run27 (18), `FREE_KEEPS`), and the page says so.
 */
export default function Running() {
  usePageHead(sitePageHead(sitePage("running")));
  return (
    <SiteLayout>
      <PageOpening
        word="Running"
        tone="run"
        title="From your first 5K to your next marathon"
        lede="Pick a distance and a date. Tropos builds the weeks back from it, sets your paces from a run you’ve already done, and fits your lifting around them."
        picture={
          <SportPhoto
            name="home-run-city-night"
            alt="Two women running at night, the city’s lights behind them."
            sizes="(min-width: 1560px) 1512px, 100vw"
            focus="50% 30%"
            priority
            className="aspect-[4/5] md:aspect-[2/1] xl:aspect-[12/5]"
          />
        }
      />

      <Feature
        title="Your next run, already planned"
        checkClass="text-running-strong"
        points={[
          "Easy runs, tempo runs, intervals and long runs",
          "Adjust a week when you’re unwell or busy, and keep the race date",
          "Training paces from a recent race time, and race predictions",
        ]}
        picture={
          <AppScreen
            src={trainRun}
            alt="Tropos’s Train tab during marathon prep: up next on Saturday, Easy 30, 30 minutes at 6:36 to 7:25 per kilometre, and the race plan for the London Marathon."
            width={392}
            height={780}
          />
        }
      >
        <p>
          Choose a race from the directory or enter your own date, and the plan
          works back from race day. Each run says what it’s for and the pace to
          hold.
        </p>
        <ul className="flex flex-wrap gap-2 pt-1" aria-label="Race plans">
          {GOALS.map((goal) => (
            <li
              key={goal}
              className="rounded-full bg-running/10 chip-edge px-3 py-1.5 text-sm font-semibold text-running-strong"
            >
              {goal}
            </li>
          ))}
        </ul>
        <p className="text-base">
          5K and 10K plans are free. Plans for a half marathon or longer are
          part of Pro after their first week.
        </p>
      </Feature>

      <Feature
        flip
        title="Every run, measured"
        checkClass="text-running-strong"
        points={[
          "Spoken splits and pace alerts while you run",
          "Plan a route and run it again against your last time",
          "Segments timed against the people you follow",
        ]}
        picture={
          <AppScreen
            src={savedRun}
            alt="A saved run in Tropos: an 18 km long run on a map coloured by pace, 1:47:51 at 6:00 per kilometre, 98 m of climb, and its best efforts below."
            width={660}
            height={1376}
          />
        }
      >
        <p>
          GPS runs with pace, splits, elevation and a route map coloured by
          pace, and the mileage on each pair of shoes.
        </p>
      </Feature>

      <Feature
        title="Share the run, keep your front door private"
        checkClass="text-running-strong"
        points={[
          "Hide the start and end of the runs you share",
          "Privacy zones around the places you choose",
          "Share with your followers, with everyone or not at all",
        ]}
      >
        <p>
          Share a run with the people who follow you, or keep it to yourself.
          Each run’s map shows only what you choose.
        </p>
      </Feature>

      <GetTheApp
        next={{ to: "/race-plans", label: "See the race plans" }}
        badge
      />
    </SiteLayout>
  );
}
