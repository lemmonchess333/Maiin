import Circuits from "@/website/lifting/Circuits";
import ComesUp from "@/website/lifting/ComesUp";
import FormGuide from "@/website/lifting/FormGuide";
import MuscleWeek from "@/website/lifting/MuscleWeek";
import TheBar from "@/website/lifting/TheBar";
import YourWay from "@/website/lifting/YourWay";

/** The Lifting page below its set log, fetched as somebody nears it. */
export default function Rest() {
  return (
    <>
      <TheBar />
      <MuscleWeek />
      <ComesUp />
      <FormGuide />
      <Circuits />
      <YourWay />
    </>
  );
}
