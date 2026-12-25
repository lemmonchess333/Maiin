import type { ReactNode } from "react";
import { m } from "framer-motion";
import { MoreHorizontal } from "lucide-react";
import {
  HeroLineRow,
  HeroMeta,
  HeroTitle,
  PhotoHeroFrame,
  type HeroSport,
} from "@/components/home/SessionHero";
import { IconButton } from "@/components/ui/IconButton";
import InlineNumerals from "@/components/ui/InlineNumerals";
import type { HeroLine } from "@/lib/homeHero";
import { DURATION_FAST, EASE_OUT } from "@/lib/motion";
import { useMotionSafe } from "@/hooks/useMotionSafe";

/**
 * A day on Train: Home's photograph of the same session, as a card under
 * the week (owner, 22 December 2026: "Train gets the same photo look").
 *
 * The picture, the name's face and size, the numbers line and the button
 * are Home's (`SessionHero`), so one session looks the same on both. What
 * Train adds is the day's status at the front of the facts ("Up next") and
 * the way into its options, in the corner. Which muscles work, a photograph
 * cannot show: the exercise rows under the card keep their drawings.
 */
export default function SessionPhotoCard({
  label,
  sport,
  photo,
  facts,
  title,
  description,
  line,
  action,
  onManage,
  turn,
  brief = false,
}: {
  /** The card's name to a screen reader ("Up next: Pull A"). */
  label: string;
  sport: HeroSport;
  photo: string;
  /** The day's status or date, then the dose. */
  facts: string[];
  title: string;
  description?: string;
  line?: HeroLine | null;
  action?: ReactNode;
  onManage?: () => void;
  /** Another day's card: which day it is and the side it was reached from.
   *  The card stays up; its photograph changes under the words, which come
   *  in 16 px from that side (DESIGN_GUIDE §14h). */
  turn?: { day: string; direction: number };
  /** A lift with its exercises listed under it: a shorter card, so they
   *  start on the first screen. */
  brief?: boolean;
}) {
  const motionSafe = useMotionSafe();
  return (
    <section aria-label={label} className="relative">
      <PhotoHeroFrame
        card
        brief={brief}
        photo={photo}
        data-session-photo={sport}
      >
        <m.div
          key={turn?.day}
          initial={
            turn?.direction
              ? motionSafe({ opacity: 0, x: turn.direction * 16 })
              : false
          }
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: DURATION_FAST, ease: EASE_OUT }}
        >
          <HeroMeta items={facts} sport={sport} />
          <HeroTitle title={title} />
          {description && (
            <p className="mt-2 text-sm font-medium text-foreground/80">
              <InlineNumerals>{description}</InlineNumerals>
            </p>
          )}
          {line && (
            <HeroLineRow line={line} sport={sport} onWash className="mt-2" />
          )}
          {action && <div className="pointer-events-auto mt-4">{action}</div>}
        </m.div>
      </PhotoHeroFrame>
      {onManage && (
        <IconButton
          aria-label="Manage session"
          variant="ghost"
          icon={<MoreHorizontal />}
          onClick={onManage}
          className="absolute right-2.5 top-2.5 bg-black/50 text-stage-foreground hover:bg-black/60 hover:text-stage-foreground focus-visible:ring-stage-foreground focus-visible:ring-offset-stage"
        />
      )}
    </section>
  );
}
