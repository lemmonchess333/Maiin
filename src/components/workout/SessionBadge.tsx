import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useRef } from "react";
import { AnimatePresence, m } from "framer-motion";
import { useStreaks } from "@/features/streaks/useStreaks";
import { BadgeEarnedContent } from "@/features/streaks/BadgeEarnedModal";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/**
 * The badge a session earned, sealed until it is tapped, on that
 * session's finish screen (FW1 (6)). Any other badge waits on Home as a
 * `NewBadgeRow`. Both the workout and run finish screens show it right
 * under the hero and results (Pol1) instead of buried at the foot.
 *
 * Its dismissal folds it away, so the screen below closes the gap under
 * the finger rather than jumping up ~300 px in one frame.
 */
export default function SessionBadge({ className }: { className?: string }) {
  const { newBadge, dismissNewBadge } = useStreaks();
  const reduce = useReducedMotion();
  const fold = useRef<HTMLDivElement>(null);
  return (
    <AnimatePresence initial={false}>
      {newBadge && (
        <m.div
          key={newBadge.id}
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
            badge={newBadge}
            onDismiss={dismissNewBadge}
            inline
          />
        </m.div>
      )}
    </AnimatePresence>
  );
}
