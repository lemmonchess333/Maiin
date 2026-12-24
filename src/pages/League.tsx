import { Fragment, useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useAuth, useUid } from "@/lib/auth";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { goBackOr } from "@/lib/backNavigation";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import Avatar from "@/components/Avatar";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import ProfileLink from "@/components/social/ProfileLink";
import RestrictedNotice from "@/components/social/RestrictedNotice";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { cardClasses } from "@/components/ui/cardClasses";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { Skeleton } from "@/components/LoadingSkeleton";
import LeagueIntro, { LeagueMoves } from "@/features/league/LeagueIntro";
import LeagueJoinedBar from "@/features/league/LeagueJoinedBar";
import LeagueResultGate from "@/features/league/LeagueResultGate";
import TierBadge from "@/features/league/TierBadge";
import {
  countdownLine,
  leagueState,
  lockedLine,
  sessionsLine,
  showsJoinedCount,
  type RankedStanding,
} from "@/features/league/league";
import {
  demotionCount,
  promotionCount,
  tierName,
} from "@/features/league/leagueRules";
import { useLeague } from "@/features/league/useLeague";
import { useLeagueJoin } from "@/features/league/useLeagueJoin";

/**
 * The weekly league (Soc15 call 3): this week's group in full, your row
 * picked out, a line under the places that move up and one above the
 * places that move down, the time left in your week, and Leave the league.
 *
 * Someone either of you has blocked is left out of what you see, as on
 * every social surface (`useBlockedUsers`); the places still count
 * everyone, so the numbers can skip one.
 *
 * Before there is a group to show the page says what a league is
 * (`LeagueIntro`): the five badges, how points work, and Join or what the
 * person is waiting for (App1 Q6, `src/lib/fillingUp.ts`).
 *
 * How last week went is revealed here once, over the page
 * (`LeagueResultGate`): Together's row and Monday's notice both open it.
 */
export default function League() {
  const uid = useUid();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const league = useLeague(uid);
  const { blocked, ready: blockedReady = true } = useBlockedUsers();
  const { isRestricted } = useRestrictedStatus(uid ?? undefined);
  const sharing = useLeagueJoin(league.reload);
  const optedIn = profile?.leagueOptIn === true;
  const [confirmLeave, setConfirmLeave] = useState(false);
  // The countdown moves on the minute.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const leave = (
    <div className="flex justify-center pt-1">
      <Button
        variant="ghost"
        loading={sharing.busy === "leave"}
        className="text-destructive-strong hover:bg-destructive/10"
        onClick={() => {
          haptic("light");
          setConfirmLeave(true);
        }}
      >
        Leave the league
      </Button>
    </div>
  );

  let body: ReactNode;
  if (!uid || league.loading || !blockedReady) {
    body = (
      <ul aria-label="Loading the league" className="space-y-2">
        {[0, 1, 2, 3].map((i) => (
          <li
            key={i}
            className="flex items-center gap-3 rounded-xl bg-card p-3 surface-flat"
          >
            <Skeleton className="size-6 rounded-full" />
            <Skeleton className="size-9 rounded-full" />
            <Skeleton className="h-4 w-32 rounded" />
          </li>
        ))}
      </ul>
    );
  } else if (league.failed) {
    body = (
      <ErrorState
        title="Couldn’t load your league"
        description="Check your connection and try again."
        retry={{ onClick: league.reload }}
      />
    );
  } else {
    const state = leagueState({
      uid,
      optedIn,
      status: league.status,
      member: league.member,
      standings: league.standings,
    });
    if (state.kind === "notJoined") {
      body = (
        <>
          <LeagueIntro tier="bronze" title="Scored against your own plan">
            {!state.open && (
              <Filling joined={state.joined} needed={state.needed} />
            )}
            {isRestricted ? (
              <RestrictedNotice />
            ) : (
              <div className="w-full space-y-3">
                {/* What joining shows, and to whom, before the button. */}
                <p className="text-xs leading-snug text-muted-foreground text-pretty">
                  The people in your group, about 20, see your first name, photo
                  and weekly points. Nobody else does, and you can leave at any
                  time.
                </p>
                <Button
                  variant="primary"
                  fullWidth
                  loading={sharing.busy === "join"}
                  onClick={() => void sharing.join()}
                >
                  Join the league
                </Button>
              </div>
            )}
          </LeagueIntro>
          <LeagueMoves />
        </>
      );
    } else if (state.kind === "locked" || state.kind === "waiting") {
      const locked = state.kind === "locked";
      body = (
        <>
          <LeagueIntro
            tier={locked ? "bronze" : state.tier}
            title={locked ? "You’re in" : `${tierName(state.tier)} league`}
          >
            {locked ? (
              <Filling joined={state.joined} needed={state.needed} />
            ) : (
              <p className="text-sm font-medium text-foreground">
                Your group starts on Monday.
              </p>
            )}
            {locked && (
              <Button
                variant="secondary"
                fullWidth
                onClick={() => navigate("/social?tab=find")}
              >
                Invite a friend
              </Button>
            )}
            <p className="text-xs text-muted-foreground text-pretty">
              Groups of about 20 are made each Monday from people who trained in
              the last 14 days.
            </p>
          </LeagueIntro>
          <LeagueMoves />
          {leave}
        </>
      );
    } else {
      body = (
        <>
          <Standings
            uid={uid}
            ranked={state.ranked}
            tier={state.tier}
            countdown={countdownLine(state.weekKey, now)}
            blocked={blocked}
            selfPhoto={profile?.photoURL ?? undefined}
            selfInitial={profile?.displayName?.charAt(0)}
          />
          {leave}
        </>
      );
    }
  }

  return (
    <div className="space-y-4">
      <BackButton
        label="Back"
        aria-label="Back"
        quiet
        onClick={() => {
          haptic("light");
          goBackOr(navigate, "/social");
        }}
      />
      <h1 className="text-h1 font-extrabold text-foreground">League</h1>
      {body}
      {uid && <LeagueResultGate key={uid} uid={uid} held={confirmLeave} />}
      <ConfirmDialog
        open={confirmLeave}
        title="Leave the league?"
        description="Your row comes out of this week’s group now, and you won’t be placed in the next one. You can join again any time, starting in Bronze."
        confirmLabel="Leave"
        destructive
        onConfirm={() => {
          setConfirmLeave(false);
          void sharing.leave();
        }}
        onCancel={() => setConfirmLeave(false)}
      />
    </div>
  );
}

