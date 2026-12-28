import Challenges from "@/website/social/Challenges";
import CircleOfEight from "@/website/social/CircleOfEight";
import League from "@/website/social/League";
import RaceAStretch from "@/website/social/RaceAStretch";
import RaceSpaces from "@/website/social/RaceSpaces";
import SendACard from "@/website/social/SendACard";
import WhoSees from "@/website/social/WhoSees";

/** Social below its first screen, whose script comes as somebody nears it. */
export default function Rest() {
  return (
    <>
      <CircleOfEight />
      <RaceAStretch />
      <RaceSpaces />
      <Challenges />
      <League />
      <WhoSees />
      <SendACard />
    </>
  );
}
