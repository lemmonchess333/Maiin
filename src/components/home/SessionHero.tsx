import { type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Dumbbell,
  Equal,
  Footprints,
} from "lucide-react";
import InlineNumerals from "@/components/ui/InlineNumerals";
import MetaLine from "@/components/ui/MetaLine";
import { cardClasses } from "@/components/ui/cardClasses";
import { cn } from "@/lib/utils";
import type { HeroLine, HeroWeek } from "@/lib/homeHero";
import { heroMotionCycles, type HeroMotionSheet } from "@/lib/heroMotion";
import type { CoverPhoto } from "@/lib/planPhotos";
import HeroMotion from "./HeroMotion";
import { SkeletonText } from "@/components/LoadingSkeleton";

export type HeroSport = "lift" | "run" | "rest";

/** The hero's picture: Tropos's own art, never a stand-in. */
export interface HeroPicture {
  src: string;
  /** The art's own class (the form drawings' light-theme edge). */
  className?: string;
  /** The drawing's size in its file, from its manifest. With it the
   *  picture's box has its shape before the file arrives; without it the
   *  week's box was nothing wide until then, and the words beside it
   *  gave way when the drawing came. */
  width?: number;
  height?: number;
  /** The same drawing moving, where it has a flipbook (`heroMotionFor`):
   *  it plays when Home opens, then rests on the still. */
  motion?: HeroMotionSheet | null;
}

const STRONG: Record<HeroSport, string> = {
  lift: "text-lifting-strong",
  run: "text-running-strong",
  rest: "text-lifting-strong",
};

/** The mark before the comparison: which way the number moved, or the
 *  sport. A small glyph in the line of words, in the sport's colour when
 *  the number went up. It was a ringed circle the size of a button beside
 *  the line, which read as something to tap and was the card's loudest
 *  shape after its title (DESIGN_GUIDE §14v, 6 December 2026). */
function LineMark({ line, sport }: { line: HeroLine; sport: HeroSport }) {
  const Icon =
    line.mark === "up"
      ? ArrowUp
      : line.mark === "down"
        ? ArrowDown
        : line.mark === "same"
          ? Equal
          : line.mark === "run"
            ? Footprints
            : sport === "rest"
              ? CalendarDays
              : Dumbbell;
  return (
    <Icon
      aria-hidden="true"
      data-hero-mark={line.mark ?? sport}
      className={cn(
        "mr-1.5 inline-block size-[1em] align-[-0.125em]",
        line.mark === "up" && STRONG[sport]
      )}
      strokeWidth={2.6}
    />
  );
}

/**
 * Today's session as Home's hero (DS4, DESIGN_GUIDE §14m), or, for the
 * second session of a day with two, as a compact card under it.
 *
 * The hero is the screen's largest thing and its largest words: the
 * session's name as the headline (the page's h1 is for screen readers;
 * the hero names the screen), its focus and minutes, the session's own
 * picture (at least a tenth of the screen), one line with a number and
 * what it is compared with, and the screen's one full-width filled
 * button, which is neutral. It stands open on the flat page rather than in
 * a card, so it is dressed differently from the cards under it, with no
 * light behind its picture (§14o): its depth is the headline's size and
 * the drawing's own contrast.
 *
 * `preview` is the area behind the content: a tap anywhere that is not
 * the action opens the session in Train to look it over. It is a sibling
 * of the content, not its parent, because a button cannot hold a button;
 * the content lets taps through, and only the action takes its own.
 */
/**
 * The hero's numbers line: its mark, then the figure and what it is
 * compared with. Exported so Train's session card draws the same line for
 * the same session (DS4 uniformity). `onWash` takes the comparison to the
 * foreground: on a sport-tinted card the muted grey misses AA, as
 * SessionCommandCard's own description notes.
 */
export function HeroLineRow({
  line,
  sport,
  onWash = false,
  className,
}: {
  line: HeroLine;
  sport: HeroSport;
  onWash?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-base font-bold leading-snug text-foreground">
        <InlineNumerals>{line.title}</InlineNumerals>
      </p>
      <p
        className={cn(
          "mt-0.5 text-sm",
          onWash ? "font-medium text-foreground" : "text-muted-foreground"
        )}
      >
        <LineMark line={line} sport={sport} />
        <InlineNumerals>{line.detail}</InlineNumerals>
      </p>
    </div>
  );
}

