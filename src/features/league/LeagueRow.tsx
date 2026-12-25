import { useEffect, useState, type MutableRefObject } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cardClasses } from "@/components/ui/cardClasses";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { leagueRowLine, leagueState } from "./league";
import TierBadge from "./TierBadge";
import { useLeague } from "./useLeague";

/**
 * The weekly league on Together: one quiet row (owner, 24 December 2026),
 * the last on the page: in This week it pushed Discover's search behind the
 * tab bar (25 December 2026). The big card came off the page
 * to keep it calm and nothing took its place, so the league could be
 * opened only from a notice its members get, while the App Store words
 * and the website promise one. The row is the way in: the tier's badge,
 * "Weekly league", and one line that is true today (`leagueRowLine`). Join
 * and everything else are on the page it opens.
 *
 * While the league is read the line's place is held, so the row lands at
 * its own height. One that cannot be read still opens the page, which has
 * Try again.
 */
export default function LeagueRow({
  uid,
  refreshRef,
}: {
  uid: string;
  /** The page's pull to refresh reads the league again too. */
  refreshRef?: MutableRefObject<(() => void) | null>;
}) {
  const { profile } = useAuth();
  const league = useLeague(uid);
  const { reload } = league;
  useEffect(() => {
    if (refreshRef) refreshRef.current = reload;
  }, [refreshRef, reload]);
  // The time left moves on the minute.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const state = leagueState({
    uid,
    optedIn: profile?.leagueOptIn === true,
    status: league.status,
    member: league.member,
    standings: league.standings,
  });
  const tier =
    state.kind === "inGroup" || state.kind === "waiting"
      ? state.tier
      : "bronze";
  const line = league.failed
    ? "Couldn’t load. Open it to try again."
    : leagueRowLine(state, now);

  return (
    <Link
      to="/league"
      onClick={() => toast.dismiss()}
      aria-busy={league.loading || undefined}
      className={cn(
        cardClasses({ size: "compact", tone: "flat", padded: false }),
        "flex items-center gap-[12px] p-3",
        PRESS_CARD
      )}
    >
      <TierBadge tier={tier} size={36} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-snug text-foreground">
          Weekly league
        </span>
        <span className="relative block text-xs leading-snug text-muted-foreground">
          {league.loading ? (
            <>
              &nbsp;
              <span
                aria-hidden="true"
                className="absolute inset-y-[2px] left-0 w-40 max-w-full rounded bg-muted motion-safe:animate-pulse"
              />
            </>
          ) : (
            <InlineNumerals>{line}</InlineNumerals>
          )}
        </span>
      </span>
      <ChevronRight
        className="size-5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    </Link>
  );
}
