import racePlanPage from "@/website/pages/RacePlan";

export default racePlanPage("10k", () =>
  import("@/website/data/plan10k").then((m) => m.PLAN_10K)
);
