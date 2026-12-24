import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { LEAGUE_LIGHT } from "@/features/league/leaguePalettes";
import { cardClasses } from "@/components/ui/cardClasses";
import { Button } from "@/components/ui/Button";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
  endsLine,
  leagueCardState,
  lockedLine,
  pointsLine,
  showsJoinedCount,
  sessionsLine,
} from "./league";
import { ordinal, tierName } from "./leagueRules";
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
  JOIN_CARD,
  LEAGUE_CARD_HEIGHT,
} from "./leagueCardBoxes";
import LeagueCardSkeleton from "./LeagueCardSkeleton";
import LeagueJoin from "./LeagueJoin";
import LeagueJoinedBar from "./LeagueJoinedBar";
import TierBadge from "./TierBadge";
import { useLeague } from "./useLeague";
import { useLeagueJoin } from "./useLeagueJoin";
import { PRESS_CARD } from "@/components/ui/buttonClasses";

/**
 * The weekly league on Social (Soc15 call 3), in Together's "This week",
 * under the weekly challenge: both are this week's, and both end on
 * Sunday. Four states:
 *
 *   not joined   what a league is, what joining shows and to whom, Join,
 *                and while it fills, what it starts at
 *   locked       joined, and the league is waiting for enough people:
 *                "The league starts once 10 people have joined. 4 so far."
 *   waiting      joined, and the next groups are made on Monday
 *   in a group   the tier, the place ("4th of 18"), the points, the
 *                sessions against the plan ("3 of 4 sessions") and
 *                "Ends Sunday"; the card opens the league page
 *
 * Drawn from a person's first day (App1 Q6, `src/lib/fillingUp.ts`): the
 * server makes no group under 10, so until then the card offers Join and
 * says what the league starts at and how many are in so far.
 *
 * Social may be loud (DESIGN_GUIDE §14l): the group's card wears its
 * tier's metal.
 *
 * While the league is being read the card holds the place of the state it
 * will most likely be in. Whether the person has joined is on their
 * profile, known before any read. Someone who has not joined is shown the
 * card at once, words and Join, with only the line about what the league
 * is waiting for still to come. Someone who has joined gets the shape of
 * their group's card (`LeagueCardSkeleton`). One block for everyone
 * cannot be both: the not-joined card is about 90 px taller than a
 * group's, and a placeholder the wrong height pushes Circles and Discover
 * down the page when the card lands.
 *
 * Neither guess is every card: the waiting line, its bar and the card of
 * someone waiting for Monday are other heights. So the card remembers its
 * own height for the account, and the next time its placeholder is that
 * tall (`LeagueCardSkeleton`). For someone who has not joined, the card
 * itself is held at that height while the league is read, with Join at
 * its foot, so the waiting line lands in room above the button and the
 * button stays where it is. The line saying the league could not be read
 * is not remembered: the place held is the card's.
 */
