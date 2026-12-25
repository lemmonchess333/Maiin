import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useState } from "react";
import SectionLabel from "@/components/ui/SectionLabel";
import SectionHeading from "@/components/ui/SectionHeading";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { m } from "framer-motion";
import { useStreaks } from "./useStreaks";
import {
  BADGE_ART,
  BADGE_ICONS,
  CATEGORY_LABELS,
  TIER_COLORS,
  badgeDescription,
  badgeName,
  type BadgeDef,
  type EarnedBadge,
} from "./badges";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { BadgeHex } from "./BadgeHex";
import BadgeSheet from "./BadgeSheet";
import { ProgressRing } from "./BadgeProgressRing";
import { badgeProgress, nearestBadge } from "./badgeProgress";
import { Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/LoadingSkeleton";

const SUMMARY_LABELS = ["Current streak", "Longest streak", "Badges earned"];

/** The page's shape while the streams arrive: a zero here would be a
 *  claim about the person, not a placeholder. */
function BadgeGridSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-3 text-center">
        {SUMMARY_LABELS.map((label) => (
          <div
            key={label}
            className="p-3 rounded-xl bg-card border border-border/50 surface-flat dark:border-transparent"
          >
            <Skeleton className="mx-auto h-9 w-10" />
            <p className="text-xs text-muted-foreground mt-1">{label}</p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" stagger={i % 5} />
        ))}
      </div>
    </div>
  );
}

/** Thin tier-tinted progress track + "X / Y" label, for in-progress badges. */
function ProgressBar({
  pct,
  label,
  color,
}: {
  pct: number;
  label: string;
  color: string;
}) {
  return (
    <div className="mt-1 space-y-1">
      <div
        className="h-1 rounded-full overflow-hidden"
        style={{ background: `${color}1f` }}
      >
        <div
          className="h-full rounded-full motion-safe:transition-[width] motion-safe:duration-slow"
          style={{ width: `${Math.round(pct * 100)}%`, background: color }}
        />
      </div>
      {/* Tier metal stays on the BAR; the label is muted. A raw metal hex
          can never be light-mode text — gold #FFD700 measures 1.39:1 on
          the white card, silver 1.82:1 (2026-08-22 frame sweep). */}
      <p className="text-caption font-mono tabular-nums text-muted-foreground">
        {label}
      </p>
    </div>
  );
}

