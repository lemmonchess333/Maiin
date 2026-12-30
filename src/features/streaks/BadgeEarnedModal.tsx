import { useEffect } from "react";
import { EASE_OUT, SPRING_POP } from "@/lib/motion";
import { m, AnimatePresence } from "framer-motion";
import type { EarnedBadge } from "./badges";
import {
  BADGE_ART,
  BADGE_ICONS,
  TIER_COLORS,
  badgeDescription,
  badgeName,
} from "./badges";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useBackDismiss } from "@/lib/backDismiss";
import { BadgeHex } from "./BadgeHex";
import InteractiveMedalStage from "./InteractiveMedalStage";
import { formatEarnedDate } from "./medalDate";
import { SealPrompt, SealStage } from "./SealCeremony";
import { useSealBreak } from "./useSealBreak";
import { Share, Trophy } from "lucide-react";
import { Button } from "@/components/ui/Button";
import AwardShareCard from "@/components/share/AwardShareCard";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useShareAward } from "@/hooks/useShareAward";

interface BadgeEarnedModalProps {
  badge: EarnedBadge | null;
  onDismiss: () => void;
}

// The ceremony itself — the seal, its taps, sounds, haptics and confetti —
// is shared with the medal reveal: SealCeremony.tsx draws it and
// useSealBreak.ts runs it. This file is the badge's card around it.

/* The ray fan's mask. `#000` is a MASK stop, not a colour: in a
   mask-image gradient the channel is alpha geometry and never renders, so
   no theme token would mean anything here — this IS the named home for
   the value, which is what the hex rule asks for. Naming it also beats
   two inline `eslint-disable-next-line`s, which bind to whichever line
   prettier happens to wrap the value onto: one of them silently became a
   wrong-line disable the moment the property wrapped. */
const RAY_MASK = "radial-gradient(circle, #000 0%, transparent 60%)";

