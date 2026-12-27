import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
} from "react";
import { m, AnimatePresence } from "framer-motion";
import { EASE_OUT, EASE_OUT_CSS } from "@/lib/motion";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import {
  Clock,
  Trophy,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  LogOut,
  Sprout,
  Sun,
  Leaf,
  Snowflake,
  CalendarDays,
} from "lucide-react";
import type {
  Challenge,
  ChallengeParticipant,
  ChallengeTier,
} from "./useChallenges";
import {
  TIER_COLORS,
  resolveTier,
  getTimeRemaining,
  isTierAchieved,
} from "./useChallenges";
import { challengeGoal, formatChallengeValue } from "./challengeFormat";
import type { LiftUnit } from "@/lib/liftLoad";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { Button } from "@/components/ui/Button";
import ProfileLink from "@/components/social/ProfileLink";
import InlineNumerals from "@/components/ui/InlineNumerals";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import { useChallengePercentile } from "./useChallengePercentile";
import { challengeSport, SPORT_BAR_FILL, SPORT_INK } from "./challengeSport";
import ChallengeSportTag from "./ChallengeSportTag";
import ChallengePeople from "./ChallengePeople";
import { PEOPLE_COUNT_MIN_VISIBLE, roomPeople } from "@/lib/fillingUp";
import { haptic } from "@/lib/haptic";
import { mileageMedals, rowMedalFace } from "./rowMedal";
import MedalArt from "./MedalArt";
import MileageBoard from "./MileageBoard";
import { cn } from "@/lib/utils";
import { joinFacts } from "@/utils/formatters";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { collectiveTotal as goalTotal } from "./collectiveGoal";
import { OUT_OF_REACH_SHEET_LINE } from "./challengeReach";

interface ChallengeCardProps {
  challenge: Challenge;
  myProgress?: ChallengeParticipant;
  leaderboard?: ChallengeParticipant[];
  joined: boolean;
  selfUid?: string;
  /* Both action callbacks may return a promise. The card awaits it
     to flip the local busy flag, so the button label becomes
     "Joining…" / "Leaving…" and double-tap is suppressed. */
  onJoin: () => void | Promise<void>;
  onLeave: () => void | Promise<void>;
  /** Off when another card already says how long this one has left:
   *  the monthly challenges all end on the same day. */
  showTimeLeft?: boolean;
  /** Joined, and its first goal needs more days than are left
   *  (`useChallengeReach`): the aim at Bronze gives way to that fact. */
  outOfReach?: boolean;
}

const TIER_LABELS: Record<ChallengeTier, string> = {
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
};

/* Icon map for challenge cards. The seed definitions in
   useChallenges.ts store lucide icon names as strings ("footprints",
   "trophy", etc.) — the previous render just printed those strings
   as text inside the icon container, producing visible "ootprints"
   leakage on the Together tab once challenges actually started seeding. */
const CHALLENGE_ICON_MAP: Record<
  string,
  ComponentType<{
    size?: number;
    className?: string;
    style?: CSSProperties;
    "aria-hidden"?: boolean;
  }>
> = {
  trophy: Trophy,
  footprints: RunIcon,
  sprout: Sprout,
  sun: Sun,
  leaf: Leaf,
  snowflake: Snowflake,
  dumbbell: LiftIcon,
  "calendar-days": CalendarDays,
  clock: Clock,
};

