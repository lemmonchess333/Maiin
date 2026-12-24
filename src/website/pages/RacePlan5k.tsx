import RacePlan from "@/website/pages/RacePlan";
import { PLAN_WEEKS } from "@/website/siteFigures";

export default function RacePlan5k() {
  return (
    <RacePlan
      page="plan5k"
      title={`An ${PLAN_WEEKS["5k"]}-week 5K plan, free from start to finish`}
      lede="This is the plan Tropos makes for one runner, week by week. Yours starts from your own race date, days and pace."
      next={{ to: "/race-plans/10k", label: "Next: the 10K plan" }}
    />
  );
}
