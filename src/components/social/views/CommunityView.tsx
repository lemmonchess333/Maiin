import { useEffect, useRef, Suspense } from "react";
import type { MutableRefObject } from "react";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import type { DistanceUnit } from "@/lib/distanceUnits";
import CirclesSection from "@/components/social/CirclesSection";
import SpacesDirectory from "@/features/spaces/SpacesDirectory";
import RaceHero from "@/features/spaces/RaceHero";
import WeeklyChallengeCardSkeleton from "@/features/challenges/WeeklyChallengeCardSkeleton";
import WeekTop from "@/features/challenges/WeekTop";
import {
  TOGETHER_SECTION,
  TOGETHER_STACK,
} from "@/features/challenges/challengeBoxes";
import CirclesCardHeld from "@/components/social/CirclesCardHeld";
import SectionHeading from "@/components/ui/SectionHeading";
import { cn } from "@/lib/utils";
/* ChallengeList is lazy-loaded so the Social entry chunk stays lean: it
   only loads when the user opens the Together tab. lazyRetry gives the
   same stale-chunk recovery the page-level lazy loads use. */
import { lazyRetry } from "@/lib/lazyRetry";
const ChallengeList = lazyRetry(() =>
  import("@/features/challenges/ChallengeList").then((m) => ({
    default: m.ChallengeList,
  }))
);

/**
 * Together tab:
 *
 *   hero       the person's race while they train for one (`RaceHero`):
 *              its photo, name, weeks to go and, from three, the people on
 *              Tropos training for it.
 *   Discover   races and Spaces.
 *   This week  weekly challenge with a filled action, then joined challenges.
 *   Circles    active groups, ended groups folded away, or start-or-join.
 *   More       other challenges and the league.
 */
export interface CommunityViewProps {
  /** True when the Together tab is the active top-level tab. The view
   *  itself stays mounted across tab switches (SOCIAL-HOME-01 Stage A)
   *  so its state survives exactly as it did pre-extraction. */
  active: boolean;
  uid: string | undefined;
  /** Bidirectional block set so Circle surfaces hide blocked co-members. */
  blockedUsers?: ReadonlySet<string>;
  /** The people the reader blocked, for an owner's Remove someone. */
  youBlocked?: ReadonlySet<string>;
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
  youBlocked,
  distanceUnit,
  refreshRef,
}: CommunityViewProps) {
  const preferredDistanceUnit = useDistanceUnit();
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

  if (!active) return null;

  const circles = uid ? (
    <CirclesSection
      uid={uid}
      blockedUsers={blockedUsers}
      youBlocked={youBlocked}
      distanceUnit={resolvedDistanceUnit}
      refreshRef={circlesRefreshRef}
    />
  ) : null;

  return (
    <section
      aria-label="Together"
      className={cn("compact-type", TOGETHER_STACK)}
    >
      {uid ? <RaceHero /> : null}
      <Suspense
        fallback={
          <div className={TOGETHER_STACK} aria-hidden="true">
            <div className={TOGETHER_SECTION}>
              <SectionHeading>Discover</SectionHeading>
              <div className="h-40 rounded-2xl bg-muted motion-safe:animate-pulse" />
            </div>
            <div className={TOGETHER_SECTION}>
              <SectionHeading>This week</SectionHeading>
              <WeekTop
                uid={uid}
                loading
                weekly={<WeeklyChallengeCardSkeleton uid={uid} />}
              />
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
        />
      </Suspense>
    </section>
  );
}
