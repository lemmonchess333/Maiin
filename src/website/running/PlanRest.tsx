import type { SitePlan } from "@/website/data/types";
import Questions from "@/website/parts/Questions";
import TwoTone from "@/website/parts/TwoTone";
import { PLAN_QUESTIONS, costOf } from "@/website/running/planAnswers";
import PlanRaceDay from "@/website/running/PlanRaceDay";
import TheTest from "@/website/running/TheTest";
import WeekByWeek from "@/website/running/WeekByWeek";

/** A plan's page under the plan itself: the weeks as words, what this
 *  distance is about, what moves, the race, the cost and the questions. */
export default function PlanRest({
  plan,
  name,
}: {
  plan: SitePlan;
  /** "the 10K plan" */
  name: string;
}) {
  const cost = costOf(plan.free);
  return (
    <>
      <WeekByWeek plan={plan} />

      <TheTest plan={plan} />

      <section className="site-section">
        <div className="site-container">
          <h2 className="site-h2">What moves when you use it</h2>
          <div className="plan-moves">
            <TwoTone size="big" lead="Each week is set when it starts,">
              from what you’ve run. The weeks after it are a guide until then.
            </TwoTone>
            <TwoTone size="big" lead="Ill or busy?">
              Adjust that week and the race stays where it is.
            </TwoTone>
            <TwoTone size="big" lead="Got faster?">
              After a race or a time trial, Tropos offers you new paces. You
              choose whether to take them.
            </TwoTone>
          </div>
        </div>
      </section>

      <PlanRaceDay race={plan.key} name={plan.race} />

      <section className="site-section pb-0!">
        <div className="site-container plan-cost">
          <h2 className="site-h2">What it costs</h2>
          <TwoTone size="big" lead={cost.lead}>
            {cost.rest}
          </TwoTone>
        </div>
      </section>

      <Questions title={`About ${name}`} items={PLAN_QUESTIONS[plan.key]} />
    </>
  );
}