/** What the league is waiting for, with a bar of who is in once there are
 *  enough people to count aloud. */
function Filling({
  joined,
  needed,
}: {
  /** Null before the server has counted anyone. */
  joined: number | null;
  needed: number;
}) {
  const count = joined ?? 0;
  return (
    <div className="w-full space-y-2">
      <p className="text-sm font-medium text-foreground text-pretty">
        <InlineNumerals>{lockedLine(count, needed)}</InlineNumerals>
      </p>
      {showsJoinedCount(count) && (
        <LeagueJoinedBar joined={count} needed={needed} />
      )}
    </div>
  );
}

function Standings({
  uid,
  ranked,
  tier,
  countdown,
  blocked,
  selfPhoto,
  selfInitial,
}: {
  uid: string;
  ranked: RankedStanding[];
  tier: RankedStanding["tier"];
  countdown: string;
  blocked: ReadonlySet<string>;
  selfPhoto?: string;
  selfInitial?: string;
}) {
  const n = ranked.length;
  // A group can hold more than one tier: the lines show where any member
  // can still move.
  const up = ranked.some((s) => s.tier !== "diamond") ? promotionCount(n) : 0;
  const down = ranked.some((s) => s.tier !== "bronze") ? demotionCount(n) : 0;
  const shown = ranked.filter((s) => s.uid === uid || !blocked.has(s.uid));
  const firstBelowUp = shown.findIndex((s) => s.rank > up);
  const firstDown = shown.findIndex((s) => s.rank > n - down);

  return (
    <>
      <div
        className={cn(
          cardClasses({ padded: false }),
          "relative overflow-hidden"
        )}
      >
        <div className="relative flex flex-col items-center gap-2 p-4 text-center">
          <TierBadge tier={tier} size={72} />
          <h2 className="text-h2 font-extrabold">{tierName(tier)} league</h2>
          <p className="text-sm font-medium text-foreground" role="timer">
            {countdown}
          </p>
          <p className="text-xs text-muted-foreground text-pretty">
            Points are the share of your plan done this week. 100 is every
            planned session; more than the plan adds nothing.
          </p>
        </div>
      </div>

      <ol
        aria-label={`${tierName(tier)} league standings`}
        className="space-y-2"
      >
        {shown.map((s, i) => (
          <Fragment key={s.uid}>
            {up > 0 && i === firstBelowUp && i > 0 && (
              <ZoneLine kind="up" count={up} />
            )}
            {down > 0 && i === firstDown && (
              <ZoneLine kind="down" count={down} />
            )}
            <StandingRow
              standing={s}
              self={s.uid === uid}
              selfPhoto={selfPhoto}
              selfInitial={selfInitial}
            />
          </Fragment>
        ))}
        {up > 0 && firstBelowUp === -1 && shown.length > 0 && (
          <ZoneLine kind="up" count={up} />
        )}
      </ol>
      {down > 0 && (
        <p className="text-xs text-muted-foreground text-pretty">
          A week with no sessions moves you down a tier, wherever you finish.
        </p>
      )}
    </>
  );
}

