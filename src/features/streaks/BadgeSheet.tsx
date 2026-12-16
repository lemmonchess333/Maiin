import { Trophy } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  BADGE_ART,
  BADGE_ICONS,
  badgeDescription,
  badgeName,
  type EarnedBadge,
} from "./badges";
import { BadgeHex } from "./BadgeHex";
import InteractiveMedalStage from "./InteractiveMedalStage";
import { formatEarnedDate } from "./medalDate";

const BADGE_STAGE_SIZE = 168;

/**
 * Earned badge inspection sheet opened from a person's BadgeShelf or BadgeGrid.
 * Renders the procedural 3D flippable metallic hex coin via InteractiveMedalStage
 * (with automatic TiltMedallion / static fallback under Reduce Motion or no WebGL).
 */
export default function BadgeSheet({
  badge,
  onClose,
}: {
  badge: EarnedBadge | null;
  onClose: () => void;
}) {
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  const reduce = useReducedMotion();
  const title = badge ? badgeName(badge, distanceUnit) : "Badge";

  return (
    <BottomSheet
      open={badge !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
    >
      {badge && (
        <div className="px-4 pt-4 pb-6 space-y-4 overflow-y-auto">
          <div className="flex justify-center" data-vaul-no-drag="">
            <InteractiveMedalStage
              enabled={!reduce}
              preload={!reduce}
              width={BADGE_STAGE_SIZE}
              height={BADGE_STAGE_SIZE}
              surface="surface"
              spec={{
                shape: "hex",
                tier: badge.tier,
                title,
                subtitle: badgeDescription(badge, liftUnit, distanceUnit),
                earnedLabel: formatEarnedDate(badge.earnedAt) ?? undefined,
                imageSrc: BADGE_ART[badge.id],
              }}
            >
              <BadgeHex
                Icon={BADGE_ICONS[badge.lucideIcon] ?? Trophy}
                tier={badge.tier}
                earned
                size={BADGE_STAGE_SIZE}
                imageSrc={BADGE_ART[badge.id]}
              />
            </InteractiveMedalStage>
          </div>
          <div className="text-center space-y-1 min-w-0">
            <p className="text-small font-semibold text-foreground">
              {badge.tier.charAt(0).toUpperCase() + badge.tier.slice(1)} badge
            </p>
            <p className="text-small text-muted-foreground text-pretty">
              {badgeDescription(badge, liftUnit, distanceUnit)}
            </p>
            {/* formatEarnedDate says "Earned 7 Dec 2026" itself: written
                after "Earned " here it read "Earned Earned 7 Dec 2026". */}
            {formatEarnedDate(badge.earnedAt) && (
              <p className="text-xs font-mono tabular-nums text-muted-foreground pt-1">
                {formatEarnedDate(badge.earnedAt)}
              </p>
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
