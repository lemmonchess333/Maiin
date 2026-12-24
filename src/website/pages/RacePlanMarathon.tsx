import RacePlan from "@/website/pages/RacePlan";
import { PLAN_WEEKS } from "@/website/siteFigures";

export default function RacePlanMarathon() {
  return (
    <RacePlan
      page="planMarathon"
      title={`A ${PLAN_WEEKS.marathon}-week marathon plan with two lifts a week`}
      lede="This is the plan Tropos makes for one runner, week by week. Yours starts from your own race date, days and pace."
      next={{ to: "/race-plans", label: "Every race plan" }}
    />
  );
}
