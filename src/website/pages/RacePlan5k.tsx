import racePlanPage from "@/website/pages/RacePlan";

export default racePlanPage("5k", () =>
  import("@/website/data/plan5k").then((m) => m.PLAN_5K)
);
