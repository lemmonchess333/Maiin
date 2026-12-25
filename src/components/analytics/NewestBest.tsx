import { Link } from "react-router-dom";
import { Trophy } from "lucide-react";
import { HeroTitle, PhotoHeroFrame } from "@/components/home/SessionHero";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { haptic } from "@/lib/haptic";

/**
 * The newest best, as Bests' picture (§14az): the figure in the display
 * face over a photograph of the kind of training that set it. Only for a
 * best of the last week, so the page opens on it while it is news and on
 * the lists after that. Its row in the list under it stays: the lists are
 * the whole record book.
 */
export default function NewestBest({
  to,
  photo,
  date,
  figure,
  name,
}: {
  to: string;
  photo: string;
  /** "24 Dec". */
  date: string;
  /** "180 kg × 12", "23:41". */
  figure: string;
  /** "Deadlift", "Fastest 5K". */
  name: string;
}) {
  return (
    <Link
      to={to}
      onClick={() => haptic("light")}
      className="relative block rounded-[24px] motion-safe:transition-transform motion-safe:active:scale-[0.988] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <PhotoHeroFrame card brief photo={photo}>
        <p className="flex items-center gap-1.5 text-base font-semibold text-foreground">
          <Trophy
            className="size-[18px] shrink-0 text-achievement"
            aria-hidden="true"
          />
          <InlineNumerals>{`New best · ${date}`}</InlineNumerals>
        </p>
        <HeroTitle title={figure} />
        <p className="mt-2 text-base font-medium text-foreground">{name}</p>
      </PhotoHeroFrame>
    </Link>
  );
}
