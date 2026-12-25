import type { ReactNode } from "react";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import { cn } from "@/lib/utils";
import { WEEK_ROWS, WEEK_TOP } from "./challengeBoxes";

/** The remembered heights of This week's top and of the weekly card in
 *  it, by name: one of each for an account. */
export const WEEK_TOP_HEIGHT = "together-week";
export const WEEKLY_CARD_HEIGHT = "together-weekly";

/**
 * This week above the league: the weekly challenge's card, then the
 * challenges the person joined and any that have just ended.
 *
 * Which challenges someone is in is read after the page is drawn, and
 * each one is a row under the weekly card: without a place held for them
 * the rows land and push the league and Circles down a row each. So the
 * box remembers how tall it was the last time it was drawn for this
 * account, and while it is `loading` it is that tall again, with one block
 * where the rows were. The first time there is nothing to remember, and it
 * is as tall as the weekly card's placeholder.
 *
 * It measures the whole box and not the rows alone, because the rows can
 * go: someone who leaves their last challenge has a shorter box the next
 * time, where a remembered row height would hold an empty place for good.
 * The rows' room is what the box had over the weekly card.
 *
 * It imports no drawing and no data, so Together's fallback draws it
 * while the challenges' own code is on its way.
 */
export default function WeekTop({
  uid,
  loading,
  weekly,
  children,
}: {
  uid: string | null | undefined;
  /** The challenges, or the person's places in them, are still being
   *  read: hold the height, and draw no rows. */
  loading: boolean;
  /** The weekly card, or its placeholder. */
  weekly: ReactNode;
  /** The joined and ended challenges, once they are known. */
  children?: ReactNode;
}) {
  const { measure, height: top } = useRememberedHeight(
    uid ? WEEK_TOP_HEIGHT : null,
    { keepFor: uid }
  );
  const { height: card } = useRememberedHeight(
    uid ? WEEKLY_CARD_HEIGHT : null,
    { keepFor: uid }
  );
  /* More than the weekly card and a gap: there were rows under it. */
  const rowsHeld = loading && top !== null && card !== null && top - card > 24;
  return (
    <div
      ref={loading ? undefined : measure}
      className={cn("peer", WEEK_TOP)}
      style={loading && top !== null ? { minHeight: top } : undefined}
    >
      {weekly}
      {rowsHeld && (
        <div
          aria-hidden="true"
          data-testid="joined-challenges-loading"
          data-week-rows=""
          className={cn(
            "min-h-0 flex-1 rounded-xl bg-muted motion-safe:animate-pulse",
            WEEK_ROWS
          )}
        />
      )}
      {children}
    </div>
  );
}
