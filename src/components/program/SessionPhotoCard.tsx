import type { ReactNode } from "react";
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
}) {
  return (
    <section aria-label={label} className="relative">
      <PhotoHeroFrame card photo={photo} data-session-photo={sport}>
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
