import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Trophy } from "lucide-react";
import SectionHeading from "@/components/ui/SectionHeading";
import { Button } from "@/components/ui/Button";
import LeaderboardRow from "@/components/social/LeaderboardRow";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import { useAuth } from "@/lib/auth";
import { PEOPLE_COUNT_MIN_VISIBLE, roomPeople } from "@/lib/fillingUp";
import { haptic } from "@/lib/haptic";
import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { finalDayLine, inFinalDay } from "./challengeEditions";
import {
  WEEKLY_BODY,
  WEEKLY_CARD,
  WEEKLY_LINE_UNDER_BAND,
  WEEKLY_WORDS_ROW,
} from "./challengeBoxes";
import ChallengeMedalBand from "./ChallengeMedalBand";
import ChallengePeople from "./ChallengePeople";
import { countMyWeekLifts } from "./myWeekLifts";
import { challengeHasMedal } from "./rowMedal";
import {
  getTimeRemaining,
  type Challenge,
  type ChallengeParticipant,
} from "./useChallenges";
import WeeklyChallengeCardSkeleton from "./WeeklyChallengeCardSkeleton";
import { WEEKLY_CARD_HEIGHT } from "./WeekTop";
import { getWeeklyAccountability } from "./weeklyAccountability";

/** How many of the challenge's leaders the card shows. */
const TOP_SHOWN = 3;

/**
 * This week's challenge on Together: the medal the week is working
 * toward beside its name and time left (`ChallengeMedalBand`), then the
 * next useful action, then the challenge's own leaders.
 *
 * Accountability first: the card leads with the action, not a ranking
 * (`weeklyAccountability`), and the count in it is the person's own.
 *
 * The leaders are the weekly challenge's own board, the people who joined
 * it, as every other challenge shows its own (Trim1 call 3(a)). Until 11
 * November 2026 this card ranked the friends board instead: the people
 * you follow who had chosen Show my week. That board went, and the league
 * is the one weekly ranking. Like `ChallengeCard`, the card shows its
 * leaders only to someone who has joined and has a lift in, so the
 * figures have something to be read against.
 *
 * Under its name, who is in it (`ChallengePeople`): "12 joined", or
 * "Filling up" while fewer than 3 have joined (App1 Q6), since the card is
 * offered from a person's first day however few people are on Tropos.
 *
 * The primary weekly action stays filled in both themes, independent of Circles.
 *
 * With no challenge live it is one short line instead.
 *
 * `loading`: the challenges have not been read yet. The card then draws
 * its own shape with nothing in it (`WeeklyChallengeCardSkeleton`, in the
 * boxes this card is drawn in, `challengeBoxes`). It never says "No
 * active challenges" then: only a finished read that found none can.
 *
 * The card remembers its height for the account, and its placeholder is
 * that tall the next time. `boardPending`: the challenge's board is read
 * after the card is drawn, and the leaders come with it. Until it is in,
 * a card that will show leaders keeps the height it last had, so they land
 * in room that is already there and nothing under the card moves.
 */
