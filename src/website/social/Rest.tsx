import Challenges from "@/website/social/Challenges";
import League from "@/website/social/League";
import RaceAStretch from "@/website/social/RaceAStretch";
import RaceSpaces from "@/website/social/RaceSpaces";
import SendACard from "@/website/social/SendACard";
import WhoSees from "@/website/social/WhoSees";

/** Social below its first Circle, whose script comes as somebody nears it. */
export default function Rest() {
  return (
    <>
      <RaceAStretch />
      <RaceSpaces />
      <Challenges />
      <League />
      <WhoSees />
      <SendACard />
    </>
  );
}
