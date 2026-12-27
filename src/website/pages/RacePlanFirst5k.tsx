import "./RacePlan.css";
import { capital, inWords } from "@/website/home/facts";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import { STARTER } from "@/website/data/starter";
import PlansCrumb from "@/website/running/PlansCrumb";
import Questions from "@/website/parts/Questions";
import TwoTone from "@/website/parts/TwoTone";
import StarterStages, { StageBar } from "@/website/running/StarterStages";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const STAGES = inWords(STARTER.stages.length);
const RUNS = inWords(STARTER.runsAWeek);
const DONE = inWords(STARTER.runsToMoveOn);

const QUESTIONS = [
  {
    q: "How long does it take?",
    a: `At least ${STAGES} weeks, one a stage. There is no date to miss: a stage you don’t finish comes round again the next week.`,
  },
  {
    q: "What if I stop for a while?",
    a: "The plan waits. After three weeks without a run it goes back one stage, and carries on from there.",
  },
  {
    q: "Will I run 5 km at the end?",
    a: "The last stage is 30 minutes without a break. How far that takes you depends on your pace, and for many people it is close to 5 km. The 5K plan takes it from there.",
  },
  {
    q: "Can I lift as well?",
    a: "Yes. The runs share the week with your lifting, or stand alone if you choose running only in setup.",
  },
];

/** `/race-plans/first-5k`: for someone who does not run yet. */
export default function RacePlanFirst5k() {
  usePageHead(sitePageHead(sitePage("first5k")));
  return (
    <SiteLayout>
      <section className="pt-6 pb-(--site-gap) md:pt-10">
        <div className="site-container">
          <PlansCrumb />
          <SiteHeadline className="max-w-[11em]">
            From a <span className="whitespace-nowrap">one-minute</span> run to
            30 minutes
          </SiteHeadline>
          <p className="site-lede mt-5 mb-8 max-w-[36em] text-muted-foreground md:mt-7 md:mb-12">
            {capital(STAGES)} stages, from one-minute runs with walks to 30
            minutes without a break. You move on when you’ve done {DONE} of a
            stage’s {RUNS} runs, and a stage waits until you have.
          </p>
          <h2 className="sr-only">The {STAGES} stages</h2>
          <StarterStages />
          <div className="plan-moves">
            <TwoTone size="big" lead={`${capital(RUNS)} runs a week,`}>
              with a rest day between them. Runs carry over, so a week with one
              run in it still counts.
            </TwoTone>
            <TwoTone size="big" lead="No pace to hit.">
              Every run is by feel, slow enough to talk. The app says when to
              run and when to walk.
            </TwoTone>
            <TwoTone size="big" lead="It costs nothing.">
              The whole plan is free, and so is recording every run of it.
            </TwoTone>
          </div>
        </div>
      </section>
      <Questions
        title="Before your first run"
        items={QUESTIONS}
        className="site-white"
      />
      <GetTheApp
        art={
          <div aria-hidden="true">
            <StageBar stage={STARTER.stages[0]} />
          </div>
        }
        title="Start with one minute"
        badge
        next={{ to: "/race-plans/5k", label: "Next: the 5K plan" }}
      />
    </SiteLayout>
  );
}
