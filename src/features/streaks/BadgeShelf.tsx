import { cn } from "@/lib/utils";
import { Suspense, useEffect, useRef, useState } from "react";
import { Trophy } from "lucide-react";
import { lazyRetry } from "@/lib/lazyRetry";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import SectionHeading from "@/components/ui/SectionHeading";
import { Skeleton } from "@/components/LoadingSkeleton";
import { SectionErrorBoundary } from "@/components/SectionErrorBoundary";
import { BADGE_ART, BADGE_ICONS, badgeName, type EarnedBadge } from "./badges";
import { useLoadAhead } from "@/hooks/useLoadAhead";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { BadgeHex } from "./BadgeHex";
import BadgeSheet from "./BadgeSheet";

/* The whole collection: the next badge, the streak figures and every
   badge with its progress. Fetched once your own profile has settled, so
   "See all" opens on the tap. */
const loadGrid = () =>
  import("./BadgeGrid").then((m) => ({ default: m.BadgeGrid }));
const BadgeGrid = lazyRetry(loadGrid);
const GRID_AHEAD = [loadGrid];

/**
 * A person's badges on their profile, above their medals: the two
 * together are the one shelf (Trim1 call 3(c), 11 November 2026).
 *
 * Badges had a tab of their own under Analytics, a screen about training
 * figures, while medals sat on the profile and the profile already showed
 * the newest four badges. Hist5b said the tab was an interim place and
 * that badges would move to the profile; this is that move.
 *
 * On anyone's profile it is the newest badges, as before. On your own,
 * "See all" opens the whole collection in place, the way the medals'
 * case opens: what is next, your streaks and each badge's progress, which
 * are yours alone and so are never drawn on someone else's profile.
 */
export default function BadgeShelf({
  badges,
  failed,
  ready,
  isOwn,
  open = false,
  onToggle,
  settled = true,
}: {
  /** The newest earned badges, already cut to the few a profile shows. */
  badges: readonly EarnedBadge[];
  /** The read of them failed. */
  failed: boolean;
  /** The read of them has answered. Until then an empty list says
   *  nothing, and "earn your first" is not said to someone with badges. */
  ready: boolean;
  isOwn: boolean;
  /** Your own profile only: the whole collection is open. */
  open?: boolean;
  onToggle?: (open: boolean) => void;
  /** What is drawn above the shelf has reached its final height. The
   *  page's week card changes height when its sessions arrive, and a
   *  scroll made before that lands the heading about 25 px off. */
  settled?: boolean;
}) {
  useLoadAhead(GRID_AHEAD, isOwn);
  const distanceUnit = useDistanceUnit();
  const showAll = isOwn && open;
  const [inspecting, setInspecting] = useState<EarnedBadge | null>(null);
  const ref = useRef<HTMLElement>(null);
  /* Arriving on the open collection (the streak sheet's "See your
     badges") brings it to the top: it sits
     under the profile's header and week. Once, when what is above it has
     settled. Opening it by hand moves nothing. */
  const arrivedOpen = useRef(showAll);
  const broughtUp = useRef(false);
  useEffect(() => {
    if (!arrivedOpen.current || broughtUp.current || !settled) return;
    broughtUp.current = true;
    // No behaviour: the stylesheet picks smooth, or instant under Reduce
    // Motion.
    ref.current?.scrollIntoView?.({ block: "start" });
  }, [settled]);

  // Someone else's profile with nothing earned: no section.
  if (!isOwn && badges.length === 0 && !failed) return null;

  return (
    <section
      ref={ref}
      className="space-y-2 scroll-mt-4"
      aria-labelledby="profile-badges"
    >
      <SectionHeading
        id="profile-badges"
        action={
          isOwn ? (
            <Button
              variant="ghost"
              size="sm"
              /* See all opens the rest in place, so it ends in a
                 chevron; Show fewer closes them and takes none. */
              className={cn(
                "-mr-2 min-h-[44px]",
                showAll ? "text-foreground" : "link-standalone"
              )}
              aria-expanded={showAll}
              onClick={() => onToggle?.(!showAll)}
            >
              {showAll ? "Show fewer" : "See all"}
            </Button>
          ) : undefined
        }
      >
        Badges
      </SectionHeading>

      {showAll ? (
        <SectionErrorBoundary sectionName="profile-badges">
          {/* The whole collection is shown to its owner only: others see the
              earned shelf. */}
          <p className="text-small text-muted-foreground">
            Others see only the badges you’ve earned.
          </p>
          <Suspense fallback={<Skeleton className="h-40 w-full rounded-2xl" />}>
            <BadgeGrid />
          </Suspense>
        </SectionErrorBoundary>
      ) : (
        <>
          {failed && (
            <p className="text-small text-muted-foreground">
              Couldn’t load badges.
            </p>
          )}
          {badges.length > 0 ? (
            <div className="@container">
              <ul
                className="grid grid-cols-4 @max-[20rem]:grid-cols-2 gap-2"
                aria-label="Recent badges"
              >
                {badges.map((badge) => (
                  <li key={badge.id} className="min-w-0">
                    {isOwn ? (
                      <Button
                        variant="ghost"
                        className="w-full h-auto flex-col items-center justify-start gap-1 px-1 py-1.5 font-normal"
                        onClick={() => {
                          haptic("light");
                          setInspecting(badge);
                        }}
                      >
                        <BadgeHex
                          Icon={BADGE_ICONS[badge.lucideIcon] ?? Trophy}
                          tier={badge.tier}
                          earned
                          size={56}
                          imageSrc={BADGE_ART[badge.id]}
                        />
                        <span className="text-xs text-muted-foreground text-center">
                          {badgeName(badge, distanceUnit)}
                        </span>
                      </Button>
                    ) : (
                      <div className="flex flex-col items-center gap-1">
                        <BadgeHex
                          Icon={BADGE_ICONS[badge.lucideIcon] ?? Trophy}
                          tier={badge.tier}
                          earned
                          size={56}
                          imageSrc={BADGE_ART[badge.id]}
                        />
                        <span className="text-xs text-muted-foreground text-center">
                          {badgeName(badge, distanceUnit)}
                        </span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            ready &&
            !failed && (
              <p className="text-small text-muted-foreground">
                Log a meal or a workout to earn your first.
              </p>
            )
          )}
        </>
      )}
      {isOwn && (
        <BadgeSheet badge={inspecting} onClose={() => setInspecting(null)} />
      )}
    </section>
  );
}
