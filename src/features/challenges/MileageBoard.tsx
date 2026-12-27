import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { animate, m, useMotionValue, useTransform } from "framer-motion";
import {
  Check,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Clock,
  LockKeyhole,
} from "lucide-react";
import { Link, useInRouterContext } from "react-router-dom";
import { HeroTitle } from "@/components/home/SessionHero";
import { BottomSheet, SheetDisc } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { buttonClasses, optionTile } from "@/components/ui/buttonClasses";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { distanceToMetres, type DistanceUnit } from "@/lib/distanceUnits";
import { distanceBelowGoalLabel, nearDistanceLabel } from "@/lib/runLabels";
import { EASE_OUT, EASE_OUT_CSS } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { formatChallengeValue } from "./challengeFormat";
import {
  MEDAL_TIER_LABEL,
  MEDAL_TIER_RANK,
  medalFace,
  type MedalTier,
  type Medal,
} from "./medals";
import MedalArt from "./MedalArt";
import { TIER_COLORS, type ChallengeParticipant } from "./useChallenges";

const TIERS: readonly MedalTier[] = ["bronze", "silver", "gold"];
// Vaul supplies the shared drawer curve. The medal inspection is a
// slower entrance with a shorter way back, including its dim.
const SHEET_MOTION =
  "motion-safe:data-[state=open]:[animation-duration:450ms]! motion-safe:data-[state=closed]:[animation-duration:310ms]! motion-reduce:animate-none!";
const RUN_HISTORY = "/history?view=running";

type SetProps = {
  medals: Record<MedalTier, Medal>;
  unit: DistanceUnit;
  progress?: ChallengeParticipant;
};

function distance(km: number, unit: DistanceUnit) {
  return formatChallengeValue("total_km", km, undefined, unit);
}

// Do not round the runner up to the target just before a threshold.
function progressDistance(km: number, { unit, medals }: SetProps) {
  const shown = distance(km, unit);
  const next = TIERS.find((t) => medals[t].goal > km);
  return next && shown === distance(medals[next].goal, unit)
    ? distanceBelowGoalLabel(
        distanceToMetres(km, "km"),
        distanceToMetres(medals[next].goal, "km"),
        unit
      )
    : shown;
}

// A few metres short is still short, even when a tenth rounds to zero.
function remaining(km: number, unit: DistanceUnit) {
  const metres = distanceToMetres(km, "km");
  return metres >= distanceToMetres(0.1, unit)
    ? distance(km, unit)
    : nearDistanceLabel(metres, unit, "", 1);
}

function statusLine(
  { medals, progress, unit }: SetProps,
  selected?: MedalTier
) {
  const total = progress?.currentValue ?? 0;
  const held = progress?.tierAchieved;
  const next = TIERS[held ? MEDAL_TIER_RANK[held] : 0];
  const target = selected ?? next;
  if (!target) return "Set complete";
  const left = medals[target].goal - total;
  if (left <= 0) return "Awaiting confirmation";
  return `${remaining(left, unit)} to ${selected ? "go" : target}`;
}

/** A mounted board moves only between confirmed totals from the same
 * membership. Its first frame, corrections and reduced motion are final.
 * The face turns at the threshold, never because someone previewed a tier. */
function useMileageProgress({ medals, progress }: SetProps) {
  const total = progress?.currentValue ?? 0;
  const held = progress?.tierAchieved ?? null;
  const goal = held ? medals[held].goal : 0;
  const reduced = useReducedMotion();
  const value = useMotionValue(total);
  const [award, setAward] = useState({ from: held, to: held });
  if (award.to !== held) setAward({ from: award.to, to: held });

  // Subscribe only to the crossing. Framer updates the figure and bar
  // every frame without re-rendering the sheet or the artwork.
  const subscribe = useCallback(
    (notify: () => void) => value.on("change", notify),
    [value]
  );
  const waiting = useSyncExternalStore(
    subscribe,
    () => !reduced && value.get() < Math.min(goal, total),
    () => false
  );

  useEffect(() => {
    if (reduced || total <= value.get()) {
      value.jump(total);
      return;
    }
    const controls = animate(value, total, { duration: 1.27, ease: EASE_OUT });
    return () => controls.stop();
  }, [reduced, total, value]);

  return { value, tier: waiting ? award.from : held };
}

/** The live edition and its inspection sheet are separate: browsing a
 * higher tier never replaces the one on the board. */
