import { Link } from "react-router-dom";
import { PRICES } from "@/website/copy";
import { RACES } from "@/website/data/races";
import Questions, { type Question } from "@/website/parts/Questions";
import WhatIsFree from "@/website/running/WhatIsFree";
import { sitePage } from "@/website/sitePages";

const QUESTIONS: readonly Question[] = [
  {
    id: "free-plans",
    q: "Which plans are free?",
    a: `5K and 10K plans are free to race day. The first week of your first half marathon, marathon or ultra plan is free too, and the rest is part of Pro at ${PRICES.monthly} a month or ${PRICES.yearly} a year.`,
  },
  {
    id: "first-run",
    q: "I’ve never run before. Where do I start?",
    a: (
      <>
        With the{" "}
        <Link to={sitePage("first5k").path} className="site-inline-link">
          first 5K plan
        </Link>
        . It starts at one-minute runs with walking between.
      </>
    ),
  },
  {
    id: "without-lifting",
    q: "Can I run without lifting?",
    a: "Yes. Choose running only in setup, and the week is runs and rest.",
  },
  {
    id: "missed-run",
    q: "What if I miss a run?",
    a: "Runs keep their dates, so a missed one stays missed and the week carries on. You can ask Tropos to make this week easier, and race day doesn’t move.",
  },
  {
    id: "watch",
    q: "Do I need a watch?",
    a: "No. Tropos records runs with your iPhone’s GPS.",
  },
];

/** The rest of what a runner gets, what it costs and what they ask. */
export default function BeforeYouRun() {
  return (
    <>
      <section className="site-white site-section">
        <div className="site-container">
          <p className="run-rest">
            <b>Treadmill runs.</b> <b>Your own intervals</b>, called as you go.{" "}
            <b>Shoes</b>, with the kilometres on each pair. <b>Routes</b> drawn
            before you leave. <b>Slower paces for a hot day</b>, offered before
            you start.{" "}
            <b>
              {RACES.count} races in {RACES.countries} countries
            </b>{" "}
            to aim for, and <b>a calendar file</b> of the week.
          </p>
          <WhatIsFree className="mt-(--site-gap)" />
        </div>
      </section>

      <Questions title="Before you run" items={QUESTIONS} />
    </>
  );
}
