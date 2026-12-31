import { m, type Transition } from "framer-motion";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ArrowDown, ArrowUp, Equal } from "lucide-react";
import { LiftIcon, RestIcon, RunIcon } from "@/components/icons/TroposIcons";
import InlineNumerals from "@/components/ui/InlineNumerals";
import MetaLine from "@/components/ui/MetaLine";
import RunShapeBars from "@/components/home/RunShapeBars";
import { cardClasses } from "@/components/ui/cardClasses";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { usePhotoCover } from "@/hooks/usePhotoCover";
import { cn } from "@/lib/utils";
import type { HeroLine } from "@/lib/homeHero";
import { CARD_CUT, DAYLIGHT } from "@/lib/homePhotos";
import "@/styles/archivo-cover.css";

export type HeroSport = "lift" | "run" | "rest";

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
            ? RunIcon
            : sport === "rest"
              ? RestIcon
              : LiftIcon;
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
  oneLine = false,
}: {
  line: HeroLine;
  sport: HeroSport;
  onWash?: boolean;
  className?: string;
  /** A run's two facts on one line ("6 × 1K · 3 min easy between"). */
  oneLine?: boolean;
}) {
  if (oneLine)
    return (
      <p
        className={cn(
          "min-w-0 text-base font-medium leading-snug text-foreground",
          className
        )}
      >
        <InlineNumerals>{`${line.title} · ${line.detail}`}</InlineNumerals>
      </p>
    );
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

/** One fact. One with a figure stays whole ("about 45 min"); one as long as a
 *  heart rate zone may break after its first word ("Z5" over "166–184 bpm")
 *  where it is wider than its line, at the largest text on a small phone. It
 *  takes a line of its own first. */
function HeroFact({ fact }: { fact: string }) {
  if (!/\d/.test(fact))
    return (
      <span className="min-w-0">
        <InlineNumerals>{fact}</InlineNumerals>
      </span>
    );
  const space = fact.length < 14 ? -1 : fact.indexOf(" ");
  if (space < 0)
    return (
      <span className="whitespace-nowrap">
        <InlineNumerals>{fact}</InlineNumerals>
      </span>
    );
  return (
    <span className="min-w-0">
      <InlineNumerals>{fact.slice(0, space + 1)}</InlineNumerals>
      <span className="whitespace-nowrap">
        <InlineNumerals>{fact.slice(space + 1)}</InlineNumerals>
      </span>
    </span>
  );
}

/**
 * Hero metadata facts ("Back, biceps and more · about 45 min") where text
 * facts may wrap naturally while numeric facts stay whole, and a wrapped
 * item never starts its line with an orphan leading middle dot. Mirrors
 * MetaLine's clipped-gutter pattern while allowing item 0 to wrap across
 * lines at large Dynamic Type without clipping its left edge. Its gaps are
 * a hair tighter than MetaLine's: a push day's facts ("Chest, shoulders and
 * triceps · about 58 min") then keep to one line on a 390 px phone.
 */
export function HeroMeta({
  items,
  sport,
}: {
  items: string[];
  sport: HeroSport;
}) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span
        aria-hidden="true"
        className={cn(
          "size-[9px] shrink-0 rounded-full",
          sport === "run"
            ? "bg-running-strong"
            : sport === "lift"
              ? "bg-lifting-strong"
              : "bg-foreground/60"
        )}
      />
      <p className="min-w-0 overflow-hidden text-base font-semibold leading-snug text-foreground">
        <span className="-ml-[0.72em] flex flex-wrap items-baseline gap-y-0.5">
          {items.map((item, i) =>
            i === 0 ? (
              <span key={item} className="max-w-full pl-[0.72em]">
                <HeroFact fact={item} />
              </span>
            ) : (
              <span
                key={item}
                className="inline-flex max-w-full items-baseline"
              >
                <span
                  aria-hidden="true"
                  data-meta-separator=""
                  className="inline-block w-[0.72em] shrink-0 whitespace-normal text-center"
                >
                  {" · "}
                </span>
                <HeroFact fact={item} />
              </span>
            )
          )}
        </span>
      </p>
    </div>
  );
}