export function BadgeGrid() {
  const reduce = useReducedMotion();
  const {
    currentStreak,
    longestStreak,
    allBadges,
    earnedBadges,
    badgeProgressCtx,
    loading,
    loadFailed,
    retryLoad,
  } = useStreaks();
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  const [inspecting, setInspecting] = useState<EarnedBadge | null>(null);

  // A failed read leaves streak 0 and every badge locked, which is not
  // this person's record.
  if (loadFailed) {
    return (
      <ErrorState
        title="Couldn’t load your badges"
        description="Check your connection and try again."
        retry={{ onClick: retryLoad }}
      />
    );
  }
  if (loading) return <BadgeGridSkeleton />;

  const categories = Object.keys(CATEGORY_LABELS) as BadgeDef["category"][];

  // The single nearest in-progress badge — the goal-gradient nudge.
  const next = nearestBadge(
    allBadges.map((b) => ({ id: b.id, earnedAt: b.earnedAt, def: b })),
    badgeProgressCtx
  );
  const nextColor = next ? TIER_COLORS[next.def.tier] : "";
  const nextIconKey = next?.def.lucideIcon ?? "Trophy";

  return (
    <div className="space-y-6">
      {/* Next badge — surfaced so there's always a near goal to chase. */}
      {next && (
        <m.div
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative flex items-center gap-4 p-4 rounded-2xl bg-card border border-border/50 overflow-hidden surface-flat dark:border-transparent"
        >
          <div className="relative shrink-0" style={{ width: 96, height: 96 }}>
            <ProgressRing pct={next.progress.pct} color={nextColor} />
            <div className="absolute inset-0 flex items-center justify-center">
              <BadgeHex
                Icon={BADGE_ICONS[nextIconKey] ?? Trophy}
                tier={next.def.tier}
                earned={false}
                size={60}
                imageSrc={BADGE_ART[next.def.id]}
              />
            </div>
          </div>
          <div className="min-w-0">
            {/* Muted, not the tier metal (silver eyebrow = 1.82:1 on
                white); the hex tile beside carries the tier. */}
            <SectionLabel>Next badge</SectionLabel>
            <p className="text-base font-bold text-foreground leading-tight">
              {badgeName(next.def, distanceUnit)}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {badgeDescription(next.def, liftUnit, distanceUnit)}
            </p>
            <ProgressBar
              pct={next.progress.pct}
              label={next.progress.label}
              color={nextColor}
            />
          </div>
        </m.div>
      )}

      {/* Streak summary. */}
      <div className="@container">
        <div className="grid grid-cols-3 @max-[16rem]:grid-cols-1 gap-3 text-center">
          <div className="p-3 rounded-xl bg-card border border-border/50 surface-flat dark:border-transparent">
            {/* Gold is for bests only (DS10 call 4): the longest streak is
                the record, so it is gold, and the current one is the text
                colour. */}
            <p className="text-3xl font-extrabold font-figure tabular-nums text-foreground">
              {currentStreak}
            </p>
            <p className="text-xs text-muted-foreground mt-1">Current streak</p>
          </div>
          <div className="p-3 rounded-xl bg-card border border-border/50 surface-flat dark:border-transparent">
            <p className="text-3xl font-extrabold font-figure tabular-nums text-achievement-strong">
              {Number.isFinite(longestStreak) ? longestStreak : 0}
            </p>
            <p className="text-xs text-muted-foreground mt-1">Longest streak</p>
          </div>
          <div className="p-3 rounded-xl bg-card border border-border/50 surface-flat dark:border-transparent">
            <p className="text-3xl font-extrabold font-figure tabular-nums text-foreground">
              {earnedBadges.length}
            </p>
            <p className="text-xs text-muted-foreground mt-1">Badges earned</p>
          </div>
        </div>
      </div>

      {/* Badges by category. */}
      {categories.map((cat) => {
        const badges = allBadges.filter((b) => b.category === cat);
        if (badges.length === 0) return null;

        return (
          <div key={cat} className="@container space-y-2">
            <SectionHeading>{CATEGORY_LABELS[cat]}</SectionHeading>
            <div
              className="grid grid-cols-3 @max-[20rem]:grid-cols-2 gap-2"
              style={{ perspective: "800px" }}
            >
              {badges.map((badge, i) => {
                const tierColor = TIER_COLORS[badge.tier];
                const earned = !!badge.earnedAt;
                const Icon = BADGE_ICONS[badge.lucideIcon] ?? Trophy;
                // In-progress (locked + started) → show a bar instead of the
                // static description. Earned → date. Locked-no-progress →
                // description (milestone; earns server-side later).
                const progress = earned
                  ? null
                  : badgeProgress(badge, badgeProgressCtx);

                const cardBody = (
                  <>
                    <div className="flex items-center justify-center py-1 mb-2">
                      <BadgeHex
                        Icon={Icon}
                        tier={badge.tier}
                        earned={earned}
                        size={64}
                        imageSrc={BADGE_ART[badge.id]}
                      />
                    </div>

                    <p
                      className={cn(
                        "text-xs font-semibold leading-tight flex-1",
                        earned ? "text-foreground" : "text-muted-foreground"
                      )}
                    >
                      {badgeName(badge, distanceUnit)}
                    </p>
                    {earned ? (
                      // Muted, not the tier metal — bronze was 3.14:1 as
                      // an 11px date on white; the badge art carries tier.
                      <p className="text-caption font-mono tabular-nums mt-1 text-muted-foreground">
                        {/* en-GB + explicit options. This was the only
                            rendered date in the app passing NEITHER, so it
                            took the device locale and printed all-numeric
                            (8/22/2026 on a US device) beside sibling
                            surfaces reading "21 Aug 2026". */}
                        {new Date(badge.earnedAt!).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                    ) : progress && progress.pct > 0 && progress.pct < 1 ? (
                      <ProgressBar
                        pct={progress.pct}
                        label={progress.label}
                        color={tierColor}
                      />
                    ) : progress && progress.pct >= 1 ? (
                      <p className="text-micro text-muted-foreground mt-1 leading-snug">
                        Unlocks on next sync
                      </p>
                    ) : (
                      <p className="text-micro text-muted-foreground mt-1 leading-snug line-clamp-3">
                        {badgeDescription(badge, liftUnit, distanceUnit)}
                      </p>
                    )}
                  </>
                );

                return (
                  <m.div
                    key={badge.id}
                    /* The grid arrives together: a 40 ms step per badge,
                       restarting in each category, trickled thirty tiles
                       in over ~0.7 s on every visit, and the fades still
                       played under Reduce Motion. The first three lead
                       by a step; the rest land with them. */
                    initial={reduce ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      reduce
                        ? { duration: 0 }
                        : {
                            duration: DURATION_BASE,
                            ease: EASE_OUT,
                            delay: Math.min(i, 2) * 0.03,
                          }
                    }
                    whileHover={
                      reduce
                        ? undefined
                        : earned
                          ? { rotateY: 6, rotateX: -4, scale: 1.04, y: -2 }
                          : { scale: 1.02 }
                    }
                    className={cn(
                      "relative rounded-xl bg-card border border-border/50 text-center flex flex-col surface-flat dark:border-transparent",
                      !earned && "p-3"
                    )}
                    style={{ transformStyle: "preserve-3d" }}
                  >
                    {earned ? (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          haptic("light");
                          setInspecting({
                            ...badge,
                            earnedAt: badge.earnedAt!,
                          });
                        }}
                        className="h-full w-full flex-col items-stretch justify-start rounded-xl p-3 text-center font-normal"
                      >
                        {cardBody}
                      </Button>
                    ) : (
                      cardBody
                    )}
                  </m.div>
                );
              })}
            </div>
          </div>
        );
      })}
      <BadgeSheet badge={inspecting} onClose={() => setInspecting(null)} />
    </div>
  );
}