export default function MileageBoard(props: SetProps & { timeLeft: string }) {
  const { medals, unit, progress, timeLeft } = props;
  const [open, setOpen] = useState(false);
  const inRouter = useInRouterContext();
  const { value, tier } = useMileageProgress(props);
  const total = progress?.currentValue ?? 0;
  const held = progress?.tierAchieved;
  const face = medalFace(medals[tier ?? "bronze"], undefined, unit);
  const figure = useTransform(
    value,
    (km) => progressDistance(km, props).split(" ")[0]
  );
  const x = useTransform(
    value,
    (km) => `${Math.min(km / medals.gold.goal, 1) * 100 - 100}%`
  );
  const label = tier ? `${MEDAL_TIER_LABEL[tier]} won` : "Bronze preview";

  return (
    <>
      <div className="flex items-center gap-3 @max-[17em]:flex-col">
        <div className="@container min-w-0 flex-1 @max-[17em]:w-full">
          <div className="flex flex-wrap items-center gap-x-2">
            {timeLeft && (
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <Clock className="size-4 shrink-0" aria-hidden />
                {timeLeft}
              </span>
            )}
            <SheetDisc
              label="How to earn medals"
              icon={CircleHelp}
              onClick={() => setOpen(true)}
            />
          </div>
          <HeroTitle title={medals.bronze.name} />
        </div>
        <Button
          variant="ghost"
          className="shrink-0 rounded-2xl p-0 hover:bg-transparent"
          aria-haspopup="dialog"
          aria-label={`View medals, ${label}, ${face.figure} ${face.unit}, ${face.edition}`}
          onClick={() => setOpen(true)}
        >
          <MedalArt {...face} variant="compact" size={117} turn={!!tier} />
        </Button>
      </div>
      {progress ? (
        <div className="space-y-3 rounded-2xl bg-card p-4 surface-flat">
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <p
              data-challenge-figure=""
              className="flex flex-wrap items-baseline gap-x-1.5 text-display font-extrabold font-figure text-foreground"
            >
              <m.span>{figure}</m.span>{" "}
              <span className="font-sans text-xl font-semibold text-muted-foreground">
                {unit}
              </span>
            </p>
            {inRouter && (
              <Link
                to={RUN_HISTORY}
                className="inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-foreground"
              >
                Run history <ChevronRight aria-hidden className="size-4" />
              </Link>
            )}
          </div>
          <div
            className="relative"
            role="progressbar"
            aria-label="Distance to gold"
            aria-valuenow={Math.min(total, medals.gold.goal)}
            aria-valuemax={medals.gold.goal}
            aria-valuetext={`${progressDistance(total, props)} of ${distance(medals.gold.goal, unit)}`}
          >
            <div className="h-2 rounded-full track-cut dark:bg-muted dark:shadow-none overflow-hidden">
              <m.div
                className="h-full w-full rounded-full bg-running progress-fill-sheen"
                style={{ x }}
              />
            </div>
            {TIERS.slice(0, 2).map((t) => (
              <div
                key={t}
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
                style={{
                  left: `${(medals[t].goal / medals.gold.goal) * 100}%`,
                }}
              >
                <div
                  className="h-4 w-2 rounded-full border-2 border-card bg-foreground"
                  style={
                    tier && MEDAL_TIER_RANK[tier] >= MEDAL_TIER_RANK[t]
                      ? { backgroundColor: TIER_COLORS[t] }
                      : undefined
                  }
                />
                <span className="sr-only">
                  {distance(medals[t].goal, unit)}
                </span>
              </div>
            ))}
          </div>
          <div
            className="flex flex-wrap items-baseline justify-between gap-x-2"
            role="status"
          >
            <span className="text-base font-semibold">
              {held ? `${MEDAL_TIER_LABEL[held]} won` : "First medal"}
            </span>
            <span className="text-sm text-muted-foreground">
              {statusLine(props)}
            </span>
          </div>
        </div>
      ) : (
        <p className="text-base text-foreground">
          Run {distance(medals.bronze.goal, unit)} this month to earn bronze.
        </p>
      )}
      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title={medals.bronze.name}
        maxHeight="max-h-[94dvh]"
        className={SHEET_MOTION}
        overlayClassName={SHEET_MOTION}
      >
        <MileageSet {...props} />
      </BottomSheet>
    </>
  );
}

