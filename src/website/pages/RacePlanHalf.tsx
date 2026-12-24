import racePlanPage from "@/website/pages/RacePlan";

export default racePlanPage("half", () =>
  import("@/website/data/planHalf").then((m) => m.PLAN_HALF)
);