/** The longest pair of facts drawn on one line; a longer pair keeps two. */
const ONE_LINE = 42;
/** The longest name that leaves its line room for the bars beside it. */
const NAME_BESIDE_BARS = 9;

/** The title's size by its length, px at the standard text size: a short
 *  name fills the line, a long one takes two. */
function titleSize(title: string): number {
  if (title.length <= 7) return 58;
  if (title.length <= 9) return 50;
  if (title.length <= 14) return 44;
  return title.length <= 24 ? 36 : 30;
}

/** The title, in the display face. It grows with the text size to a third
 *  over, and its longest word always fits the line: a letter of the cut is
 *  about 0.76 em wide, and a W or an M a third of one more ("Women’s" ran
 *  2px past its line). */
export function HeroTitle({
  title: name,
  as: Tag = "h2",
  shared = false,
  oneLine = false,
}: {
  title: string;
  /** Kept on one line, sized to fill it: a name of two words over a face
   *  (a week's, on its review). */
  oneLine?: boolean;
  /** Something stands at the end of its line (`RunShapeBars`). */
  shared?: boolean;
  /** `h1` where the photograph's name is the page's own title (a Space). */
  as?: "h1" | "h2";
}) {
  /* A figure stays with its unit: a long run in miles broke after
     "12.4". */
  const title = name.replace(/(\d) (km|mi|kg|lbs)\b/g, "$1\u00a0$2");
  const size = oneLine
    ? 64
    : shared
      ? Math.min(titleSize(title), title.length > 7 ? 46 : 58)
      : titleSize(title);
  /* A day's letter stays with its name: at larger text "Push A" broke into
     "Push" and an "A" alone on the line under it. */
  const [, head = "", held = ""] = /^(.*?)(\S+ \S{1,2})$/.exec(title) ?? [];
  const words = oneLine
    ? [title]
    : held
      ? [...head.trim().split(" "), held]
      : title.split(" ");
  const longest = Math.max(
    ...words.map((w) => w.length + 0.3 * (w.match(/[mw]/gi)?.length ?? 0)),
    1
  );
  return (
    <Tag
      className={cn(
        "photo-hero__title mt-1.5 text-foreground",
        oneLine ? "whitespace-nowrap" : "text-balance"
      )}
      style={
        {
          "--title-size": `${size / 16}rem`,
          "--title-cap": `${Math.round(size * 1.35)}px`,
          "--title-fit": `${(100 / (longest * 0.76)).toFixed(2)}cqi`,
        } as CSSProperties
      }
    >
      {held ? (
        <>
          {head}
          <span className="whitespace-nowrap">{held}</span>
        </>
      ) : (
        title
      )}
    </Tag>
  );
}

/**
 * The hero's frame: a photograph from the top of the screen down to the
 * foot of the hero, behind the page's header, with the words on its dark
 * lower half (`.photo-hero`, styles/components.css). From 768 px it is a
 * card in its column. `card` makes it one at every width: Train's day card
 * (`SessionPhotoCard`), which stands under the week's days.
 *
 * With no `photo` it is the frame alone, which holds the hero's place
 * while the plan is read, so nothing under it moves when the session
 * lands. In the light theme that is a plain grey plate, as Train's is.
 *
 * In the light theme a photograph with a daylight partner (`DAYLIGHT`) gives
 * way to it, and everything on it turns dark with it: the words, the page's
 * header and the phone's clock (`usePhotoCover`). A recap's page keeps the
 * dark one, which its own header is shaded for (`.story-cap`).
 */
/** Train's day card draws a run and a lift from two places, so a tap from
 *  one to the other puts up a new card. This is the photograph the card
 *  before it left on screen, for the new one to come in over. */
let lastCardPhoto: string | null = null;
/** Past the tap that changed the day, so a card opened later starts clean. */
const KEEP_LAST_MS = 400;