export function BadgeEarnedContent({
  badge,
  onDismiss,
  onRevealed,
  inline = false,
}: {
  badge: EarnedBadge;
  onDismiss: () => void;
  /** The seal is broken and the badge is on screen. */
  onRevealed?: () => void;
  inline?: boolean;
}) {
  const focusTrapRef = useFocusTrap<HTMLDivElement>(!inline);
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  const displayName = badgeName(badge, distanceUnit);
  const displayDescription = badgeDescription(badge, liftUnit, distanceUnit);
  const { cardRef, sharing, share } = useShareAward(displayName);
  const seal = useSealBreak({
    tier: badge.tier,
    opening: !inline,
    confetti: !inline,
    onDismiss,
  });
  const { reduce, revealed, tap: tapSeal } = seal;
  const tier = TIER_COLORS[badge.tier];

  useEffect(() => {
    if (revealed) onRevealed?.();
  }, [revealed, onRevealed]);

  useBackDismiss(!inline, onDismiss);
  useEffect(() => {
    if (inline) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onDismiss();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inline, onDismiss]);

  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className={
        inline
          ? "flex items-center justify-center"
          : "fixed inset-0 z-50 flex items-center justify-center overflow-y-auto px-6 pt-[calc(var(--safe-top)+16px)] pb-[calc(var(--safe-bottom)+16px)]"
      }
      style={inline ? undefined : { background: "rgba(0,0,0,0.74)" }}
      // Pre-reveal: a backdrop tap counts as a seal tap (you can't accidentally
      // skip the moment). Post-reveal: a backdrop tap dismisses.
      onClick={revealed ? onDismiss : tapSeal}
    >
      <m.div
        ref={focusTrapRef}
        role={inline ? "region" : "dialog"}
        aria-modal={inline ? undefined : true}
        aria-label={
          revealed
            ? `Badge earned: ${displayName}`
            : `New ${badge.tier} badge. Tap the seal to open it`
        }
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.5, opacity: 0 }}
        transition={SPRING_POP}
        onClick={(e) => e.stopPropagation()}
        className="my-auto w-full max-w-xs rounded-3xl p-8 text-center space-y-4 shadow-2xl relative overflow-hidden bg-stage-raised text-stage-foreground"
        style={{
          border: `1.5px solid ${tier}55`,
        }}
      >
        {/* Rotating light rays — bloom in on reveal, behind the badge. */}
        <AnimatePresence>
          {revealed && (
            <m.div
              key="rays"
              aria-hidden="true"
              className="absolute left-1/2 top-[34%] pointer-events-none"
              style={{
                width: 340,
                height: 340,
                marginLeft: -170,
                marginTop: -170,
                background: `repeating-conic-gradient(from 0deg, ${tier}00 0deg, ${tier}26 7deg, ${tier}00 14deg)`,
                maskImage: RAY_MASK,
                WebkitMaskImage: RAY_MASK,
              }}
              initial={{ opacity: 0, scale: 0.5, rotate: 0 }}
              animate={{ opacity: 0.5, scale: 1, rotate: reduce ? 0 : 360 }}
              transition={{
                opacity: { duration: 0.4 },
                scale: { duration: 0.5 },
                rotate: { duration: 20, repeat: Infinity, ease: "linear" },
              }}
            />
          )}
        </AnimatePresence>

        {/* Badge stage — sealed → cracked → broken open. */}
        <SealStage seal={seal} prize={`new ${badge.tier} badge`}>
          <InteractiveMedalStage
            enabled={revealed && !reduce}
            preload={seal.taps > 0 && !reduce}
            width={120}
            height={120}
            surface="stage"
            spec={{
              shape: "hex",
              tier: badge.tier,
              title: displayName,
              subtitle: displayDescription,
              earnedLabel: formatEarnedDate(badge.earnedAt) ?? undefined,
              imageSrc: BADGE_ART[badge.id],
            }}
          >
            <BadgeHex
              Icon={BADGE_ICONS[badge.lucideIcon] ?? Trophy}
              tier={badge.tier}
              earned
              size={120}
              imageSrc={BADGE_ART[badge.id]}
            />
          </InteractiveMedalStage>
        </SealStage>

        {/* The prompt sits over the words and Done, which are laid out
            from the start, as MedalReveal's are: mounting them at the
            break grew the centred card by ~120 px, so the seal, its shards
            and rays jumped ~60 px in the moment it shattered. Hidden from
            sight, reach and the accessibility tree until the break, and
            Done is disabled, so the focus trap counts only the seal. */}
        <div className="relative w-full space-y-4">
          <SealPrompt seal={seal} className="absolute inset-x-0 top-0" />
          <m.div
            className="relative z-10 space-y-1"
            style={{ visibility: revealed ? "visible" : "hidden" }}
            aria-hidden={!revealed}
            initial={{ opacity: 0 }}
            animate={{ opacity: revealed ? 1 : 0 }}
            transition={{
              delay: reduce ? 0 : 0.3,
              duration: 0.3,
              ease: EASE_OUT,
            }}
          >
            <p className="text-xs font-semibold" style={{ color: tier }}>
              {badge.tier.charAt(0).toUpperCase() + badge.tier.slice(1)} badge
            </p>
            <p className="text-xl font-bold text-stage-foreground text-balance break-words">
              {displayName}
            </p>
            <p className="text-sm text-stage-muted text-pretty break-words">
              {displayDescription}
            </p>
            {badge.id === "first_step" && (
              <p className="text-sm font-semibold pt-2" style={{ color: tier }}>
                Come back tomorrow to build your streak.
              </p>
            )}
          </m.div>

          <m.div
            style={{
              visibility: revealed ? "visible" : "hidden",
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: revealed ? 1 : 0 }}
            transition={{ delay: reduce ? 0 : 0.45 }}
            className="relative z-10 space-y-2"
          >
            <Button
              fullWidth
              disabled={!revealed}
              className="bg-stage-foreground text-stage hover:bg-stage-foreground/90"
              onClick={onDismiss}
            >
              Nice
            </Button>
            {!inline && (
              <Button
                variant="ghost"
                fullWidth
                disabled={!revealed}
                loading={sharing}
                className="text-stage-foreground hover:bg-stage/40 hover:text-stage-foreground"
                leftIcon={<Share className="size-4" aria-hidden="true" />}
                onClick={share}
              >
                Share
              </Button>
            )}
          </m.div>
        </div>
      </m.div>
      {sharing && (
        <AwardShareCard
          ref={cardRef}
          art={
            <BadgeHex
              Icon={BADGE_ICONS[badge.lucideIcon] ?? Trophy}
              tier={badge.tier}
              earned
              size={460}
              imageSrc={BADGE_ART[badge.id]}
            />
          }
          title={displayName}
          line={displayDescription}
          detail={formatEarnedDate(badge.earnedAt) ?? undefined}
        />
      )}
    </m.div>
  );
}

export function BadgeEarnedModal({ badge, onDismiss }: BadgeEarnedModalProps) {
  return (
    <AnimatePresence>
      {badge && <BadgeEarnedContent badge={badge} onDismiss={onDismiss} />}
    </AnimatePresence>
  );
}