/** The line under the places that move up, or above those that move down. */
function ZoneLine({ kind, count }: { kind: "up" | "down"; count: number }) {
  const Icon = kind === "up" ? ArrowUp : ArrowDown;
  const label =
    kind === "up"
      ? `Top ${count} move up a tier`
      : `Bottom ${count} move down a tier`;
  return (
    <li
      role="separator"
      aria-label={label}
      className={cn(
        "flex items-center gap-2 py-1 text-xs font-semibold",
        kind === "up" ? "text-foreground" : "text-muted-foreground"
      )}
    >
      {/* The rules give way before the words do: at large text on a
          narrow phone the label wraps rather than running off. */}
      <span
        className="h-px min-w-[12px] flex-1 bg-current opacity-40"
        aria-hidden="true"
      />
      <span className="flex min-w-0 items-center gap-1 text-center">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 text-pretty">{label}</span>
      </span>
      <span
        className="h-px min-w-[12px] flex-1 bg-current opacity-40"
        aria-hidden="true"
      />
    </li>
  );
}

function StandingRow({
  standing,
  self,
  selfPhoto,
  selfInitial,
}: {
  standing: RankedStanding;
  self: boolean;
  selfPhoto?: string;
  selfInitial?: string;
}) {
  const name = self ? "You" : (standing.name ?? "Member");
  return (
    <li
      aria-current={self ? "true" : undefined}
      className={cn(
        "flex flex-wrap items-center gap-x-[10px] gap-y-1 rounded-xl p-3",
        self ? "border border-primary/25 bg-primary/10" : "bg-card surface-flat"
      )}
    >
      <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center text-sm font-bold font-mono tabular-nums text-foreground">
        {standing.rank}
      </span>
      {self ? (
        <>
          <Avatar
            photoURL={selfPhoto ?? standing.photo}
            displayName="You"
            fallbackInitial={selfInitial}
            size="md"
          />
          <div className="min-w-[min(6em,100%)] flex-1">
            <p
              dir="auto"
              className="truncate text-sm font-semibold text-foreground"
            >
              {name}
            </p>
            <p className="text-xs font-mono tabular-nums text-muted-foreground">
              {sessionsLine(standing.done, standing.planned)}
            </p>
          </div>
        </>
      ) : (
        <ProfileLink
          uid={standing.uid}
          ariaLabel={`View ${name}’s profile`}
          className="flex min-h-11 min-w-[min(8em,100%)] flex-1 items-center gap-2.5 rounded-lg -my-1 py-1 hover:underline"
        >
          <BlockAwareAvatar
            uid={standing.uid}
            photoURL={standing.photo}
            displayName={name}
            size="md"
          />
          <div className="min-w-0 flex-1">
            <span
              dir="auto"
              className="block truncate text-sm font-semibold text-foreground"
            >
              {name}
            </span>
            <p className="text-xs font-mono tabular-nums text-muted-foreground no-underline">
              {sessionsLine(standing.done, standing.planned)}
            </p>
          </div>
        </ProfileLink>
      )}
      <TierBadge tier={standing.tier} size={20} className="shrink-0" />
      <span className="ml-auto shrink-0 whitespace-nowrap text-right">
        <span className="text-body font-bold font-mono tabular-nums text-foreground">
          {standing.points}
        </span>{" "}
        <span className="text-micro text-muted-foreground">pts</span>
      </span>
    </li>
  );
}