export default function WeeklyChallengeCard({
  weekly,
  joined,
  progress,
  leaderboard = [],
  hasChallenges,
  listUnconfirmed = false,
  loading = false,
  boardPending = false,
  onJoin,
  onLeave,
}: {
  weekly: Challenge | undefined;
  joined: boolean;
  /** The person's place in the weekly challenge, once joined: its medal
   *  is then the next tier above the one they hold. */
  progress?: ChallengeParticipant | null;
  /** The weekly challenge's own board, ranked, as `useChallenges` reads
   *  it for every challenge: nobody either side of a block with the
   *  viewer is on it. */
  leaderboard?: ChallengeParticipant[];
  /** Whether any challenge is live: with none the card gives way to the
   *  short "No active challenges" line. */
  hasChallenges: boolean;
  /** None, but the server has not said so (`useChallenges`): the line
   *  says the challenges could not be read, not that there are none. */
  listUnconfirmed?: boolean;
  /** The challenges are still being read: nothing is known of the week
   *  yet, so the card says nothing and holds its place. */
  loading?: boolean;
  /** The boards have not been read yet, so `leaderboard` is still on its
   *  way. */
  boardPending?: boolean;
  onJoin: (challenge: Challenge) => Promise<void>;
  onLeave: (challenge: Challenge) => Promise<void>;
}) {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const uid = user?.uid ?? null;
  const { isOnline: online } = useOnlineStatus();
  const { measure, height: lastHeight } = useRememberedHeight(
    uid ? WEEKLY_CARD_HEIGHT : null,
    { keepFor: uid }
  );

  /* The accountability line reads your own count from your own sessions,
     so it holds whether or not you have joined. Stamped with the account
     it was read for, so another account reads as loading from its first
     render. */
  const [myWeek, setMyWeek] = useState<{ uid: string; lifts: number } | null>(
    null
  );
  const myWeeklyCount =
    myWeek !== null && myWeek.uid === user?.uid ? myWeek.lifts : 0;
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    countMyWeekLifts(user.uid).then(
      (lifts) => {
        if (!cancelled) setMyWeek({ uid: user.uid, lifts });
      },
      // A failed read keeps the count it had: the card's copy then reads
      // as the week before the read, never as a week of nothing.
      () => {}
    );
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function changeMembership() {
    if (!weekly || busy) return;
    setBusy(true);
    haptic("light");
    try {
      if (joined) await onLeave(weekly);
      else await onJoin(weekly);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <WeeklyChallengeCardSkeleton uid={uid} />;

  if (!hasChallenges) {
    return (
      <div
        ref={measure}
        className="flex items-center gap-3 p-3 rounded-xl bg-card border border-transparent surface-flat"
      >
        <div
          className="size-8 rounded-lg flex items-center justify-center shrink-0"
          style={{ background: THEME.chrome.tint }}
        >
          <Trophy size={16} style={{ color: THEME.chrome.text }} />
        </div>
        <p className="text-sm font-semibold text-foreground">
          {!listUnconfirmed
            ? "No active challenges"
            : online
              ? "Couldn’t load this week’s challenges"
              : "Challenges show when you’re back online"}
        </p>
      </div>
    );
  }

  /* The challenge's leaders, for someone in it with a lift counted. */
  const showsLeaders = !!weekly && joined && (progress?.currentValue ?? 0) > 0;
  const leaders = showsLeaders
    ? leaderboard.filter((p) => p.currentValue > 0).slice(0, TOP_SHOWN)
    : [];
  /* The leaders are still to come: keep their room. */
  const leadersHeld = showsLeaders && boardPending && lastHeight !== null;
  /* In the week's last day a person who has not joined is offered no
     Join: nobody can meet the week's goal in its final hours. The card
     says when the next one starts instead, in place of the countdown. */
  const closing = !!weekly && !joined && inFinalDay(weekly.endDate);
  const timeLeft = weekly && !closing ? getTimeRemaining(weekly.endDate) : "";
  const target = weekly?.tiers.bronze ?? 2;
  const { title, sub, ctaLabel, ctaTo, goalMet } = getWeeklyAccountability({
    myWeeklyCount,
    target,
    ...(weekly && !joined ? { unjoined: { name: weekly.name } } : {}),
  });
  /* The header is the medal the week is working toward (Soc16), with
     the challenge's name beside it, so the line under it does not say
     the name again. */
  const medal = !!weekly && challengeHasMedal(weekly);
  const showTitle = !(medal && weekly && title === weekly.name);
  /* Who is in it says nothing while the count is unknown, so the band is
     given no line for it then: a line it was given would be drawn empty. */
  const hasPeople =
    !!weekly &&
    roomPeople(weekly.participantCount, PEOPLE_COUNT_MIN_VISIBLE) !== null;
  // Challenge progress is server-confirmed. Personal lifts may be recorded
  // before joining but must not be represented as an earned challenge tier.
  const tiers = weekly
    ? (["bronze", "silver", "gold"] as const)
        .map((tier) => ({ tier, goal: weekly.tiers[tier] ?? 0 }))
        .filter(({ goal }) => Number.isFinite(goal) && goal > 0)
    : [];
  const counted = joined ? progress?.currentValue : undefined;
  const confirmedCount =
    typeof counted === "number" && Number.isFinite(counted)
      ? Math.max(0, counted)
      : undefined;

  return (
    <div
      ref={measure}
      className={WEEKLY_CARD}
      style={leadersHeld ? { minHeight: lastHeight } : undefined}
    >
      {medal && weekly && (
        <ChallengeMedalBand
          challenge={weekly}
          progress={progress}
          timeLeft={timeLeft}
          meta={
            hasPeople ? (
              <ChallengePeople count={weekly.participantCount} />
            ) : undefined
          }
        />
      )}
      <div className={WEEKLY_BODY}>
        {/* The countdown drops under the words once they would be
            narrower than 8em beside it, rather than running over the
            title at 320 px and double text. */}
        <div className={WEEKLY_WORDS_ROW}>
          {!medal && (
            <div
              className={cn(
                "size-[36px] rounded-xl flex items-center justify-center shrink-0",
                goalMet ? "bg-achievement-bg" : "bg-muted"
              )}
            >
              <Trophy
                size={18}
                className={
                  goalMet ? "text-achievement-strong" : "text-foreground"
                }
              />
            </div>
          )}
          <div className="min-w-0 flex-1 flex flex-wrap items-start justify-between gap-x-[12px] gap-y-1">
            <div className="min-w-[min(8em,100%)] flex-1">
              {showTitle && (
                <h3 className="text-sm font-bold leading-snug text-foreground">
                  {title}
                </h3>
              )}
              <p
                className={
                  showTitle
                    ? "leading-snug text-xs text-muted-foreground mt-0.5"
                    : cn(WEEKLY_LINE_UNDER_BAND, "text-foreground")
                }
              >
                {sub}
              </p>
              {medal && tiers.length > 0 && (
                /* One under another once three columns would break
                   "Bronze" in two, at 320 px and double text. */
                <div className="@container mt-3">
                  <div
                    className="grid grid-cols-3 gap-2 @max-[11.5em]:grid-cols-1"
                    role="group"
                    aria-label="Medal goals"
                  >
                    {tiers.map(({ tier, goal }, index) => {
                      const previous = tiers[index - 1]?.goal ?? 0;
                      const fraction =
                        confirmedCount === undefined
                          ? 0
                          : Math.max(
                              0,
                              Math.min(
                                1,
                                (confirmedCount - previous) / Math.max(1, goal - previous)
                              )
                            );
                      const label = tier.charAt(0).toUpperCase() + tier.slice(1);
                      return (
                        <div key={tier} className="min-w-0 space-y-1">
                          <div className="h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden="true">
                            <div className="h-full rounded-full bg-lifting-fill" style={{ width: `${fraction * 100}%` }} />
                          </div>
                          <span className="block text-xs text-muted-foreground break-words">{label} · {goal}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {/* Without a medal band, who is in it sits under the line. */}
              {!medal && weekly && (
                <ChallengePeople
                  count={weekly.participantCount}
                  className="mt-1 text-xs text-muted-foreground"
                />
              )}
            </div>
            {timeLeft && !medal && (
              <span className="text-micro text-muted-foreground shrink-0 mt-0.5">
                {timeLeft}
              </span>
            )}
          </div>
        </div>

        {closing && weekly ? (
          <p className="text-sm text-muted-foreground">
            {finalDayLine(weekly.endDate)}
          </p>
        ) : weekly && !joined ? (
          <Button
            fullWidth
            loading={busy}
            onClick={changeMembership}
            variant="neutral"
          >
            {/* Named by its words, which the card's title puts in context
                (WCAG 2.5.3, Label in Name). */}
            Join challenge
          </Button>
        ) : (
          /* Leave drops under once the button would be narrower than its
             words need: at double text and 320 px "progress" ran out of
             the black. The button's sides are 12px, so beside Leave at
             320 px "Start your next lift" is one line. */
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              onClick={() => {
                haptic("light");
                navigate(ctaTo);
              }}
              rightIcon={<ChevronRight size={16} />}
              variant="neutral"
              className={cn(
                "min-w-0 flex-[1_1_11em] px-[12px]"
              )}
            >
              {ctaLabel}
            </Button>
            {weekly && (
              <Button
                variant="ghost"
                loading={busy}
                onClick={changeMembership}
                aria-label="Leave weekly challenge"
              >
                Leave
              </Button>
            )}
          </div>
        )}

        {/* Secondary: the challenge's own leaders. */}
        {leaders.length > 0 && (
          <div className="pt-1 space-y-2">
            <SectionHeading as="h3" size="compact">
              Leading this week
            </SectionHeading>
            <ol className="space-y-1" aria-label="Leading this week">
              {leaders.map((entry, i) => (
                <li key={entry.uid || i}>
                  <LeaderboardRow
                    rank={entry.rank ?? i + 1}
                    uid={entry.uid ?? ""}
                    name={entry.displayName || "Athlete"}
                    photoURL={entry.photoURL}
                    value={entry.currentValue}
                    unit={entry.currentValue === 1 ? "lift" : "lifts"}
                    isSelf={!!entry.uid && entry.uid === user?.uid}
                    /* Prefer Firestore profile.displayName because
                       Firebase Auth's user.displayName is often empty
                       for email/password signups. */
                    selfInitial={
                      profile?.displayName?.charAt(0) ||
                      user?.displayName?.charAt(0)
                    }
                  />
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
