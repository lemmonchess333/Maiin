import { Button } from "@/components/ui/Button";
import { SECONDARY_ON_CARD_EDGE } from "@/components/ui/buttonClasses";
import RestrictedNotice from "@/components/social/RestrictedNotice";
import { cn } from "@/lib/utils";
import { lockedLine, showsJoinedCount } from "./league";
import { JOIN_ACTION, JOIN_STACK } from "./leagueCardBoxes";
import LeagueJoinedBar from "./LeagueJoinedBar";
import LeagueJoinWords from "./LeagueJoinWords";
import TierBadge from "./TierBadge";

/**
 * What weekly leagues are, what joining shows and to whom, and Join (Soc15
 * call 3). On the Social card for someone who has not joined, and on the
 * league page. A league shows a first name, a photo and a week's points to
 * about twenty people who may be strangers, so the line says so before the
 * button, in plain words.
 *
 * Until groups are made (App1 Q6, `src/lib/fillingUp.ts`) it says what the
 * league starts at, how many are in so far once there are 3, with a bar of
 * them, and Join stays: the people who join now are the ones it starts
 * with. Before the server has counted anyone there is no figure to read,
 * and the line says what it starts at with no number.
 *
 * Join is a quiet button: the page's filled one is the weekly challenge's
 * (ChallengeList). A restricted account sees why it cannot join instead.
 *
 * `statusLoading`: the league's figure has not been read yet. The words
 * and Join need nothing read, so they are shown at once, and the block
 * that says what the league is waiting for is left out until it is known
 * whether it is waiting: before the read it could only guess. Join sits
 * at the foot of the column (`leagueCardBoxes`), so a card held at the
 * height it last had keeps that block's room above the button.
 */
export default function LeagueJoin({
  joined,
  needed,
  open,
  statusLoading = false,
  restricted,
  busy,
  onJoin,
  headingLevel = "h3",
}: {
  /** How many have joined and trained lately; null before the server
   *  has counted anyone. */
  joined: number | null;
  needed: number;
  open: boolean;
  statusLoading?: boolean;
  restricted: boolean;
  busy: boolean;
  onJoin: () => void;
  headingLevel?: "h2" | "h3";
}) {
  return (
    <div className={JOIN_STACK}>
      <LeagueJoinWords
        headingLevel={headingLevel}
        badges={
          <>
            <TierBadge tier="bronze" size={28} />
            <TierBadge tier="gold" size={34} className="relative" />
            <TierBadge tier="diamond" size={28} />
          </>
        }
      />
      {!open && !statusLoading && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-foreground text-pretty">
            {lockedLine(joined ?? 0, needed)}
          </p>
          {joined !== null && showsJoinedCount(joined) && (
            <LeagueJoinedBar joined={joined} needed={needed} />
          )}
        </div>
      )}
      {restricted ? (
        <div className={JOIN_ACTION}>
          <RestrictedNotice />
        </div>
      ) : (
        <Button
          variant="secondary"
          fullWidth
          loading={busy}
          onClick={onJoin}
          className={cn(SECONDARY_ON_CARD_EDGE, JOIN_ACTION)}
        >
          Join the league
        </Button>
      )}
    </div>
  );
}