function TierMarker({
  tier,
  value,
  max,
  metric,
  achieved,
}: {
  tier: ChallengeTier;
  value: number;
  max: number;
  metric: string;
  achieved: boolean;
}) {
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  /* fastest_effort is lower-is-better: gold is the SMALLEST threshold and
     `max` (= tiers.gold) is below every other tier, so the higher-is-better
     `value / max` put bronze at 140% and silver at 120% — clamped, all
     three markers and labels overprinted at left:100% (probe-measured on
     the production Fastest 5K tiers, 2026-08-08). The bar FILL got its
     lower-is-better branch (`maxTier / currentValue`) in an earlier pass;
     the markers were the oversight. `max / value` is the same scale as
     that fill, so the fill edge crosses each marker exactly at its
     threshold: bronze 71.4%, silver 83.3%, gold 100%. */
  const pct =
    metric === "fastest_effort"
      ? Math.min((max / Math.max(value, 1)) * 100, 100)
      : Math.min((value / max) * 100, 100);
  /* The unachieved fallback used to be a hardcoded
     `rgba(255,255,255,0.2)` which rendered invisibly on the white
     light-mode card surface (white on white). Switching the
     unachieved state to a theme-aware muted pair fixes the bug where
     the bronze/silver/gold tick marks effectively disappeared on
     light mode — the markers should always be visible, just dim
     until they're achieved. */
  /* The label is centred on its threshold, so a marker at either extreme
     hangs half its text past the bar. Gold sits at exactly 100% by
     construction (it IS `max`), so "15,000" was clipped at the screen edge
     on every tiered challenge — the August Hybrid Hero card renders
     "15,00" and then the viewport.
     Only the LABEL moves: the dot has to stay centred on its threshold,
     because its whole job is marking where the fill edge crosses. */
  const EDGE = 6; // % within which a label would overhang the bar
  /* At the right edge the label ends ON the tick; at the left edge it starts
     there. It hangs from the dot rather than widening its wrapper, which at
     larger text reached past the screen with only the words moved back. */
  const labelPlace =
    pct >= 100 - EDGE
      ? "right-1/2"
      : pct <= EDGE
        ? "left-1/2"
        : "left-1/2 -translate-x-1/2";
  return (
    <div
      className="absolute top-0 -translate-x-1/2"
      style={{ left: `${pct}%` }}
    >
      <div
        className={`size-2.5 rounded-full border-2 border-card ${achieved ? "" : "bg-muted-foreground/30"}`}
        style={achieved ? { backgroundColor: TIER_COLORS[tier] } : undefined}
      />
      {/* Achieved reads as FOREGROUND ink (vs muted for unachieved) — the
          tier metal stays on the marker dot above. As 12px text the raw
          metals fail light AA (bronze 3.14:1, silver 1.82, gold 1.40 —
          2026-08-22 frame sweep). */}
      <span
        className={`absolute top-full mt-0.5 text-xs font-medium whitespace-nowrap ${labelPlace} ${achieved ? "text-foreground" : "text-muted-foreground"}`}
      >
        {formatChallengeValue(metric, value, liftUnit, distanceUnit)}
      </span>
    </div>
  );
}

/** "26.4 km" as its figure and its unit; a time or a score has none. */
function splitUnit(value: string): [string, string] {
  const at = value.lastIndexOf(" ");
  return at < 0 ? [value, ""] : [value.slice(0, at), value.slice(at + 1)];
}

/** What is left to the next tier: "13.6 km to silver". A time is a mark to
 *  beat, not a distance to cover, so it says the mark. */
function toNextTier(
  metric: string,
  current: number,
  next: number,
  tier: string,
  liftUnit: LiftUnit,
  distanceUnit: DistanceUnit
): string {
  const say = (value: number) =>
    formatChallengeValue(metric, value, liftUnit, distanceUnit);
  if (metric === "fastest_effort") return `${tier} at ${say(next)}`;
  // Whole days and minutes: what the person has is floored as it is drawn.
  const had =
    metric === "active_days" || metric === "training_minutes"
      ? Math.floor(current)
      : current;
  const left = say(Math.max(0, next - had));
  const name = tier.toLowerCase();
  if (metric === "workout_count") return `${left} more for ${name}`;
  if (metric === "hybrid_score") return `${left} points to ${name}`;
  return `${left} to ${name}`;
}

/** One person on the board: rank, face, name, figure, and the tier in words
 *  ringed in its metal. */
