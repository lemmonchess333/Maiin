import type { ReactNode } from "react";
import { Clock } from "lucide-react";
import SectionLabel from "@/components/ui/SectionLabel";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { cn } from "@/lib/utils";
import {
  BAND,
  BAND_MEDAL_SIZE,
  BAND_META,
  BAND_NAME,
  BAND_ROW,
  BAND_WORDS,
} from "./challengeBoxes";
import MedalArt from "./MedalArt";
import { rowMedalFace } from "./rowMedal";
import type { Challenge, ChallengeParticipant } from "./useChallenges";

/**
 * A challenge's header (Soc16): the medal it is working toward, at poster
 * size, on the card's flat surface, beside the time left and its name.
 *
 * No photograph. A challenge's picture is its own medal, as Strava's, Nike
 * Run Club's and Garmin's are: a stock photo of someone else was the same
 * for every person and said nothing of the goal, where the medal carries
 * the goal's figure and the tier it wins. The medal is the colour; there
 * is no light behind it and no filled band (DESIGN_GUIDE §14o).
 *
 * Returns null for a challenge that awards no medal (the community goal)
 * or sets no tiers, so the caller draws its own header for those.
 *
 * Its boxes are `challengeBoxes`' BAND ones, which its loading shape
 * (`ChallengeMedalBandSkeleton`) is drawn in too.
 */
export default function ChallengeMedalBand({
  challenge,
  progress,
  timeLeft,
  medalSize = BAND_MEDAL_SIZE,
  children,
  meta,
}: {
  challenge: Challenge;
  /** The person's place in it, when they have joined: the medal is then
   *  the next tier above the one they hold. */
  progress?: ChallengeParticipant | null;
  /** "4 days left", or empty for none. */
  timeLeft?: string;
  /** The medal's width in px; its height is a third more. */
  medalSize?: number;
  /** Drawn over the band's corner (the sheet's tier badge). */
  children?: ReactNode;
  /** A line under the name: who is in it (the weekly card's
   *  `ChallengePeople`). */
  meta?: ReactNode;
}) {
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  const face = rowMedalFace(challenge, progress, liftUnit, distanceUnit);
  if (!face) return null;
  return (
    <div className={BAND} data-challenge-medal-band="">
      <div className={cn(BAND_ROW, children ? "pr-[44px]" : "")}>
        <MedalArt {...face} size={medalSize} className="shrink-0" />
        <div className={BAND_WORDS}>
          {timeLeft && (
            <SectionLabel className="flex items-center gap-1">
              <Clock className="size-3" aria-hidden />
              {timeLeft}
            </SectionLabel>
          )}
          {/* Two lines before it gives way: at 320 px and 135% text one
              line cut "July Distance Club" to "July Distan…". */}
          <p
            className={cn(
              BAND_NAME,
              "line-clamp-2 break-words text-foreground"
            )}
          >
            {challenge.name}
          </p>
          {meta && <div className={BAND_META}>{meta}</div>}
        </div>
      </div>
      {children}
    </div>
  );
}
