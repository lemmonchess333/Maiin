import RacePlan from "@/website/pages/RacePlan";
import { PLAN_WEEKS } from "@/website/siteFigures";

export default function RacePlanHalf() {
  return (
    <RacePlan
      page="planHalf"
      title={`A ${PLAN_WEEKS.half}-week half marathon plan that keeps your lifting`}
      lede="This is the plan Tropos makes for one runner, week by week. Yours starts from your own race date, days and pace."
      next={{ to: "/race-plans/marathon", label: "Next: the marathon plan" }}
    />
  );
}
