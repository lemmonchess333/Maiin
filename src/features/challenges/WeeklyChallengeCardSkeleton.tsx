import { Bar, LineBar } from "@/components/LoadingSkeleton";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import {
  BAND,
  BAND_MEDAL_SIZE,
  BAND_META,
  BAND_NAME,
  BAND_ROW,
  BAND_TIME_LEFT,
  BAND_WORDS,
  WEEKLY_BODY,
  WEEKLY_CARD,
  WEEKLY_LINE_UNDER_BAND,
  WEEKLY_WORDS_ROW,
} from "./challengeBoxes";
import { WEEKLY_CARD_HEIGHT } from "./WeekTop";

/**
 * A medal band's shape while its challenge is still being read: the
 * medal's box, then the time left, the name and who is in it, each a line
 * in its own type. Drawn in the band's own boxes, so the challenge
 * arriving moves nothing under it.
 */
export function ChallengeMedalBandSkeleton({
  medalSize = BAND_MEDAL_SIZE,
}: {
  /** The medal's width in px, as the band is given it. */
  medalSize?: number;
}) {
  return (
    <div className={BAND} data-challenge-medal-band-loading="">
      <div className={BAND_ROW}>
        {/* MedalArt's box: 3 wide to 4 tall. */}
        <Bar
          className="shrink-0 rounded-xl"
          style={{ width: medalSize, height: Math.round((medalSize * 4) / 3) }}
        />
        <div className={BAND_WORDS}>
          <LineBar text={BAND_TIME_LEFT} className="w-20" />
          <LineBar text={BAND_NAME} className="w-40" />
          <LineBar text={BAND_META} className="w-24" />
        </div>
      </div>
    </div>
  );
}

/**
 * The weekly challenge card's place while the challenges are being read,
 * and while the card's own code is loading (Together's fallback).
 *
 * It is the card as someone who has not joined this week's challenge
 * meets it, which is everyone on a Monday and every new account: the
 * medal band, the line under it and the button, with nothing in them. A
 * placeholder shorter than the card moves the league and Circles under it
 * when the card lands.
 *
 * Someone already in the challenge has a second line of words and, with a
 * session in, the challenge's leaders under the button. So once the card
 * has been drawn for an account (`uid`), its placeholder is the height the
 * card last had: the same shape, with the room under it, or cut short
 * where the card was the one line "No active challenges".
 *
 * It imports no drawing and no data, so it can load with the page.
 */
export default function WeeklyChallengeCardSkeleton({
  uid,
}: {
  uid?: string | null;
}) {
  const { height } = useRememberedHeight(uid ? WEEKLY_CARD_HEIGHT : null, {
    keepFor: uid,
  });
  return (
    <div
      className={WEEKLY_CARD}
      style={height !== null ? { height } : undefined}
      aria-hidden="true"
      data-testid="weekly-challenge-loading"
    >
      <ChallengeMedalBandSkeleton />
      <div className={WEEKLY_BODY}>
        <div className={WEEKLY_WORDS_ROW}>
          <div className="min-w-0 flex-1">
            <LineBar text={WEEKLY_LINE_UNDER_BAND} className="w-44" />
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[0, 1, 2].map((tier) => (
                <div key={tier} className="space-y-1">
                  <Bar className="h-1.5 w-full rounded-full" />
                  <LineBar text="text-xs" className="w-12" />
                </div>
              ))}
            </div>
          </div>
        </div>
        {/* The button's box: 44 px, or its label's line where text is set
            larger than that. */}
        <Bar className="min-h-[44px] w-full rounded-xl" />
      </div>
    </div>
  );
}
