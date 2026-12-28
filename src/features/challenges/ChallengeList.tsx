import {
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import SectionHeading from "@/components/ui/SectionHeading";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Spinner } from "@/components/ui/Spinner";
import { cardClasses } from "@/components/ui/cardClasses";
import RestrictedNotice from "@/components/social/RestrictedNotice";
import { toast } from "@/lib/toast";
import { lazyRetry } from "@/lib/lazyRetry";
import { useLoadAhead } from "@/hooks/useLoadAhead";
import { useUid } from "@/lib/auth";
import {
  getTimeRemaining,
  useChallenges,
  type Challenge,
} from "./useChallenges";
import { TOGETHER_SECTION, TOGETHER_STACK } from "./challengeBoxes";
import WeekTop from "./WeekTop";
import { featuredChallengesFirst } from "./challengeOrder";
import {
  cardsShowingTimeLeft,
  joinedMessage,
  timeLeftAnchor,
} from "./challengeEditions";
import ChallengeRow from "./ChallengeRow";
import { mileageMedals } from "./rowMedal";
import JoinedChallengeRow from "./JoinedChallengeRow";
import WeeklyChallengeCard from "./WeeklyChallengeCard";
import { ChallengeFinaleCard } from "./ChallengeFinaleCard";
import { useChallengeReach } from "./useChallengeReach";
import LeagueRow from "@/features/league/LeagueRow";

/* The full card is drawn only in the sheet a row opens, so it loads once
   the page has settled rather than with it. */
const loadCard = () =>
  import("./ChallengeCard").then((m) => ({ default: m.ChallengeCard }));
const ChallengeCard = lazyRetry(loadCard);
const SHEETS_AHEAD = [loadCard];

const LIST_CARD = cardClasses({
  size: "compact",
  tone: "flat",
  padded: false,
  className: "@container overflow-hidden divide-y divide-border/40",
});

/**
 * The Together page, around the challenges it reads once (`useChallenges`).
 * The person's race, while they train for one, stands above it. Under it:
 *
 *   Circles    `circles`, the person's Circles (or the start-or-join card)
 *   This week  the weekly challenge (`WeeklyChallengeCard`), the
 *              challenges the person joined and any that ended this week
 *   Discover   `spaces` (races and Spaces), the challenges not joined, then
 *              one quiet row for the weekly league (`LeagueRow`)
 */
