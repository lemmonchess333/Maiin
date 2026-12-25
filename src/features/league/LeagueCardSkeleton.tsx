import { cardClasses } from "@/components/ui/cardClasses";
import { Bar, LineBar, WordBar } from "@/components/LoadingSkeleton";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import { cn } from "@/lib/utils";
import {
  GROUP_BADGE_SIZE,
  GROUP_BAR,
  GROUP_BODY,
  GROUP_FOOT,
  GROUP_HEAD,
  GROUP_PLACE,
  GROUP_POINTS,
  GROUP_POINTS_FIGURE,
  GROUP_TIER,
  GROUP_WORDS,
  JOIN_ACTION,
  JOIN_CARD,
  JOIN_STACK,
  LEAGUE_CARD_HEIGHT,
} from "./leagueCardBoxes";
import LeagueJoinWords from "./LeagueJoinWords";

/**
 * The league card's place on Together while the card is not there yet:
 * while its code is loading (the page's own fallback for it) and, for
 * someone who has joined, while their league is being read.
 *
 * The card is about 230 px for someone who has not joined and about
 * 138 px for someone in a group, so no one block holds the place of
 * both, and a placeholder the wrong height moves the Circles under it
 * when the card lands. Whether the person has joined is on their profile,
 * which the page already holds, so the placeholder can be the right one
 * of the two before anything is read.
 *
 *   not joined  the card's own opening words (`LeagueJoinWords`), which
 *               need nothing read, with a block for the badges and one
 *               for Join
 *   joined      the shape of the card for someone in a group this week,
 *               in that card's own boxes (`leagueCardBoxes`)
 *
 * Neither is every card. Until the league starts, the card for someone
 * who has not joined also says what it is waiting for, and someone who
 * has joined and is waiting for Monday's groups has a shorter card than a
 * group's. So the card remembers its height for the account (`uid`), and
 * the placeholder is that tall the next time:
 *
 *   not joined  at least that tall, with Join at its foot, so the room
 *               above the button is the waiting line's
 *   joined      exactly that tall. In a shorter card the rows that do not
 *               fit are left out, not cut through: the column wraps, and
 *               what wraps is outside the card
 */
export default function LeagueCardSkeleton({
  optedIn,
  uid,
}: {
  optedIn: boolean;
  uid: string;
}) {
  const { height } = useRememberedHeight(LEAGUE_CARD_HEIGHT, {
    keepFor: uid,
  });

  if (!optedIn) {
    return (
      <div
        className={cn(cardClasses({ tone: "flat" }), JOIN_CARD)}
        style={height !== null ? { minHeight: height } : undefined}
        data-testid="league-card-loading"
      >
        <div className={JOIN_STACK}>
          <LeagueJoinWords
            badges={
              /* The three badges as one block: 28, 34 and 28 px wide,
                 overlapping by 10, and as tall as the middle one. */
              <Bar style={{ width: 70, height: 38 }} />
            }
          />
          {/* Join's box: 44 px, or its label's line where text is set
              larger than that. */}
          <Bar className={cn("min-h-[44px] w-full rounded-xl", JOIN_ACTION)} />
        </div>
      </div>
    );
  }

  const held = height !== null;
  return (
    <div
      aria-hidden="true"
      className={cn(
        cardClasses({ tone: "flat", padded: false }),
        "relative block overflow-hidden"
      )}
      style={held ? { height } : undefined}
      data-testid="league-card-loading"
    >
      <div
        className={cn(
          GROUP_BODY,
          /* A pixel over the card's height, so a row is not wrapped
             for a height that was rounded down. Each row is the card's
             width and the column's gap is wider than the card's padding,
             so a row that wraps starts past the card's edge. */
          held &&
            "flex h-[calc(100%+1px)] flex-col flex-wrap content-start gap-x-8 [&>*]:w-full"
        )}
      >
        <div className={GROUP_HEAD}>
          <Bar
            className="shrink-0"
            style={{
              width: GROUP_BADGE_SIZE,
              height: Math.round((GROUP_BADGE_SIZE * 72) / 64),
            }}
          />
          <div className={GROUP_WORDS}>
            <LineBar text={GROUP_TIER} className="w-24" />
            <LineBar text={GROUP_PLACE} className="w-20" />
          </div>
          <p aria-hidden className={GROUP_POINTS}>
            <span className={GROUP_POINTS_FIGURE}>
              <WordBar className="w-12" />
            </span>
          </p>
        </div>
        <Bar className={cn(GROUP_BAR, "w-full")} />
        <div className={GROUP_FOOT}>
          <LineBar as="span" className="w-24" />
          <LineBar as="span" className="w-20" />
        </div>
      </div>
    </div>
  );
}