/**
 * Hero metadata facts ("Back, biceps and more · about 45 min") where text
 * facts may wrap naturally while numeric facts stay whole, and a wrapped
 * item never starts its line with an orphan leading middle dot. Mirrors
 * MetaLine's clipped-gutter pattern while allowing item 0 to wrap across
 * lines at large Dynamic Type without clipping its left edge.
 */
function HeroMeta({
  items,
  className,
}: {
  items: string[];
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <p
      className={cn(
        "overflow-hidden text-base font-medium leading-snug",
        className
      )}
    >
      <span className="-ml-[0.85em] flex flex-wrap items-baseline gap-y-0.5">
        {items.map((item, i) =>
          i === 0 ? (
            <span key={item} className="max-w-full pl-[0.85em]">
              <span
                className={/\d/.test(item) ? "whitespace-nowrap" : undefined}
              >
                <InlineNumerals>{item}</InlineNumerals>
              </span>
            </span>
          ) : (
            <span key={item} className="inline-flex max-w-full items-baseline">
              <span
                aria-hidden="true"
                data-meta-separator=""
                className="inline-block w-[0.85em] shrink-0 whitespace-pre text-center"
              >
                {" · "}
              </span>
              <span
                className={/\d/.test(item) ? "whitespace-nowrap" : "min-w-0"}
              >
                <InlineNumerals>{item}</InlineNumerals>
              </span>
            </span>
          )
        )}
      </span>
    </p>
  );
}

