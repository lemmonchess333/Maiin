import { useCallback, useEffect, useRef, useState, Suspense } from "react";
import type { MutableRefObject } from "react";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import type { DistanceUnit } from "@/lib/distanceUnits";
import CirclesSection, {
  type CirclesSectionState,
} from "@/components/social/CirclesSection";
import SpacesDirectory from "@/features/spaces/SpacesDirectory";
import RaceHero from "@/features/spaces/RaceHero";
import LeagueCardSkeleton from "@/features/league/LeagueCardSkeleton";
import WeeklyChallengeCardSkeleton from "@/features/challenges/WeeklyChallengeCardSkeleton";
import WeekTop from "@/features/challenges/WeekTop";
import {
  TOGETHER_SECTION,
  TOGETHER_STACK,
} from "@/features/challenges/challengeBoxes";
import CirclesCardHeld from "@/components/social/CirclesCardHeld";
import SectionHeading from "@/components/ui/SectionHeading";
import { useAuth } from "@/lib/auth";
/* ChallengeList is lazy-loaded so the Social entry chunk stays lean: it
   only loads when the user opens the Together tab. lazyRetry gives the
   same stale-chunk recovery the page-level lazy loads use. */
import { lazyRetry } from "@/lib/lazyRetry";
const ChallengeList = lazyRetry(() =>
  import("@/features/challenges/ChallengeList").then((m) => ({
    default: m.ChallengeList,
  }))
);
/* The weekly league's card (Soc15 call 3), its own chunk for the same
   reason: it loads with Together, not with Social. */
const LeagueCard = lazyRetry(() => import("@/features/league/LeagueCard"));

/**
 * Together tab (Soc16):
 *
 *   hero       the person's race while they train for one (`RaceHero`):
 *              its photo, name, weeks to go and, from three, the people on
 *              Tropos training for it. Without one, the weekly challenge's
 *              photo card leads
 *   This week  the weekly challenge, whose action is the page's one
 *              filled button (or, with no Circle yet, Start a circle is),
 *              the challenges the person joined with their medals and
 *              progress, then the weekly league
 *   Circles    the person's Circles as compact rows, each with its next
 *              step, a live Circle first and ended ones folded away; with
 *              none, the start-or-join card
 *   Discover   races and Spaces, then the community goal and the other
 *              challenges with their medals
 *
 * ChallengeList reads the challenges once and lays the sections out
 * around the parts that read their own data: the Circles section and the
 * races and Spaces directory. The race hero stands above it, drawn here.
 *
 * All of it from the person's first day, however few people are on Tropos
 * (App1 Q6): a challenge, a Space or the league that is still small says
 * it is filling up (`src/lib/fillingUp.ts`), and Join stays.
 */
export interface CommunityViewProps {
  /** True when the Together tab is the active top-level tab. The view
   *  itself stays mounted across tab switches (SOCIAL-HOME-01 Stage A)
   *  so its state survives exactly as it did pre-extraction. */
  active: boolean;
  uid: string | undefined;
  /** Bidirectional block set so Circle surfaces hide blocked co-members. */
  blockedUsers?: ReadonlySet<string>;
  /** Reader's preferred distance unit for Circle meet-up placeholders. */
  distanceUnit?: DistanceUnit;
  /** The shell's pull-to-refresh action for this tab (same ref
   *  pattern as FeedView). */
  refreshRef: MutableRefObject<(() => Promise<void>) | null>;
}

export default function CommunityView({
  active,
  uid,
  blockedUsers,
  distanceUnit,
  refreshRef,
}: CommunityViewProps) {
  const preferredDistanceUnit = useDistanceUnit();
  /* Whether the person is in the league is on their profile, so the
     league card's placeholder can be the size of the card they will get
     before its code or its data has arrived. */
  const { profile } = useAuth();
  const inLeague = profile?.leagueOptIn === true;
  const resolvedDistanceUnit = distanceUnit ?? preferredDistanceUnit;
  /* Pull-to-refresh awaits the sections' real handles (circles reload
     with its generation guard; challenge progress refetch, which cascades
     the leaderboards). Challenge DOCS and space membership are live
     subscriptions already, so there is nothing to refetch there. */
  const circlesRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const challengesRefreshRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    refreshRef.current = async () => {
      await Promise.all([
        circlesRefreshRef.current?.(),
        challengesRefreshRef.current?.(),
      ]);
    };
  }, [refreshRef]);

  /* CirclesSection reports whether the user has a Circle. With none, its
     start-or-join card's Start a circle is the page's filled button, and
     the weekly challenge's action steps down to the quiet one. While the
     Circles load the weekly keeps the filled button, so an account with
     a Circle sees no colour change. setState is identity-stable for the
     child's effect dep. */
  const [circlesState, setCirclesState] =
    useState<CirclesSectionState>("loading");
  const onCirclesState = useCallback(
    (s: CirclesSectionState) => setCirclesState(s),
    []
  );

  if (!active) return null;

  const circles = uid ? (
    <CirclesSection
      uid={uid}
      blockedUsers={blockedUsers}
      distanceUnit={resolvedDistanceUnit}
      onStateChange={onCirclesState}
      refreshRef={circlesRefreshRef}
    />
  ) : null;

  const leagueHeld = uid ? (
    <LeagueCardSkeleton optedIn={inLeague} uid={uid} />
  ) : null;

  /* The race hero is drawn from the profile and needs none of the lazy
     code, so it stands above the Suspense: it is on screen from the first
     frame and is the same card before and after the code arrives.

     Suspense wraps the lazy chunk. Its fallback is the page ChallengeList
     opens on, in the same boxes (`challengeBoxes`): This week and
     Circles, each with its heading and the placeholders its cards show
     while they read, at the heights those cards last had for this
     account. So the code arriving changes nothing's place. Discover is
     below the first screen and comes with the code. */
  return (
    <section aria-label="Community" className={TOGETHER_STACK}>
      {uid ? <RaceHero /> : null}
      <Suspense
        fallback={
          <div className={TOGETHER_STACK} aria-hidden="true">
            <div className={TOGETHER_SECTION}>
              <SectionHeading>This week</SectionHeading>
              <WeekTop
                uid={uid}
                loading
                weekly={<WeeklyChallengeCardSkeleton uid={uid} />}
              />
              {leagueHeld}
            </div>
            {uid && (
              <div className={TOGETHER_SECTION}>
                <SectionHeading>Circles</SectionHeading>
                <CirclesCardHeld uid={uid} />
              </div>
            )}
          </div>
        }
      >
        <ChallengeList
          refreshRef={challengesRefreshRef}
          circles={circles}
          spaces={<SpacesDirectory />}
          league={
            uid ? (
              /* The same placeholder the card shows while it reads, so the
                 card's code arriving changes nothing's size. */
              <Suspense fallback={leagueHeld}>
                <LeagueCard uid={uid} />
              </Suspense>
            ) : null
          }
          weeklyLeads={circlesState !== "none"}
        />
      </Suspense>
    </section>
  );
}