export default function LeagueCard({ uid }: { uid: string }) {
  const { profile } = useAuth();
  const optedIn = profile?.leagueOptIn === true;
  const league = useLeague(uid);
  const { isRestricted } = useRestrictedStatus(uid);
  const sharing = useLeagueJoin(league.reload);
  const { measure, height: lastHeight } = useRememberedHeight(
    LEAGUE_CARD_HEIGHT,
    { keepFor: uid }
  );

  if (league.loading && optedIn)
    return <LeagueCardSkeleton optedIn uid={uid} />;

  if (league.failed) {
    return (
      <div
        className={cardClasses({
          tone: "flat",
          className: "flex flex-wrap items-center justify-between gap-3",
        })}
      >
        <p className="text-sm text-muted-foreground">
          Couldn&rsquo;t load your league.
        </p>
        <Button variant="secondary" onClick={league.reload}>
          Try again
        </Button>
      </div>
    );
  }

  const state = leagueCardState({
    uid,
    optedIn,
    status: league.status,
    member: league.member,
    standings: league.standings,
  });

  if (state.kind === "notJoined") {
    return (
      <section
        // Measured once the league is read: before that the card is
        // either short of its waiting line or held at its last height.
        ref={league.loading ? undefined : measure}
        aria-label="Weekly leagues"
        // Still filling in while the league's figure is read: the line
        // about what it is waiting for comes with that read.
        aria-busy={league.loading || undefined}
        className={cn(cardClasses({ tone: "flat" }), JOIN_CARD)}
        style={
          league.loading && lastHeight !== null
            ? { minHeight: lastHeight }
            : undefined
        }
      >
        <LeagueJoin
          joined={state.joined}
          needed={state.needed}
          open={state.open}
          statusLoading={league.loading}
          restricted={isRestricted}
          busy={sharing.busy === "join"}
          onJoin={() => void sharing.join()}
        />
      </section>
    );
  }

  if (state.kind === "locked" || state.kind === "waiting") {
    const locked = state.kind === "locked";
    return (
      <Link
        ref={measure}
        to="/league"
        onClick={() => toast.dismiss()}
        className={cardClasses({
          tone: "flat",
          className: cn(
            "relative flex flex-wrap items-start gap-[12px]",
            PRESS_CARD
          ),
        })}
      >
        <TierBadge
          tier={locked ? "bronze" : state.tier}
          size={40}
          className="shrink-0"
        />
        {/* The words keep 12em, else they drop under the badge: at large
            text on a narrow phone a column beside it held a word a line.
            The chevron sits in the corner, clear of them. */}
        <div className="min-w-[min(12em,100%)] flex-1 space-y-1 pr-[28px]">
          <h3 className="text-base font-bold leading-snug text-foreground">
            {locked ? "Weekly league" : `${tierName(state.tier)} league`}
          </h3>
          {locked ? (
            <>
              <p className="text-sm leading-snug text-foreground text-pretty">
                {lockedLine(state.joined, state.needed)}
              </p>
              {showsJoinedCount(state.joined) && (
                <LeagueJoinedBar joined={state.joined} needed={state.needed} />
              )}
            </>
          ) : (
            <p className="text-sm leading-snug text-foreground text-pretty">
              You&rsquo;re in. Your group starts on Monday.
            </p>
          )}
        </div>
        <ChevronRight
          className="absolute right-[12px] top-[22px] size-5 text-muted-foreground"
          aria-hidden="true"
        />
      </Link>
    );
  }

  const { me, ranked, tier, weekKey } = state;
  const metal = LEAGUE_LIGHT[tier];
  return (
    <Link
      ref={measure}
      to="/league"
      onClick={() => toast.dismiss()}
      aria-label={`${tierName(tier)} league: ${ordinal(me.rank)} of ${ranked.length}, ${pointsLine(me.points)}, ${sessionsLine(me.done, me.planned)}. ${endsLine(weekKey)}. See the league`}
      className={cn(
        cardClasses({ tone: "flat", padded: false }),
        "relative block overflow-hidden",
        PRESS_CARD
      )}
      data-testid="league-card"
    >
      <div className={GROUP_BODY}>
        <div className={GROUP_HEAD}>
          <TierBadge tier={tier} size={GROUP_BADGE_SIZE} className="shrink-0" />
          <div className={GROUP_WORDS}>
            <p className={cn(GROUP_TIER, "text-muted-foreground")}>
              {tierName(tier)} league
            </p>
            <p className={cn(GROUP_PLACE, "text-foreground")}>
              <span className="font-figure tabular-nums">
                {ordinal(me.rank)}
              </span>{" "}
              of{" "}
              <span className="font-figure tabular-nums">{ranked.length}</span>
            </p>
          </div>
          <p className={GROUP_POINTS}>
            <span
              className={cn(
                GROUP_POINTS_FIGURE,
                "font-figure tabular-nums text-foreground"
              )}
            >
              {me.points}
            </span>{" "}
            <span className="text-xs text-muted-foreground">
              {me.points === 1 ? "point" : "points"}
            </span>
          </p>
        </div>
        <div
          className={cn(GROUP_BAR, "overflow-hidden track-cut")}
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full"
            style={{
              width: `${Math.min(100, me.points)}%`,
              background: metal,
            }}
          />
        </div>
        <div className={GROUP_FOOT}>
          <span className="font-mono tabular-nums text-foreground">
            {sessionsLine(me.done, me.planned)}
          </span>
          <span className="flex items-center gap-1 text-muted-foreground">
            {endsLine(weekKey)}
            <ChevronRight className="size-4" aria-hidden="true" />
          </span>
        </div>
      </div>
    </Link>
  );
}
