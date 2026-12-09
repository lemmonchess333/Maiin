import { CirclesCardSkeleton } from "@/components/LoadingSkeleton";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";

/** The name the Circles card's height is remembered under, one for an
 *  account. */
export const CIRCLES_CARD_HEIGHT = "together-circles";

/**
 * The Circles card's place on Together while the Circles are read, and
 * while the page's own code is on its way (Together's fallback).
 *
 * `CirclesCardSkeleton` is the card an account with no Circle meets. An
 * account with Circles has a list instead, a row for each, and it is
 * another height: shorter with one Circle, taller with three. A
 * placeholder the wrong height moves Discover under it when the list
 * lands. So `CirclesSection` remembers the height of whichever card it
 * drew for the account, and this holds the placeholder to it: the same
 * shape, with room under it or cut at the card's edge. The first time
 * there is nothing to remember, and the placeholder is its own height.
 */
export default function CirclesCardHeld({ uid }: { uid: string }) {
  const { height } = useRememberedHeight(CIRCLES_CARD_HEIGHT, {
    keepFor: uid,
  });
  if (height === null) return <CirclesCardSkeleton />;
  return (
    /* A grid, so the placeholder's card fills a taller box; the box cuts
       a shorter one at its own rounded edge. */
    <div
      className="grid overflow-hidden rounded-2xl"
      style={{ height }}
      data-testid="circles-card-held"
    >
      <CirclesCardSkeleton />
    </div>
  );
}
