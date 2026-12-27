import { AI_VOICES } from "@/website/copy";
import adam from "@/website/home/voices/adam.mp3?no-inline";
import lottie from "@/website/home/voices/lottie.mp3?no-inline";
import peaks from "@/website/home/voices/peaks.json";
import TwoTone from "@/website/parts/TwoTone";
import VoiceClip from "@/website/parts/VoiceClip";

/** The app's two coaches saying the cue the first repeat starts with. A
 *  file of its own, so a page that may not show them yet fetches nothing. */
export default function Voices({ cue }: { cue: string }) {
  return (
    <>
      <TwoTone lead="Two voices, Lottie and Adam.">
        They call the splits and the changes, so the phone can stay in a pocket.
      </TwoTone>
      <div className="mt-5 grid gap-3">
        <VoiceClip
          src={lottie}
          peaks={peaks.lottie}
          who="Lottie"
          about="as the first repeat starts"
          words={cue}
        />
        <VoiceClip
          src={adam}
          peaks={peaks.adam}
          who="Adam"
          about="the same line"
          words={cue}
        />
      </div>
      <p className="site-small mt-3 text-muted-foreground">{AI_VOICES}</p>
    </>
  );
}
