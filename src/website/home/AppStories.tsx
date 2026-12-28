import "./AppStories.css";
import { useState } from "react";
import { ArrowRight, CircleCheck } from "lucide-react";
import SiteLink from "@/website/chrome/SiteLink";
import { FREE_DAYS, PRICES } from "@/website/copy";
import { FACTS } from "@/website/data/facts";
import { FOOD_LOG } from "@/website/data/food";
import { capital, FOOD_TARGET, inWords, sessionOn } from "@/website/home/facts";
import AppScreen from "@/website/parts/AppScreen";
import Segmented from "@/website/parts/Segmented";
import SportPhoto from "@/website/parts/SportPhoto";
import { SCREENS } from "@/website/screens";
import { sitePage } from "@/website/sitePages";

const SPORTS = [
  { value: "lifting", label: "Lifting" },
  { value: "running", label: "Running" },
  { value: "food", label: "Food" },
] as const;
type Sport = (typeof SPORTS)[number]["value"];

// These are the example account’s sessions. The Friday capture was taken
// after the afternoon snack, before the last meal in the printed log.
const squat = sessionOn("mon").exercises![0];
const run = sessionOn("sat");
const meals = FOOD_LOG.slice(0, -1);
const left = FOOD_TARGET.kcal - meals.reduce((sum, meal) => sum + meal.kcal, 0);

const STORIES = {
  lifting: {
    screen: SCREENS["home-today"],
    question: "What should I lift today?",
    answer: (
      <>
        Last Monday, {squat.last!.length} sets of {squat.last![0]} at{" "}
        {squat.lastKg} kg. This week, Tropos suggests {squat.kg} kg for{" "}
        {squat.sets} sets of {squat.reps}.
      </>
    ),
  },
  running: {
    screen: SCREENS["run-detail"],
    question: "How did the long run go?",
    answer: (
      <>
        Saturday’s {run.km} km took {run.minutes} minutes. See the pace for each
        kilometre and where you climbed along the way.
      </>
    ),
  },
  food: {
    screen: SCREENS["food-day"],
    question: "What’s left for dinner?",
    answer: (
      <>
        {capital(inWords(meals.length))} meals logged, {left} calories left.
        Tropos suggests portions of foods you’ve logged before.
      </>
    ),
  },
};

function InsideTheApp() {
  const [sport, setSport] = useState<Sport>("lifting");
  const story = STORIES[sport];
  return (
    <section
      className="site-container site-white app-stories"
      aria-label="A week in the Tropos app"
      data-sport={sport}
    >
      <Segmented
        className="story-picker"
        label="In the app"
        options={SPORTS}
        value={sport}
        onChange={setSport}
      />
      <div className="story-words" aria-live="polite" aria-atomic="true">
        <h2 className="site-h2">{story.question}</h2>
        <p className="site-lede text-muted-foreground">{story.answer}</p>
      </div>
      <div className="story-capture">
        <AppScreen key={sport} {...story.screen} />
        {sport === "running" && (
          <p className="site-small text-muted-foreground">
            Example run. Map: OpenFreeMap, OpenStreetMap contributors.
          </p>
        )}
      </div>
      <SiteLink className="site-link story-link" to={sitePage(sport).path}>
        Explore {sport}
        <ArrowRight aria-hidden="true" />
      </SiteLink>
    </section>
  );
}

function Circles() {
  return (
    <section
      className="site-container story-circle"
      aria-labelledby="circle-title"
    >
      <SportPhoto
        name="home-run-daylight-crew"
        focus="50% 48%"
        sizes="(min-width: 1280px) 636px, (min-width: 768px) 50vw, 100vw"
        alt="Friends running side by side outdoors, smiling at each other."
      />
      <div className="story-invite">
        <p className="story-label">Circles</p>
        <h2 id="circle-title" className="site-h2">
          See you Saturday?
        </h2>
        <p className="site-lede text-muted-foreground">
          Choose a time, place and pace. Plan your next run in a Circle of up to{" "}
          {inWords(FACTS.circleMembers)} people.
        </p>
        <AppScreen
          {...SCREENS.circle}
          from={562 / 852}
          shape="430 / 237"
          alt="Saturday long run at 08:00 by the clock on the quay, every week. Three pace groups. You, Maya Chen and Jordan Reyes are going."
        />
        <p className="site-small text-muted-foreground">
          Example meet-up in the app
          <span className="sr-only">. Example names.</span>
        </p>
        <SiteLink className="site-link story-link" to={sitePage("social").path}>
          Explore social
          <ArrowRight aria-hidden="true" />
        </SiteLink>
      </div>
    </section>
  );
}

const EXTRAS = [
  "Meal logging from a photo",
  "Calorie targets that adapt each week",
  "Every week of a half or full marathon plan",
  "Your complete chart history",
];

function ComparePro() {
  return (
    <section
      className="site-container site-white story-pro"
      aria-labelledby="pro-title"
    >
      <div>
        <p className="story-label">Tropos Pro</p>
        <h2 id="pro-title" className="site-h2">
          What Pro adds
        </h2>
        <p className="site-lede text-muted-foreground">
          Plan your lifts, track runs and log food for free. The full 5K and 10K
          plans are free too.
        </p>
      </div>
      <ul>
        {EXTRAS.map((extra) => (
          <li key={extra}>
            <CircleCheck aria-hidden="true" />
            {extra}
          </li>
        ))}
      </ul>
      <div>
        <p className="story-cost">
          {PRICES.yearly} a year or {PRICES.monthly} a month
        </p>
        <p className="site-small text-muted-foreground">
          {FREE_DAYS} days free for new subscribers. Renews until you cancel.
        </p>
        <SiteLink className="site-link story-link" to={sitePage("pro").path}>
          Compare free and Pro
          <ArrowRight aria-hidden="true" />
        </SiteLink>
      </div>
    </section>
  );
}

export default function AppStories() {
  return (
    <>
      <InsideTheApp />
      <Circles />
      <ComparePro />
    </>
  );
}