export function ChallengeList({
  refreshRef,
  circles,
  spaces,
  weeklyLeads = true,
}: {
  /** CommunityView's pull-to-refresh awaits this section's progress
   *  refetch (challenge docs are already a live subscription). */
  refreshRef?: MutableRefObject<(() => Promise<void>) | null>;
  /** The Circles section, first on Together. */
  circles?: ReactNode;
  /** The head of Discover: the races and Spaces directory. */
  spaces?: ReactNode;
  /** False while the page has a Start a circle card, which is then the
   *  page's one filled button and the weekly action steps down. */
  weeklyLeads?: boolean;
}) {
  const uid = useUid();
  useLoadAhead(SHEETS_AHEAD);
  const {
    challenges,
    myChallenges,
    availableChallenges,
    myEndedChallenges,
    myProgress,
    leaderboards,
    loading,
    listUnconfirmed,
    boardsLoading,
    joinChallenge,
    leaveChallenge,
    refreshProgress,
    restricted,
  } = useChallenges();
  const [openId, setOpenId] = useState<string | null>(null);
  /* The challenges whose first goal needs more days than are left. */
  const outOfReach = useChallengeReach(challenges, myProgress);
  const weekId = useId();
  const circlesId = useId();
  const discoverId = useId();

  /* Publish the progress refetch for the shell's pull-to-refresh
     (effect-time sync, latest-ref pattern), and read the league again. */
  const leagueRefreshRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!refreshRef) return;
    refreshRef.current = () => {
      leagueRefreshRef.current?.();
      return refreshProgress();
    };
  }, [refreshRef, refreshProgress]);

  /* Joining confirms which edition the person is in and when the next
     one opens: each edition is joined on its own. */
  async function join(challenge: Challenge) {
    if (await joinChallenge(challenge.id))
      toast.success(joinedMessage(challenge));
  }

  const weeklyCh = challenges.find(
    (c) => c.type === "weekly" && c.metric === "workout_count"
  );
  const listed = (c: Challenge) =>
    c.id !== weeklyCh?.id && !(c.collectiveTarget && c.collectiveTarget > 0);
  const joined = featuredChallengesFirst(myChallenges.filter(listed));
  const discover = featuredChallengesFirst(
    availableChallenges.filter((c) => listed(c) && !outOfReach.has(c.id))
  );
  // Time left is said once for the month in each list, and again only by
  // a challenge that ends on another day. A joined challenge out of reach
  // counts nothing down, so another row says the month's.
  const joinedTimeLeft = cardsShowingTimeLeft(
    joined.filter((c) => !outOfReach.has(c.id))
  );
  /* Discover says the month's time left once, on its heading; a row says
     its own only when it ends on another day. */
  const discoverAnchor = timeLeftAnchor(discover);
  const discoverTimeLeft = cardsShowingTimeLeft(discover);
  if (discoverAnchor) discoverTimeLeft.delete(discoverAnchor.id);
  const discoverMonthLeft = discoverAnchor
    ? getTimeRemaining(discoverAnchor.endDate)
    : "";
  const opened = openId
    ? (challenges.find((c) => c.id === openId) ?? null)
    : null;

  const skeleton = (height: string) => (
    <div
      className={`${height} rounded-2xl bg-muted motion-safe:animate-pulse`}
      aria-hidden="true"
    />
  );

  return (
    <div className={TOGETHER_STACK}>
      {circles && (
        <section aria-labelledby={circlesId} className={TOGETHER_SECTION}>
          <SectionHeading id={circlesId}>Circles</SectionHeading>
          {circles}
        </section>
      )}

      <section aria-labelledby={weekId} className={TOGETHER_SECTION}>
        <SectionHeading id={weekId}>This week</SectionHeading>
        {/* A restricted account can follow its challenges and leave them,
            but not join one (S4e). Said once, above the first Join. */}
        {restricted && availableChallenges.length > 0 && <RestrictedNotice />}
        <WeekTop
          uid={uid ?? undefined}
          loading={loading}
          weekly={
            <WeeklyChallengeCard
              loading={loading}
              boardPending={boardsLoading}
              weekly={weeklyCh}
              joined={!!(weeklyCh && myProgress[weeklyCh.id])}
              progress={weeklyCh ? myProgress[weeklyCh.id] : undefined}
              leaderboard={weeklyCh ? leaderboards[weeklyCh.id] : undefined}
              hasChallenges={challenges.length > 0}
              listUnconfirmed={listUnconfirmed}
              leads={weeklyLeads}
              onJoin={join}
              onLeave={async (ch) => {
                await leaveChallenge(ch.id);
              }}
            />
          }
        >
          {!loading && joined.length > 0 && (
            <ul aria-label="Your challenges" className={LIST_CARD}>
              {joined.map((ch) => (
                <JoinedChallengeRow
                  key={ch.id}
                  challenge={ch}
                  progress={myProgress[ch.id]}
                  onOpen={() => setOpenId(ch.id)}
                  showTimeLeft={joinedTimeLeft.has(ch.id)}
                  outOfReach={outOfReach.has(ch.id)}
                />
              ))}
            </ul>
          )}
          {/* Challenges the person took part in that ended within the last
              7 days. Closure for the effort; dismiss-once per id. */}
          {!loading &&
            myEndedChallenges.map((ch) => (
              <ChallengeFinaleCard
                key={ch.id}
                challenge={ch}
                myProgress={myProgress[ch.id]}
                leaderboard={leaderboards[ch.id]}
                selfUid={uid ?? undefined}
              />
            ))}
        </WeekTop>
      </section>

      <section aria-labelledby={discoverId} className="space-y-5">
        <SectionHeading id={discoverId}>Discover</SectionHeading>
        {spaces}
        {loading
          ? skeleton("h-16")
          : discover.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <SectionHeading as="h3" size="compact">
                    Challenges
                  </SectionHeading>
                  {discoverMonthLeft && (
                    <p className="text-xs text-muted-foreground">
                      {discoverMonthLeft}
                    </p>
                  )}
                </div>
                <ul aria-label="Challenges to join" className={LIST_CARD}>
                  {discover.map((ch) => (
                    <ChallengeRow
                      key={ch.id}
                      challenge={ch}
                      onOpen={() => setOpenId(ch.id)}
                      showTimeLeft={discoverTimeLeft.has(ch.id)}
                    />
                  ))}
                </ul>
              </div>
            )}
        {/* Last on the page (owner, 25 December 2026): in This week it hid
            Discover's search behind the tab bar. */}
        {uid && <LeagueRow key={uid} uid={uid} refreshRef={leagueRefreshRef} />}
      </section>

      {/* The challenge a row opened: its picture, goal, board, and Join or
          Leave. */}
      <BottomSheet
        open={opened !== null}
        onOpenChange={(open) => {
          if (!open) setOpenId(null);
        }}
        title={
          opened && mileageMedals(opened) ? "Challenge" : (opened?.name ?? "")
        }
      >
        {opened && (
          <div className="overflow-y-auto min-h-0 px-[16px] pb-2">
            <Suspense
              fallback={
                <div className="flex justify-center py-6">
                  <Spinner label="Loading challenge" />
                </div>
              }
            >
              <ChallengeCard
                challenge={opened}
                selfUid={uid ?? undefined}
                myProgress={myProgress[opened.id]}
                leaderboard={leaderboards[opened.id]}
                joined={!!myProgress[opened.id]}
                outOfReach={outOfReach.has(opened.id)}
                onJoin={() => join(opened)}
                onLeave={async () => {
                  await leaveChallenge(opened.id);
                }}
              />
            </Suspense>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
