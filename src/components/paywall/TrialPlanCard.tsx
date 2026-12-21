import { SkeletonText } from "@/components/LoadingSkeleton";
import { DayOneWeek } from "@/components/analytics/ProgressDayOne";
import { cardClasses } from "@/components/ui/cardClasses";
import type { FirstWeekRead } from "@/hooks/useFirstWeek";
import type { TrialPlanCard as TrialPlanCardWords } from "@/lib/trialPlanCard";
import { TRIAL_OFFER_COPY } from "@/lib/trialOffer";

/**
 * The trial offer opens on the plan the person has just built (owner, 19
 * December 2026, as Calm's paywall opens on "Your plan is ready"): its
 * week as Home and Progress draw it (`DayOneWeek`, at half height), what
 * the week holds, and the first session to do (`trialPlanCard`).
 *
 * While the week is read the card holds its place: the kicker, the days'
 * bare tracks and the two lines' room, so the heading and the price under
 * it never move when it lands. A week with no session in it (a person who
 * runs freely and does not lift), or a read that failed, leaves the plain
 * kicker the offer had before. The card is a card of the person's data,
 * so it stands flat on the page (§14o), under the screen's one hero, the
 * heading.
 */
export default function TrialPlanCard({
  read,
  today,
  words,
}: {
  read: FirstWeekRead;
  /** The local day, "yyyy-MM-dd". */
  today: string;
  /** The card's words, once the week is read; null with nothing to show. */
  words: TrialPlanCardWords | null;
}) {
  const kicker = (
    <p className="text-sm font-semibold text-primary">
      {TRIAL_OFFER_COPY.kicker}
    </p>
  );
  if (read.status === "failed" || (read.status === "ready" && !words))
    return kicker;
  return (
    <div
      data-testid="trial-plan-card"
      data-plan-card={read.status}
      className={cardClasses({
        size: "compact",
        tone: "flat",
        className: "space-y-3 px-4 py-3",
      })}
    >
      <div className="space-y-1">
        {kicker}
        <p className="text-base font-bold leading-snug text-foreground break-words">
          {words ? (
            words.title
          ) : (
            <SkeletonText>3 lifts and 1 run this week</SkeletonText>
          )}
        </p>
      </div>
      <DayOneWeek read={read} today={today} compact />
      {words ? (
        words.first && (
          <p className="text-sm leading-snug text-muted-foreground break-words">
            {words.first}
          </p>
        )
      ) : (
        <p className="text-sm leading-snug">
          <SkeletonText>Full Body A first, on Monday</SkeletonText>
        </p>
      )}
    </div>
  );
}
