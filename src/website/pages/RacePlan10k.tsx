import RacePlan from "@/website/pages/RacePlan";
import { PLAN_WEEKS } from "@/website/siteFigures";

export default function RacePlan10k() {
  return (
    <RacePlan
      page="plan10k"
      title={`A ${PLAN_WEEKS["10k"]}-week 10K plan with two lifts a week`}
      lede="This is the plan Tropos makes for one runner, week by week. Yours starts from your own race date, days and pace."
      next={{
        to: "/race-plans/half-marathon",
        label: "Next: the half marathon plan",
      }}
    />
  );
}