export default function SessionHero({
  sport,
  variant = "hero",
  category,
  title,
  meta = [],
  description,
  picture,
  coverPhoto = null,
  line,
  action,
  preview,
  week = null,
}: {
  sport: HeroSport;
  /** `compact`: the second session of a day with two. */
  variant?: "hero" | "compact";
  /** The first half of a name the person gave the day ("Arms" of "Arms —
   *  Pump"), above the title. */
  category?: string | null;
  title: string;
  /** Facts, joined by " · " ("Back and biceps", "about 26 min"). */
  meta?: string[];
  /** A sentence under the title, where the day has no facts to list. */
  description?: string;
  picture?: HeroPicture | null;
  /** Editorial session/plan photograph across the hero's top cover; when
   *  set on a session day (`!week`), `picture` steps down into the
   *  anatomical exercise/runner thumbnail beside `HeroLineRow`. */
  coverPhoto?: CoverPhoto | null;
  line?: HeroLine | null;
  /** The action row: Start, Resume, or the day's status. */
  action?: ReactNode;
  preview?: { label: string; onOpen: () => void } | null;
  /** On a day with no session, the week the hero leads with
   *  (`heroWeek`): the day's name steps down to a label over it, and the
   *  picture stands smaller beside it. */
  week?: HeroWeek | null;
}) {
  const hasPhotoCover = Boolean(coverPhoto && variant === "hero" && !week);
  const previewButton = preview && (
    <button
      type="button"
      onClick={preview.onOpen}
      aria-label={preview.label}
      className={cn(
        "absolute inset-0 z-0 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset",
        sport === "run"
          ? "motion-safe:active:bg-running/5"
          : "motion-safe:active:bg-lifting/5"
      )}
    />
  );

  if (variant === "compact") {
    return (
      <div
        className={cardClasses({
          size: "compact",
          tone: "flat",
          padded: false,
          className:
            "relative motion-safe:transition-transform has-[>button:active]:scale-[0.988]",
        })}
      >
        {previewButton}
        <div className="pointer-events-none relative z-10 flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
          <div className="min-w-[min(9em,100%)] flex-1">
            <p className={cn("text-xs font-semibold", STRONG[sport])}>
              Also today
            </p>
            <p className="text-base font-bold leading-snug text-foreground text-balance">
              <InlineNumerals>{title}</InlineNumerals>
            </p>
            <MetaLine size="xs" items={meta} />
          </div>
          {action}
        </div>
      </div>
    );
  }

  /* The picture's parts, for the session's right-side bleed box and the
     week's box. */
  const floor = <div aria-hidden="true" className="figure-floor" />;
  const isLandscapeMotion = Boolean(
    picture?.motion && picture.motion.frameWidth > picture.motion.frameHeight
  );
  const fitBoxMotion = isLandscapeMotion
    ? "w-full h-auto max-h-full"
    : "h-full w-auto max-w-full";
  const moving = (className?: string) =>
    picture?.motion && (
      <HeroMotion
        key={picture.motion.src}
        sheet={picture.motion}
        cycles={heroMotionCycles(picture.motion)}
        className={cn(picture.className, className)}
      />
    );
  const drawing = (className: string) =>
    picture && (
      <img
        src={picture.src}
        alt=""
        aria-hidden="true"
        draggable={false}
        decoding="async"
        width={picture.width}
        height={picture.height}
        className={cn(
          "relative w-auto max-w-full object-contain",
          picture.className,
          className
        )}
      />
    );
  const noun = week && (week.of ?? week.done) === 1 ? "session" : "sessions";

  if (hasPhotoCover && coverPhoto) {
    const hasLowerRow = Boolean(line || action);
    return (
      <div
        className="@container relative overflow-hidden rounded-2xl bg-card surface-flat has-[>button:focus-visible]:ring-2 has-[>button:focus-visible]:ring-primary"
        data-hero=""
      >
        {previewButton}
        <div className="pointer-events-none relative z-10">
          <div className="relative isolate flex min-h-[164px] @max-[20em]:min-h-[136px] flex-col justify-end px-4 pb-3.5 pt-8 text-stage-foreground">
            <img
              src={coverPhoto.src}
              alt=""
              aria-hidden="true"
              decoding="async"
              draggable={false}
              className="absolute inset-0 -z-10 size-full object-cover"
              style={{ objectPosition: coverPhoto.focus ?? "center" }}
            />
            <span aria-hidden="true" className="photo-hero-scrim -z-10" />
            <p className="inline-flex items-center gap-1.5 text-sm font-bold text-stage-foreground/90">
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 rounded-full",
                  sport === "run" ? "bg-running" : "bg-lifting"
                )}
              />
              <InlineNumerals>
                {category || (sport === "run" ? "Run session" : "Strength")}
              </InlineNumerals>
            </p>
            <h2 className="mt-1 text-hero font-extrabold leading-[1.05] tracking-tight text-stage-foreground text-balance">
              <InlineNumerals>{title}</InlineNumerals>
            </h2>
            <HeroMeta
              items={meta}
              className="mt-1.5 text-stage-foreground/85"
            />
            {description && (
              <p className="mt-1.5 text-base font-medium text-stage-foreground/85">
                {description}
              </p>
            )}
          </div>
          {hasLowerRow && (
            <div className="space-y-3 p-3.5">
              {line && (
                <div className="flex items-center gap-3">
                  {picture && (
                    <div
                      className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden @max-[14em]:hidden"
                      data-hero-figure
                    >
                      {moving(fitBoxMotion) || drawing("h-auto max-h-16")}
                    </div>
                  )}
                  <HeroLineRow
                    line={line}
                    sport={sport}
                    className="min-w-0 flex-1"
                  />
                </div>
              )}
              {action && <div>{action}</div>}
            </div>
          )}
        </div>
      </div>
    );
  }

  const heroSurfaceClass =
    sport === "run"
      ? "session-bleed-card session-bleed-card--run"
      : sport === "lift"
        ? "session-bleed-card session-bleed-card--lift"
        : "bg-card surface-flat";

  return (
    <div
      className={cn(
        "@container relative overflow-hidden rounded-2xl p-4 motion-safe:transition-transform has-[>button:active]:scale-[0.988] has-[>button:focus-visible]:ring-2 has-[>button:focus-visible]:ring-primary",
        heroSurfaceClass
      )}
      data-hero=""
      data-hero-bleed={sport === "rest" ? undefined : sport}
      data-hero-week={week ? "" : undefined}
    >
      {previewButton}
      <div className="pointer-events-none relative z-10">
        {week ? (
          /* The week at the left, the day's picture smaller at its right,
             their feet on one line. Under 14em of hero (double text on a
             small phone) the picture goes and the week has the width. */
          <div className="flex items-end gap-3">
            <div className="min-w-0 flex-1">
              <h2 className={cn("text-sm font-bold", STRONG[sport])}>
                <InlineNumerals>{title}</InlineNumerals>
              </h2>
              {/* The count and its words read as one line to a screen
                  reader ("2 of 5 sessions this week"); the space between
                  the two blocks is for it. */}
              <div data-hero-week-line="">
                {week.counted ? (
                  <p className="mt-2 flex flex-wrap items-baseline gap-x-2 leading-none">
                    <span className="text-display font-extrabold font-figure tabular-nums text-foreground">
                      {week.done}
                    </span>
                    {week.of !== null && (
                      <>
                        {" "}
                        <span className="text-h3 font-semibold text-muted-foreground">
                          of
                        </span>{" "}
                        <span className="text-display font-extrabold font-figure tabular-nums text-foreground">
                          {week.of}
                        </span>
                      </>
                    )}
                  </p>
                ) : (
                  /* The count's own line, held while the sessions are
                     read: a zero would say none were done (§10a). It is
                     the count's line in the count's type, so it is the
                     same height: a block an em tall was 4px short of it,
                     and the hero grew when the count landed. */
                  <p
                    aria-hidden="true"
                    className="mt-2 flex flex-wrap items-baseline gap-x-2 leading-none"
                  >
                    <SkeletonText
                      className="rounded-lg text-display font-extrabold font-figure tabular-nums"
                      data-hero-week-pending=""
                    >
                      00
                    </SkeletonText>
                  </p>
                )}{" "}
                <p className="mt-1.5 text-base font-medium text-muted-foreground">
                  {noun} this week
                  {week.counted && week.extra && week.extra > 0 ? (
                    <>
                      {" · "}
                      <span className="font-mono tabular-nums">
                        +{week.extra}
                      </span>{" "}
                      extra
                    </>
                  ) : null}
                </p>
              </div>
              {week.next && (
                <p
                  className="mt-3 text-base font-semibold text-foreground"
                  data-hero-week-next=""
                >
                  <InlineNumerals>{week.next}</InlineNumerals>
                </p>
              )}
              {description && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {description}
                </p>
              )}
            </div>
            {picture && (
              /* The box takes its width from the drawing, so the flipbook
                 must not be held to a percentage of that width: a box
                 sized by an aspect ratio under `max-width: 100%` is 0px
                 wide to Safari's engine when its box measures it, and on
                 iPhone the runner drew nothing (the sign-in lifter's bug,
                 DS9 STATUS). Without the cap it is the frame at the box's
                 height; under 14em the box goes, so nothing overflows. */
              <div
                className="relative flex h-[176px] shrink-0 items-end justify-center @max-[20em]:h-[136px] @max-[14em]:hidden"
                data-hero-figure-box=""
              >
                {floor}
                {moving("max-w-none bleed-figure-shadow") ||
                  drawing("h-full bleed-figure-shadow")}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              {(category || sport !== "rest") && (
                <p
                  className={cn(
                    "inline-flex items-center gap-1.5 text-xs font-bold",
                    STRONG[sport]
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      sport === "run" ? "bg-running" : "bg-lifting"
                    )}
                  />
                  <InlineNumerals>
                    {category || (sport === "run" ? "Run session" : "Strength")}
                  </InlineNumerals>
                </p>
              )}
              <h2
                className={cn(
                  "text-hero font-extrabold leading-[1.05] tracking-tight text-foreground text-balance",
                  (category || sport !== "rest") && "mt-1"
                )}
              >
                <InlineNumerals>{title}</InlineNumerals>
              </h2>
              <HeroMeta items={meta} className="mt-1.5 text-muted-foreground" />
              {description && (
                <p className="mt-1.5 text-base font-medium text-muted-foreground">
                  {description}
                </p>
              )}
            </div>
            {picture && (
              <div
                className={cn(
                  "relative -mr-1 flex shrink-0 items-center justify-center @max-[14em]:hidden",
                  sport === "lift"
                    ? "h-[144px] w-[140px] overflow-hidden @max-[20em]:h-[112px] @max-[20em]:w-[108px]"
                    : "h-[152px] @max-[20em]:h-[116px]"
                )}
                data-hero-figure=""
              >
                {floor}
                {moving(
                  cn(
                    "bleed-figure-shadow",
                    sport === "lift" ? fitBoxMotion : "max-w-none"
                  )
                ) ||
                  drawing(
                    cn(
                      "max-h-full bleed-figure-shadow",
                      sport === "lift" ? "h-auto max-w-full" : "h-full"
                    )
                  )}
              </div>
            )}
          </div>
        )}
        {line && (
          <HeroLineRow
            line={line}
            sport={sport}
            className="mt-3 border-t border-border/60 pt-3"
          />
        )}
        {action && <div className={line ? "mt-3.5" : "mt-4"}>{action}</div>}
      </div>
    </div>
  );
}