function BoardLine({
  challenge,
  entry,
  rank,
  mileage = false,
  selfUid,
}: {
  challenge: Challenge;
  entry: ChallengeParticipant;
  rank: number;
  mileage?: boolean;
  selfUid?: string;
}) {
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  const tier = resolveTier(
    entry.currentValue,
    challenge.tiers,
    challenge.metric
  );
  const own = mileage && selfUid && selfUid === entry.uid;
  const name = entry.displayName || "Athlete";
  const row = useRef<HTMLDivElement>(null);
  const lastRank = useRef(rank);
  // Use only the place supplied by the filtered board. The total can
  // change before the board does, and a distance never implies a rank.
  useEffect(() => {
    const previous = lastRank.current;
    lastRank.current = rank;
    if (
      !mileage ||
      rank === previous ||
      !row.current?.animate ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const move = row.current.animate(
      [
        {
          transform: `translateY(${Math.sign(previous - rank) * 20}px)`,
          opacity: 0.5,
        },
        { transform: "translateY(0)", opacity: 1 },
      ],
      { duration: 420, easing: EASE_OUT_CSS }
    );
    return () => move.cancel();
  }, [mileage, rank]);
  return (
    <div
      ref={row}
      className={cn(
        "row-divider flex min-h-[48px] items-center gap-3 text-sm [--row-end:0px]",
        mileage && "relative min-h-14 px-3",
        own && "bg-running/10 border-l-2 border-running"
      )}
    >
      <span className="w-5 shrink-0 text-right font-medium font-mono tabular-nums text-muted-foreground">
        {rank}
      </span>
      <ProfileLink
        uid={entry.uid}
        ariaLabel={mileage ? (own ? "You" : name) : undefined}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2.5 self-stretch",
          mileage && entry.uid && "after:absolute after:inset-0"
        )}
      >
        <BlockAwareAvatar
          uid={entry.uid}
          photoURL={entry.photoURL}
          displayName={name}
          size={mileage ? "md" : "sm"}
        />
        <span
          dir="auto"
          className={cn(
            "min-w-0 flex-1 truncate text-foreground",
            mileage && "font-semibold"
          )}
        >
          {own ? "You" : name}
        </span>
      </ProfileLink>
      <span className="font-semibold font-mono tabular-nums">
        {formatChallengeValue(
          challenge.metric,
          entry.currentValue,
          liftUnit,
          distanceUnit
        )}
      </span>
      {mileage && entry.uid && (
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
      )}
      {!mileage && tier && (
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold text-foreground"
          style={{ boxShadow: `inset 0 0 0 2px ${TIER_COLORS[tier]}` }}
        >
          {TIER_LABELS[tier]}
        </span>
      )}
    </div>
  );
}

