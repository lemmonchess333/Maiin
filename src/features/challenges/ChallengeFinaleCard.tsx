import { useState } from "react";
import SectionLabel from "@/components/ui/SectionLabel";
import { Button } from "@/components/ui/Button";
import { m } from "framer-motion";
import { Trophy, X } from "lucide-react";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import { haptic } from "@/lib/haptic";
import { THEME } from "@/lib/theme";
import {
  TIER_COLORS,
  type Challenge,
  type ChallengeParticipant,
  type ChallengeTier,
} from "./useChallenges";
import { formatChallengeValue as formatValue } from "./challengeFormat";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import MedalSheet from "./MedalSheet";
import { medalFromChallenge } from "./medals";

const TIER_LABELS: Record<ChallengeTier, string> = {
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
};

/**
 * Challenge finale (social features pass, 2026-07). Challenges used to
 * simply VANISH at their end date — the active list drops them, so a
 * month of effort ended with no result, no closure. For 7 days after the
 * end, participants see their final standing: tier earned (tier-tinted),
 * final value, and rank when they made the board. Dismiss-once per
 * challenge id. Calm by design — the celebration register belongs to the
 * badge seal and the medal reveal; this is the results sheet.
 *
 * A tier reached is a medal (Soc15): "See your medal" opens it.
 */
export function ChallengeFinaleCard({
  challenge,
  myProgress,
  leaderboard = [],
  selfUid,
}: {
  challenge: Challenge;
  myProgress: ChallengeParticipant;
  leaderboard?: ChallengeParticipant[];
  selfUid?: string;
}) {
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  const motionSafe = useMotionSafe();
  const { dismissed, dismiss } = useDismissOnce(
    `challenge-finale-${challenge.id}`
  );
  const [medalOpen, setMedalOpen] = useState(false);
  if (dismissed) return null;
  const medal = medalFromChallenge(challenge, myProgress);

  const tier = myProgress.tierAchieved;
  const accent = tier ? TIER_COLORS[tier] : THEME.brand;
  const rankIdx = selfUid
    ? leaderboard.findIndex((p) => p.uid === selfUid)
    : -1;

  return (
    <m.div
      initial={motionSafe({ opacity: 0, y: 8 })}
      animate={{ opacity: 1, y: 0 }}
      className="relative rounded-2xl bg-card border overflow-hidden p-4 surface-flat"
      style={{
        borderColor: `${accent}40`,
      }}
    >
      <div className="flex items-start gap-3">
        {/* The badge carries the tier's metal as a ring round a trophy in
            the text colour, as the live card's badge does; the words stay
            in the text colours. Gold and silver as text or as an icon on
            their own tint all but vanished on a light card. */}
        {tier ? (
          <div
            className="size-10 rounded-xl flex items-center justify-center shrink-0 text-foreground"
            style={{ boxShadow: `inset 0 0 0 2px ${TIER_COLORS[tier]}` }}
          >
            <Trophy size={18} />
          </div>
        ) : (
          <Trophy
            size={18}
            className="mt-0.5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        )}
        <div className="flex-1 min-w-0">
          <SectionLabel>Challenge ended</SectionLabel>
          <p className="text-sm font-semibold text-foreground">
            {challenge.name}
          </p>
          <p className="text-small text-muted-foreground mt-1">
            {tier ? (
              <>
                You finished with{" "}
                <span className="font-semibold text-foreground">
                  {TIER_LABELS[tier]}
                </span>
                ,{" "}
                <span className="font-mono tabular-nums">
                  {formatValue(
                    challenge.metric,
                    myProgress.currentValue,
                    liftUnit,
                    distanceUnit
                  )}
                </span>
              </>
            ) : (
              <>
                You logged{" "}
                <span className="font-mono tabular-nums">
                  {formatValue(
                    challenge.metric,
                    myProgress.currentValue,
                    liftUnit,
                    distanceUnit
                  )}
                </span>
              </>
            )}
            {/* A place among three or more, as the live card's count waits
                for three: "#1 of 1" ranks nobody. */}
            {rankIdx >= 0 && challenge.participantCount >= 3 && (
              <>
                {" · "}
                <span className="font-mono tabular-nums">
                  #{leaderboard[rankIdx].rank ?? rankIdx + 1}
                </span>{" "}
                of {challenge.participantCount}
              </>
            )}
          </p>
          {medal && (
            <Button
              variant="ghost"
              size="sm"
              className="-ml-3 mt-1 min-h-[44px] text-primary-strong"
              onClick={() => {
                haptic("light");
                setMedalOpen(true);
              }}
            >
              See your medal
            </Button>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            haptic("light");
            dismiss();
          }}
          aria-label="Dismiss challenge result"
          className="size-11 -m-2 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
        >
          <X className="size-4" />
        </button>
      </div>
      <MedalSheet
        medal={medalOpen ? medal : null}
        onClose={() => setMedalOpen(false)}
      />
    </m.div>
  );
}
