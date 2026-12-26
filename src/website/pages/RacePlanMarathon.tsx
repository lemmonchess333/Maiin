import racePlanPage from "@/website/pages/RacePlan";

export default racePlanPage("marathon", () =>
  import("@/website/data/planMarathon").then((m) => m.PLAN_MARATHON)
);
