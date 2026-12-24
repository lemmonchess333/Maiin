import RacePlan from "@/website/pages/RacePlan";

export default function RacePlanFirst5k() {
  return (
    <RacePlan
      page="first5k"
      title="From a one-minute run to 30 minutes"
      lede="Nine stages, from one-minute runs with walks to 30 minutes without a break. You move on when you’ve done two of a stage’s three runs, and you can stay on one as long as you like."
      next={{ to: "/race-plans/5k", label: "Next: the 5K plan" }}
    />
  );
}