function MileageSet(props: SetProps) {
  const { medals, unit, progress } = props;
  const held = progress?.tierAchieved;
  const total = progress?.currentValue ?? 0;
  const [tier, setTier] = useState<MedalTier>(held ?? "bronze");
  const [direction, setDirection] = useState(1);
  const reduced = useReducedMotion();
  const inRouter = useInRouterContext();
  const art = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reduced || !art.current?.animate) return;
    const reveal = art.current.animate(
      [
        { transform: `translateX(${direction * 18}px)`, opacity: 0.1 },
        { transform: "translateX(0)", opacity: 1 },
      ],
      { duration: 320, easing: EASE_OUT_CSS }
    );
    return () => reveal.cancel();
  }, [reduced, tier, direction]);
  const earned = held && MEDAL_TIER_RANK[tier] <= MEDAL_TIER_RANK[held];
  const label = MEDAL_TIER_LABEL[tier];
  const face = medalFace(medals[tier], undefined, unit);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const tierButtons = useRef<
    Partial<Record<MedalTier, HTMLButtonElement | null>>
  >({});
  const moveTo = (next: MedalTier | undefined, focus = false) => {
    if (!next || tier === next) return;
    setDirection(Math.sign(MEDAL_TIER_RANK[next] - MEDAL_TIER_RANK[tier]));
    setTier(next);
    if (focus) tierButtons.current[next]?.focus();
  };
  const move = (delta: number, focus = false) =>
    moveTo(TIERS[TIERS.indexOf(tier) + delta], focus);
  const onArrow = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.defaultPrevented
    )
      return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      move(event.key === "ArrowLeft" ? -1 : 1, true);
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onArrow(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  const info = earned
    ? `${progressDistance(total, props)} this month · ${statusLine(props)}`
    : progress
      ? `${statusLine(props, tier)} · ${distance(medals[tier].goal, unit)} this month`
      : `Run ${distance(medals[tier].goal, unit)} this month to earn ${tier}.`;
  return (
    <div className="@container min-h-0 overflow-y-auto px-4 pb-4 text-center space-y-5">
      <div
        className="flex justify-center touch-pan-y"
        data-vaul-no-drag=""
        onTouchStart={(event) => {
          const first = event.touches[0];
          touch.current =
            event.touches.length === 1
              ? { x: first.clientX, y: first.clientY }
              : null;
        }}
        onTouchCancel={() => {
          touch.current = null;
        }}
        onTouchEnd={(event) => {
          const start = touch.current;
          touch.current = null;
          if (!start) return;
          const end = event.changedTouches[0];
          const dx = end.clientX - start.x;
          if (
            Math.abs(dx) >= 36 &&
            Math.abs(dx) > Math.abs(end.clientY - start.y)
          )
            move(dx < 0 ? 1 : -1);
        }}
      >
        <div
          ref={art}
          role="img"
          aria-label={`${label} medal, ${face.figure} ${face.unit}, ${face.edition}`}
        >
          <MedalArt
            {...face}
            size={240}
            variant="full"
            className="max-w-[28dvh]"
          />
        </div>
      </div>
      <div className="space-y-2" role="status">
        <h3 className="photo-hero__title text-foreground [--title-size:2rem] [--title-cap:42px] [--title-fit:10cqi]">
          {label} {earned ? "earned" : "medal"}
        </h3>
        <p className="text-sm text-muted-foreground text-balance">{info}</p>
      </div>
      <div
        role="group"
        aria-label="Medal previews"
        className="grid grid-cols-3 gap-2 py-0.5 @max-[16em]:grid-cols-1"
      >
        {TIERS.map((t) => {
          const current = held === t;
          const reached = held && MEDAL_TIER_RANK[t] <= MEDAL_TIER_RANK[held];
          const Icon = current ? CircleCheck : reached ? Check : LockKeyhole;
          const amount = distance(medals[t].goal, unit);
          return (
            <Button
              key={t}
              variant="ghost"
              ref={(element) => {
                tierButtons.current[t] = element;
              }}
              aria-pressed={t === tier}
              aria-label={`${MEDAL_TIER_LABEL[t]}, ${amount}, ${current ? "current medal" : reached ? "earned" : "locked"}`}
              className={cn(
                "min-w-0 flex-col rounded-2xl px-1 py-3 gap-1 @max-[16em]:flex-row @max-[16em]:justify-start @max-[16em]:gap-2 @max-[16em]:px-3",
                optionTile(t === tier, "sheet"),
                t === tier && "border-foreground ring-foreground bg-muted"
              )}
              onClick={() => moveTo(t)}
            >
              <MedalArt
                {...medalFace(medals[t], undefined, unit)}
                variant="compact"
                size={52}
                className="shrink-0"
              />
              <span className="text-sm font-semibold">
                {MEDAL_TIER_LABEL[t]}
              </span>
              <span className="inline-flex flex-wrap items-center justify-center gap-1 text-xs text-muted-foreground">
                <Icon className="size-3.5 shrink-0" aria-hidden />
                {amount}
              </span>
            </Button>
          );
        })}
      </div>
      {inRouter && progress && (
        <Link
          className={buttonClasses({
            variant: "neutral",
            size: "lg",
            fullWidth: true,
          })}
          to={RUN_HISTORY}
        >
          View run history
        </Link>
      )}
    </div>
  );
}
