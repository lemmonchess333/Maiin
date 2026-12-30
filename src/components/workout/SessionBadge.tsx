import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { useStreaks } from "@/features/streaks/useStreaks";
import { BadgeEarnedContent } from "@/features/streaks/BadgeEarnedModal";
import type { EarnedBadge } from "@/features/streaks/badges";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/**
 * The badge a session earned, sealed until it is tapped, on that
 * session's finish screen (FW1 (6)). Any other badge waits on Home as a
 * `NewBadgeRow`. Both the workout and run finish screens show it right
 * under the hero and results (Pol1) instead of buried at the foot.
 *
 * Its dismissal folds it away, so the screen below closes the gap under
 * the finger rather than jumping up ~300 px in one frame.
 *
 * It is seen once its seal is broken, however the screen is left: most
 * people press the screen's own Done, and only "Nice" took it off the
 * waiting list, so the next session ended with the same badge sealed again,
 * in front of the one it had earned.
 */
export default function SessionBadge({ className }: { className?: string }) {
  const { newBadge, dismissNewBadge } = useStreaks();
  /* The badge opened here. It has left the waiting list, and stays on
     screen until "Nice" or until the screen closes. */
  const [opened, setOpened] = useState<EarnedBadge | null>(null);
  const badge = opened ?? newBadge;
  useEffect(() => {
    if (opened && newBadge?.id === opened.id) dismissNewBadge();
  }, [opened, newBadge, dismissNewBadge]);
  const reduce = useReducedMotion();
  const fold = useRef<HTMLDivElement>(null);
  return (
    <AnimatePresence initial={false}>
      {badge && (
        <m.div
          key={badge.id}
          className={className}
          variants={{ folded: { height: 0, opacity: 0 } }}
          exit={reduce ? undefined : "folded"}
          transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
          /* Clipped only while it folds: the seal's rays and shards
             reach past its box while it is shown. */
          onAnimationStart={(definition) => {
            if (definition === "folded")
              fold.current?.style.setProperty("overflow", "hidden");
          }}
          ref={fold}
        >
          <BadgeEarnedContent
            badge={badge}
            onRevealed={() => setOpened(badge)}
            onDismiss={() => setOpened(null)}
            inline
          />
        </m.div>
      )}
    </AnimatePresence>
  );
}