export function PhotoHeroFrame({
  photo: chosen,
  sharedCrop,
  photoMotion,
  card = false,
  brief = false,
  short = false,
  story = false,
  preview,
  children,
  ...rest
}: {
  photo: string | null;
  /** One photograph and focal point in both themes, with each theme's ink. */
  sharedCrop?: string;
  /** Carry the chosen thumbnail into a session preview. */
  photoMotion?: { layoutId?: string; transition: Transition };
  card?: boolean;
  /** The card of a lift, whose exercises are listed under it. */
  brief?: boolean;
  /** The head of a page that is read under it (a Space), so its content
   *  starts on the first screen. */
  short?: boolean;
  /** The head of a recap's page (`RecapStory`): from the top of the screen,
   *  behind the story's own header, and as tall as what is under it
   *  leaves. */
  story?: boolean;
  preview?: ReactNode;
  children?: ReactNode;
} & Record<`data-${string}`, string | undefined>) {
  const dark = useIsDarkTheme();
  // If the daylight file isn't available offline, try the original once.
  // Its ink, header and clock must change together with the picture.
  const [failedDay, setFailedDay] = useState<string | null>(null);
  const day =
    chosen &&
    !sharedCrop &&
    chosen !== failedDay &&
    !dark &&
    !card &&
    !short &&
    !story
      ? (DAYLIGHT[chosen] ?? null)
      : null;
  const photo = day?.src ?? chosen;
  const bright = !!day || (!dark && !card && (!chosen || !!sharedCrop));
  const Picture = photoMotion?.layoutId ? m.img : "img";
  const ref = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<string | null>(null);
  /* A card whose day changes keeps the photograph it had under the new one
     until that has faded in: gone at once, it left a black card for a
     sixth of a second at every tap on the week. */
  const [under, setUnder] = useState<string | null>(() =>
    card && lastCardPhoto !== photo ? lastCardPhoto : null
  );
  const [drawn, setDrawn] = useState(photo);
  if (drawn !== photo) {
    setDrawn(photo);
    if (card) setUnder(shown);
  }
  useEffect(() => {
    if (!card || !shown) return;
    lastCardPhoto = shown;
    return () => {
      window.setTimeout(() => {
        if (lastCardPhoto === shown) lastCardPhoto = null;
      }, KEEP_LAST_MS);
    };
  }, [card, shown]);
  usePhotoCover(ref, words, card || story, bright);
  /** A lift's photograph on its short card, slid to its own cut. */
  const cut = (src: string): { className?: string; style?: CSSProperties } =>
    sharedCrop
      ? { style: { objectPosition: sharedCrop } }
      : day?.src === src
        ? { style: { objectPosition: day.at } }
        : brief && src in CARD_CUT
          ? {
              className: "photo-hero__cut",
              style: { "--card-cut": CARD_CUT[src] } as CSSProperties,
            }
          : {};
  return (
    <div
      ref={ref}
      className={cn(
        "photo-hero",
        card && "photo-hero--card",
        brief && "photo-hero--brief",
        short && "photo-hero--short",
        story && "photo-hero--story"
      )}
      data-daylight={bright ? "" : undefined}
      {...rest}
    >
      <div aria-hidden="true" className="photo-hero__photo">
        {photo && under && under !== photo && (
          <img
            key={`under-${under}`}
            src={under}
            {...cut(under)}
            alt=""
            draggable={false}
            data-shown=""
          />
        )}
        {photo && (
          <Picture
            key={photo}
            {...(photoMotion?.layoutId && photoMotion)}
            /* A picture the phone already holds is drawn at once; one still
               arriving fades in rather than painting down the screen. */
            ref={(img) => {
              if (img?.complete && img.naturalWidth > 0) setShown(photo);
            }}
            src={photo}
            {...cut(photo)}
            alt=""
            draggable={false}
            decoding="async"
            fetchPriority="high"
            width={1200}
            height={1680}
            data-shown={shown === photo ? "" : undefined}
            data-over={under && under !== photo ? "" : undefined}
            onAnimationEnd={() => setUnder(null)}
            onError={day ? () => setFailedDay(chosen) : undefined}
            onLoad={() => setShown(photo)}
          />
        )}
      </div>
      {preview}
      <div
        ref={words}
        className={cn(
          "photo-hero__words pointer-events-none @container",
          !bright && "dark on-photo"
        )}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Today's session as Home's hero, or, for the second session of a day with
 * two, as a compact card under it.
 *
 * The hero is a photograph of the day's kind of session (`homePhotos.ts`),
 * as large as the first screen allows, with the session on it (owner,
 * 22 December 2026): what it is and how long it takes, its name as the
 * screen's largest words, one line with a number and what it is compared
 * with, and the screen's one full-width filled button, which is neutral.
 * The page's h1 is for screen readers; the hero names the screen.
 *
 * `preview` is the area behind the words: a tap anywhere that is not the
 * action opens the session in Train to look it over. It is a sibling of
 * the content, not its parent, because a button cannot hold a button; the
 * content lets taps through, and only the action takes its own.
 */
export default function SessionHero({
  sport,
  variant = "hero",
  category,
  title,
  meta = [],
  description,
  photo = null,
  line,
  action,
  preview,
  repeats = null,
  kicker = "Also today",
}: {
  sport: HeroSport;
  /** `compact`: the second session of a day with two. */
  variant?: "hero" | "compact";
  /** The first half of a name the person gave the day ("Arms" of "Arms —
   *  Pump"), before the facts. */
  category?: string | null;
  title: string;
  /** Facts, joined by " · " ("Back and biceps", "about 26 min"). */
  meta?: string[];
  /** A sentence under the title, where the day has no facts to list, or
   *  under the facts on the compact card. */
  description?: string;
  /** The photograph behind the hero, or the compact card's small one. */
  photo?: string | null;
  line?: HeroLine | null;
  /** The action row: Start, Resume, or the day's status. */
  action?: ReactNode;
  preview?: {
    label: string;
    onOpen: () => void;
    /** The action has a button of its own for this (`HeroActions`), so the
     *  area behind the words is a larger target for a finger and nothing
     *  to a screen reader or a keyboard, which would meet it twice. */
    hasButton?: boolean;
  } | null;
  /** An interval run's repeats, drawn at the end of a short name's line. */
  repeats?: number | null;
  /** The compact card's first line: that it is the day's second session, or
   *  where one under way stands. */
  kicker?: string;
}) {
  const previewButton = preview && (
    <button
      type="button"
      onClick={preview.onOpen}
      aria-label={preview.label}
      aria-hidden={preview.hasButton || undefined}
      tabIndex={preview.hasButton ? -1 : undefined}
      className="absolute inset-0 z-0 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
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
        <div className="pointer-events-none relative z-10 flex flex-wrap items-center gap-x-3 gap-y-2 p-[10px]">
          {photo && (
            <img
              src={photo}
              alt=""
              draggable={false}
              decoding="async"
              width={52}
              height={52}
              className="size-[52px] shrink-0 rounded-lg bg-muted object-cover object-[50%_28%]"
            />
          )}
          <div className="min-w-[min(5.5em,100%)] flex-1">
            <p className={cn("text-xs font-semibold", STRONG[sport])}>
              {kicker}
            </p>
            <p className="text-base font-bold leading-snug text-foreground text-balance">
              <InlineNumerals>{title}</InlineNumerals>
            </p>
            <MetaLine size="xs" items={meta} />
            {description && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          {action}
        </div>
      </div>
    );
  }

  const facts = [
    ...(category ? [category] : []),
    ...(sport === "run" ? ["Run"] : []),
    ...meta,
  ];
  return (
    <PhotoHeroFrame
      photo={photo}
      preview={previewButton}
      data-hero=""
      data-hero-sport={sport}
    >
      <HeroMeta
        items={
          facts.length > 0 ? facts : [sport === "rest" ? "Today" : "Strength"]
        }
        sport={sport}
      />
      {repeats && title.length <= NAME_BESIDE_BARS ? (
        <div className="flex items-end justify-between gap-2.5">
          <HeroTitle title={title} shared />
          <RunShapeBars repeats={repeats} />
        </div>
      ) : (
        <HeroTitle title={title} />
      )}
      {description && (
        <p className="mt-2 text-base font-medium text-foreground/80">
          {description}
        </p>
      )}
      {line && (
        <HeroLineRow
          line={line}
          sport={sport}
          onWash
          oneLine={
            sport === "run" && line.title.length + line.detail.length < ONE_LINE
          }
          className="mt-2"
        />
      )}
      {action && <div className="mt-4">{action}</div>}
    </PhotoHeroFrame>
  );
}
