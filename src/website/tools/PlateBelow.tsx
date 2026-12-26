import GetTheApp from "@/website/blocks/GetTheApp";
import TwoTone from "@/website/parts/TwoTone";
import OtherTools from "@/website/tools/OtherTools";
import TheSum from "@/website/tools/TheSum";

/** Below the plate calculator: how the plates are picked. */
export default function PlateBelow() {
  return (
    <>
      <TheSum
        title="How the plates are picked"
        steps={[
          {
            name: "One side",
            what: "The weight, less the bar, halved.",
          },
          {
            name: "Heaviest first",
            what: "The largest plate that fits goes on, then the next, until nothing is left. The big ones sit nearest the middle.",
          },
          {
            name: "Between two",
            what: "If your plates can’t make the weight, you get the nearest one they can, and it says so.",
          },
          {
            name: "Warm-ups",
            what: "The empty bar for 10, half the weight for 5, 70% for 3, and 85% for 2 when the set is 6 reps or fewer. A light weight needs fewer.",
          },
        ]}
      >
        <TwoTone lead="In the app, this opens from the set you’re on.">
          Tell Tropos if you lift in pounds or your gym has the small plates,
          and your plan asks for weights you can load.
        </TwoTone>
      </TheSum>
      <OtherTools here="toolPlates" />
      <GetTheApp
        title="Bring it to the gym"
        line="The plates, the warm-ups, the last weight you lifted and a rest timer, on the screen where you log the set."
        next={{ to: "/lifting", label: "See lifting" }}
        badge
      />
    </>
  );
}