export function ChallengeCard({
  challenge,
  myProgress,
  leaderboard = [],
  joined,
  selfUid,
  onJoin,
  onLeave,
  showTimeLeft = true,
  outOfReach = false,
}: ChallengeCardProps) {
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  const [expanded, setExpanded] = useState(false);
  const motionSafe = useMotionSafe();
  const [busy, setBusy] = useState<"joining" | "leaving" | null>(null);
  const handleJoin = async () => {
    if (busy) return;
    haptic("light");
    setBusy("joining");
    try {
      await onJoin();
    } finally {
      setBusy(null);
    }
  };
  const handleLeave = async () => {
    if (busy) return;
    haptic("light");
    setBusy("leaving");
    try {
      await onLeave();
    } finally {
      setBusy(null);
    }
  };
  const currentValue = myProgress?.currentValue || 0;
  const currentTier = myProgress?.tierAchieved;
  // SOCIAL S4 — percentile line, gated to ≥50 participants (else null).
  const percentile = useChallengePercentile({
    challengeId: challenge.id,
    participantCount: challenge.participantCount,
    metric: challenge.metric,
    myValue: currentValue,
    joined,
  });
  const maxTier = challenge.tiers.gold;
  const pct = Math.min((currentValue / maxTier) * 100, 100);
  const timeLeft = showTimeLeft ? getTimeRemaining(challenge.endDate) : "";
  /* The header's figure is for someone with something to show: joined at
     zero, "0 km" at the largest size is the emptiest thing it could say. */
  const progressing =
    joined && currentValue > 0 && !(challenge.collectiveTarget ?? 0);
  const [figure, figureUnit] = splitUnit(
    formatChallengeValue(challenge.metric, currentValue, liftUnit, distanceUnit)
  );
  const status = joinFacts([
    joined && currentTier ? `${TIER_LABELS[currentTier]} won` : "",
    timeLeft,
  ]);
  const goal = challengeGoal(challenge, liftUnit, distanceUnit);
  /* Who is in it (App1 Q6): "12 joined" from 3, "Filling up" under it,
     nothing while the count is not a number (`ChallengePeople`). */
  const hasPeople =
    roomPeople(challenge.participantCount, PEOPLE_COUNT_MIN_VISIBLE) !== null;
  /* The card wears its sport (`challengeSport`): the hero band, the icon,
     the sport tag and the bar's fill. The tier metal never fills the bar. */
  const sport = challengeSport(challenge.metric);
  const accent = SPORT_INK[sport].solid;
  const accentTint = SPORT_INK[sport].tint;
  const barFill = SPORT_BAR_FILL[sport];

  const nextTier: ChallengeTier | null = !currentTier
    ? "bronze"
    : currentTier === "bronze"
      ? "silver"
      : currentTier === "silver"
        ? "gold"
        : null;
  const nextValue = nextTier ? challenge.tiers[nextTier] : null;

  const next = outOfReach
    ? OUT_OF_REACH_SHEET_LINE
    : nextTier && nextValue
      ? toNextTier(
          challenge.metric,
          currentValue,
          nextValue,
          TIER_LABELS[nextTier],
          liftUnit,
          distanceUnit
        )
      : "";

  /* Unknown icon name → fall back to a Trophy so the card doesn't
     render bare text in the slot. Adding a new challenge with an
     unmapped icon name degrades gracefully instead of leaking the
     string. */
  const HeroIcon = CHALLENGE_ICON_MAP[challenge.icon] ?? Trophy;
  const mileage = mileageMedals(challenge);
  const face = mileage
    ? null
    : rowMedalFace(challenge, myProgress, liftUnit, distanceUnit);
  const shownRows = mileage ? 5 : 3;

  return (
    /* No entrance of its own: the card is shown only inside a bottom
       sheet (ChallengeList), whose slide is the entrance; a rise inside
       it was a second one. */
    <div className="@container space-y-4 pb-2">
      {/* The header (Soc16): the medal the challenge is working toward,
          and beside it how far the person has got, the one thing they
          opened it for. Mileage names its edition on the board, all other
          challenges in the sheet title. A challenge carries no photograph; its picture is its
          own medal. One that awards none keeps its icon in its place. */}
      {mileage ? (
        <MileageBoard
          key={JSON.stringify([
            challenge.id,
            selfUid ?? myProgress?.uid,
            joined,
          ])}
          medals={mileage}
          unit={distanceUnit}
          timeLeft={timeLeft}
          progress={joined ? myProgress : undefined}
        />
      ) : (
        <div className="flex items-center gap-[16px] py-2 @max-[17em]:flex-col @max-[17em]:items-start">
          {face ? (
            <MedalArt {...face} size={104} className="shrink-0" />
          ) : (
            <span
              className="grid size-[72px] shrink-0 place-items-center rounded-2xl"
              style={{ backgroundColor: accentTint, color: accent }}
            >
              <HeroIcon size={36} aria-hidden />
            </span>
          )}
          <div className="min-w-0 flex-1">
            {status && (
              <p className="text-sm text-muted-foreground">{status}</p>
            )}
            {progressing ? (
              <>
                <p
                  data-challenge-figure=""
                  className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-5xl font-bold font-figure text-foreground @max-[20em]:text-4xl"
                >
                  <span className="whitespace-nowrap">{figure}</span>
                  {figureUnit && (
                    <>
                      {" "}
                      <span className="font-sans text-base font-semibold text-muted-foreground">
                        {figureUnit}
                      </span>
                    </>
                  )}
                </p>
                {next && (
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {next}
                  </p>
                )}
              </>
            ) : (
              /* The goal, from the challenge's own target in the reader's
               units; the stored description only for a metric it cannot
               phrase. */
              <p className="mt-1 text-xl font-semibold text-foreground text-balance">
                {goal ? (
                  <InlineNumerals>{goal}</InlineNumerals>
                ) : (
                  challenge.description
                )}
              </p>
            )}
          </div>
        </div>
      )}

      <div className="space-y-4">
        {/* Join button or progress */}
        {!joined ? (
          /* The sheet's one filled button. The sport is the tag's to say,
             not the button's. */
          <Button
            variant="neutral"
            fullWidth
            onClick={handleJoin}
            loading={busy === "joining"}
          >
            {busy === "joining" ? "Joining…" : "Join challenge"}
          </Button>
        ) : mileage ? null : challenge.collectiveTarget &&
          challenge.collectiveTarget > 0 ? (
          /* PR 5: group_goal challenge.
             Renders a single collective progress bar instead of the
             per-user tier ladder. The total is the server's, every
             saved run in the window, joined or not (`goalTotal`); the
             target lives on `challenge.collectiveTarget`. The user's
             individual contribution is surfaced underneath as a "you
             contributed" line so the personal stake is still legible. */
          (() => {
            const collectiveTotal = goalTotal(challenge);
            const target = challenge.collectiveTarget!;
            const collPct = Math.min((collectiveTotal / target) * 100, 100);
            return (
              <div className="space-y-2">
                <div className="relative pt-1 pb-1">
                  <div className="h-2 rounded-full track-cut dark:bg-muted dark:shadow-none overflow-hidden">
                    {/* A full-width fill slid into place: a transform,
                        so the browser moves it without laying the card
                        out each frame. It stands at its value when the
                        card opens, and moves when the total does. */}
                    <m.div
                      initial={false}
                      animate={{ x: `${collPct - 100}%` }}
                      transition={{ duration: 0.6, ease: EASE_OUT }}
                      /* The sport's colour, reached or not: a full bar says
                         it, and gold is kept for a new best. */
                      className={`h-full w-full rounded-full progress-fill-sheen ${barFill}`}
                    />
                  </div>
                </div>
                <p className="text-xs text-center text-muted-foreground">
                  <span className="text-foreground font-semibold">
                    {formatChallengeValue(
                      challenge.metric,
                      collectiveTotal,
                      liftUnit,
                      distanceUnit
                    )}
                  </span>{" "}
                  /{" "}
                  {formatChallengeValue(
                    challenge.metric,
                    target,
                    liftUnit,
                    distanceUnit
                  )}{" "}
                  together
                </p>
                <p className="text-micro text-center text-muted-foreground">
                  You contributed{" "}
                  {formatChallengeValue(
                    challenge.metric,
                    currentValue,
                    liftUnit,
                    distanceUnit
                  )}
                </p>
              </div>
            );
          })()
        ) : currentValue === 0 ? (
          /* Compact zero-progress state.
             When the user has joined but logged nothing toward the
             challenge yet, the full tiered progress bar + leaderboard
             slot reads as broken (an empty bar, "You're at 0",
             markers with no fill). Especially loud on fastest_effort
             where a 0 currentValue means "no qualifying run yet".
             The goal line above already names the first tier's
             target, so a card with a goal adds nothing here; one
             without gets the next-tier hint. The full progress bar
             appears the moment the user has any progress to show. */
          outOfReach ? (
            <p className="text-sm text-muted-foreground">
              {OUT_OF_REACH_SHEET_LINE}
            </p>
          ) : goal ? null : (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                {nextTier && nextValue
                  ? `${TIER_LABELS[nextTier]} at ${formatChallengeValue(challenge.metric, nextValue, liftUnit, distanceUnit)}`
                  : "Log your first qualifying activity to start the board"}
              </p>
            </div>
          )
        ) : (
          <div className="space-y-2">
            {/* Tiered progress bar.
                For fastest_effort the metric is "lower is better" —
                tier "achievement" is currentValue <= tier threshold,
                NOT >=. Sync logic in the Cloud Function already
                computes tierAchieved correctly; we just stop the
                progress bar from rendering nonsense width when
                currentValue is 0 (no qualifying run yet). */}
            {/* pb-7, not pb-5: the labels hang below the marker layer and
                were overrunning the container by roughly a line's descent,
                which is why "20.0km / 40.0km / 75.0km" sat jammed against
                the "You're at …" line beneath while a gap opened above the
                bar. */}
            <div className="relative pt-1 pb-7">
              <div className="h-2 rounded-full track-cut dark:bg-muted dark:shadow-none overflow-hidden">
                {/* Slid, not widened, as the group goal's bar is. */}
                <m.div
                  initial={false}
                  animate={{
                    x: `${
                      (challenge.metric === "fastest_effort"
                        ? currentValue > 0
                          ? Math.min(
                              (maxTier / Math.max(currentValue, 1)) * 100,
                              100
                            )
                          : 0
                        : pct) - 100
                    }%`,
                  }}
                  transition={{ duration: 0.6, ease: EASE_OUT }}
                  /* The sport's colour at every tier. The tier shows on its
                     marker below and on the badge, never as the fill: a
                     bronze bar beside purple and coral read as food. */
                  className={`h-full w-full rounded-full progress-fill-sheen ${barFill}`}
                />
              </div>
              {/* Tier markers — `isTierAchieved` encapsulates the
                  lower-is-better semantic for fastest_effort so each
                  marker is just a comparison instead of repeating the
                  metric branch three times. */}
              {/* The dot is centred ON the bar, not floating beneath it.
                  `mt-1` put the marker layer 4px BELOW the bar's bottom
                  edge, so the dots read as a second empty track and the
                  `border-card` ring — whose whole job is punching the dot
                  out of the fill — had nothing to separate it from. The
                  offset lands the 10px dot's centre on the 8px bar's
                  centreline: bar top 4px (pt-1) + 4px = 8px, dot top
                  8 - 5 = 3px, i.e. 9px above the bar's bottom edge. */}
              <div className="relative -mt-[9px]">
                <TierMarker
                  tier="bronze"
                  value={challenge.tiers.bronze}
                  max={maxTier}
                  metric={challenge.metric}
                  achieved={isTierAchieved(
                    currentValue,
                    challenge.tiers.bronze,
                    challenge.metric
                  )}
                />
                <TierMarker
                  tier="silver"
                  value={challenge.tiers.silver}
                  max={maxTier}
                  metric={challenge.metric}
                  achieved={isTierAchieved(
                    currentValue,
                    challenge.tiers.silver,
                    challenge.metric
                  )}
                />
                <TierMarker
                  tier="gold"
                  value={challenge.tiers.gold}
                  max={maxTier}
                  metric={challenge.metric}
                  achieved={isTierAchieved(
                    currentValue,
                    challenge.tiers.gold,
                    challenge.metric
                  )}
                />
              </div>
            </div>
          </div>
        )}

        {/* What it asks for, once the header leads with the person's own
            figure and until its first medal is won, then the facts: its sport in words, who is in it and
            the season, and the person's standing. */}
        <div className="space-y-2 text-sm text-muted-foreground">
          {progressing && !mileage && !currentTier && (
            <p>
              {goal ? (
                <InlineNumerals>{goal}</InlineNumerals>
              ) : (
                challenge.description
              )}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {mileage && leaderboard.length > 1 && progressing ? (
              <h3 className="mr-auto text-xl font-bold text-foreground">
                Standings
              </h3>
            ) : (
              <ChallengeSportTag metric={challenge.metric} />
            )}
            {(hasPeople || challenge.season) && (
              <span className="flex items-center gap-1">
                <ChallengePeople count={challenge.participantCount} />
                {hasPeople && challenge.season && (
                  <span aria-hidden="true">·</span>
                )}
                {challenge.season && <span>{challenge.season}</span>}
              </span>
            )}
            {percentile !== null && (
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-foreground">
                Top {percentile}%
              </span>
            )}
          </div>
        </div>

        {/* The first three on its board, on a plate of their own, once the
            person has something on it. The board alone would only repeat
            the figure above to someone who is the only one there. */}
        {leaderboard.length > 1 && progressing && !expanded && (
          <div
            className={cn(
              "rounded-2xl bg-card surface-flat",
              mileage ? "overflow-hidden" : "px-4"
            )}
          >
            {leaderboard.slice(0, shownRows).map((p, i) => (
              <BoardLine
                key={p.uid || i}
                challenge={challenge}
                mileage={!!mileage}
                selfUid={selfUid}
                entry={p}
                rank={p.rank ?? i + 1}
              />
            ))}
          </div>
        )}

        {/* Expand toggle */}
        {joined && leaderboard.length > shownRows && (
          <button
            type="button"
            onClick={() => {
              haptic("light");
              setExpanded(!expanded);
            }}
            className="mx-auto flex min-h-[44px] items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {expanded ? "Hide" : "Full"} leaderboard
            {expanded ? (
              <ChevronUp className="size-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {/* Expanded leaderboard */}
      <AnimatePresence>
        {expanded && (
          <m.div
            initial={motionSafe({ height: 0, opacity: 0 })}
            animate={{ height: "auto", opacity: 1 }}
            exit={motionSafe({ height: 0, opacity: 0 })}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="overflow-hidden rounded-2xl bg-card surface-flat"
          >
            <div className={cn("max-h-60 overflow-y-auto", !mileage && "px-4")}>
              {leaderboard.map((p, i) => (
                <BoardLine
                  key={p.uid || i}
                  challenge={challenge}
                  mileage={!!mileage}
                  selfUid={selfUid}
                  entry={p}
                  rank={p.rank ?? i + 1}
                />
              ))}
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {/* Leave button */}
      {joined && (
        <div>
          <button
            type="button"
            onClick={handleLeave}
            disabled={busy === "leaving"}
            className="mx-auto flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-destructive-strong disabled:opacity-60"
          >
            <LogOut className="size-4" aria-hidden="true" />
            {busy === "leaving" ? "Leaving…" : "Leave challenge"}
          </button>
        </div>
      )}
    </div>
  );
}
