import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, X } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
import { isCovered } from "@/lib/focusPlace";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

// One pending trip to a session. Keep only the position in memory, never
// the session, and only for the account, week and history entry that left.
let returnToCard: { visit: string; card: string; top: number } | null = null;

export interface RecapSlide {
  key: string;
  /** What a screen reader hears for the slide: "Your week". */
  label: string;
  /** The slide's content, handed the way to the next one. */
  render: (next: () => void) => ReactNode;
  /** The slide opens on a photograph (`PhotoHeroFrame`, `story`), which
   *  runs up behind the header. */
  photo?: boolean;
  /** Beside Close while the slide is the one shown: its Share. */
  action?: ReactNode;
}

/** How the strip behind the header is drawn on a card that opens on a
 *  photograph, by what has scrolled up to it: the photograph's shade; its
 *  ground, once the words are there, soft at the foot; the same with a hard
 *  foot, once the photograph's end is; or the page's own, after it. */
type Under = "shade" | "solid" | "edge" | "page";

/** The strip's soft foot, px: `.story-cap::after`. */
const SOFT_FOOT = 28;

/**
 * The weekly recap's frame (DS3): one card at a time, full screen, with
 * the progress bars and a close button above it, like a story.
 *
 * The cards are a horizontal scroll-snap track, so a swipe is the
 * phone's own gesture (momentum and all, in WKWebView too) and a card
 * taller than the screen still scrolls vertically inside itself. Each
 * card ends in a button to the next, so nothing needs a swipe to reach.
 *
 * A card scrolls under the header, which stays. On a card that opens on a
 * photograph the header is on the photograph, dark in both themes, until
 * the photograph has scrolled by; then it is the page's own.
 *
 * That button passes no scroll behaviour of its own. The track glides
 * by CSS, and only where motion is allowed: an explicit behaviour would
 * beat Reduce Motion's reset (animations.css) by spec, which is the
 * rule reducedMotionScroll.spec.ts holds every source to.
 */
export default function RecapStory({
  eyebrow,
  slides,
  visit,
  onClose,
  onSlideChange,
  showPrevious = false,
  title = "Weekly Review",
  label = "Weekly recap",
}: {
  /** The reviewed week's dates, above the cards. */
  eyebrow: string;
  slides: readonly RecapSlide[];
  /** Available once the week's actual cards are ready. */
  visit?: string;
  onClose: () => void;
  /** Called whenever the active slide index changes (0-based). */
  onSlideChange?: (index: number) => void;
  /** The weekly review keeps a way back beside the dates. */
  showPrevious?: boolean;
  /** The page's heading, for screen readers. The year recap is "Your year". */
  title?: string;
  /** What the cards are called, for screen readers. */
  label?: string;
}) {
  /* The track, held as state through a callback ref rather than read
     from a ref object: every card's button is built during render, and
     a closure that reads `ref.current` there is a ref read the render
     cannot rule out. */
  const [track, setTrack] = useState<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);
  // Programmatic glides pass through the old slide. Reporting that slide
  // again reverses the progress bars and starts the cover movement twice.
  // A finger or a wheel immediately hands control back to the user.
  const [glidingTo, setGlidingTo] = useState<number | null>(null);
  const takeOver = () => {
    setGlidingTo(null);
  };
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  /** What of each photograph slide has scrolled up to the header. */
  const [under, setUnder] = useState<Readonly<Record<string, Under>>>({});
  const active = slides[Math.min(index, slides.length - 1)];
  const onPhoto = !!active?.photo && under[active.key] !== "page";

  /* The header's height, which its text's size decides: what every card
     starts under, and how far a photograph runs up behind it. */
  useLayoutEffect(() => {
    const bar = head.current;
    if (!bar) return;
    const measure = () =>
      root.current?.style.setProperty("--story-head", `${bar.offsetHeight}px`);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    // The bar's padding is the phone's safe area, which changes as it turns.
    observer.observe(bar, { box: "border-box" });
    return () => observer.disconnect();
  }, [visit]);

  // Each card scrolls inside the story. Restoring window.scrollY alone
  // would put the chosen session back below the fold.
  useLayoutEffect(() => {
    if (!track || !visit || returnToCard?.visit !== visit) return;
    const { card, top } = returnToCard;
    returnToCard = null;
    const index = slides.findIndex((slide) => slide.key === card);
    const panel = root.current?.querySelectorAll<HTMLElement>(
      '[aria-roledescription="carousel"] > [aria-roledescription="slide"]'
    )[index];
    if (!panel) return;
    if (index > 0)
      track.scrollTo?.({
        left: index * track.clientWidth,
        behavior: "instant",
      });
    panel.scrollTop = top;
  }, [track, visit, slides]);

  /* The phone's clock is on the photograph too (`systemChrome.ts`). */
  useLayoutEffect(() => {
    if (!onPhoto) return;
    const { dataset } = document.documentElement;
    dataset.cover = "top";
    return () => {
      delete dataset.cover;
    };
  }, [onPhoto]);

  const markUnder = (key: string, card: HTMLElement) => {
    const foot =
      card.getBoundingClientRect().top + (head.current?.offsetHeight ?? 0);
    const photo = card.querySelector(".photo-hero");
    const words = card.querySelector(".photo-hero__words");
    if (!photo || !words) return;
    const left = photo.getBoundingClientRect().bottom - foot;
    const now: Under =
      left < 0
        ? "page"
        : left < SOFT_FOOT
          ? "edge"
          : words.getBoundingClientRect().top < foot
            ? "solid"
            : "shade";
    setUnder((was) => (was[key] === now ? was : { ...was, [key]: now }));
  };

  const goTo = useCallback(
    (target: number) => {
      const i = Math.max(0, Math.min(slides.length - 1, target));
      setIndex(i);
      onSlideChange?.(i);
      if (!track) return;
      // Optional only because jsdom has no element scrolling.
      // Already there, no scroll event follows to end the glide, and a
      // screen reader's next scroll would be ignored.
      const width = track.clientWidth;
      setGlidingTo(
        width && Math.round(track.scrollLeft / width) !== i ? i : null
      );
      track.scrollTo?.({ left: i * track.clientWidth });
    },
    [track, slides.length, onSlideChange]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The keys are for the Share sheet while it is open over the story.
      if (isCovered(root.current)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        haptic("light");
        onClose();
        return;
      }
      if (slides.length <= 1) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        haptic("select");
        goTo(index + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        haptic("select");
        goTo(index - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, index, onClose, slides.length]);

  return (
    <div
      ref={root}
      className="fixed inset-0 flex flex-col bg-background pl-[var(--safe-left)] pr-[var(--safe-right)]"
      style={{ paddingBottom: "var(--safe-bottom)" }}
    >
      <h1 className="sr-only">{title}</h1>
      <div
        ref={head}
        data-story-head
        className={cn(
          "absolute inset-x-0 top-0 z-20 pl-[var(--safe-left)] pr-[var(--safe-right)] pt-[var(--safe-top)]",
          onPhoto && "dark on-photo"
        )}
      >
        <div className="mx-auto w-full max-w-lg space-y-[8px] px-[16px] pt-[12px] pb-[4px]">
          {/* The bars' row is there with one card too, empty, so the header
            and the card stay where they are when the review's cards arrive
            after its one loading card. Drawn only from two, the row came in
            and pushed both down 11 px. */}
          <nav
            data-story-bars
            aria-label={slides.length > 1 ? "Review steps" : undefined}
            className="flex h-[3px] gap-1.5"
          >
            {slides.length > 1 &&
              slides.map((slide, i) => (
                <button
                  key={slide.key}
                  type="button"
                  data-seen={i <= index ? "" : undefined}
                  aria-label={`Jump to ${slide.label} (${i + 1} of ${slides.length})`}
                  aria-current={i === index ? "step" : undefined}
                  onClick={() => {
                    haptic("select");
                    goTo(i);
                  }}
                  className={cn(
                    "relative h-[3px] flex-1 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary after:content-[''] after:absolute after:-inset-y-[20px] after:inset-x-0",
                    i <= index ? "bg-foreground" : "bg-muted-foreground/25"
                  )}
                />
              ))}
          </nav>
          <div className="relative z-10 flex items-center justify-between gap-[12px]">
            {showPrevious && index > 0 && (
              <IconButton
                aria-label="Previous page"
                variant="secondary"
                icon={<ChevronLeft />}
                onClick={() => {
                  haptic("select");
                  goTo(index - 1);
                }}
              />
            )}
            <div
              className={cn(
                "flex min-w-0 items-baseline gap-[8px]",
                onPhoto &&
                  "-mx-[8px] -my-1 rounded-lg bg-black/65 px-[8px] py-1"
              )}
            >
              <p className="min-w-0 text-sm font-medium text-muted-foreground">
                {eyebrow}
              </p>
              {slides.length > 1 && (
                <span
                  aria-hidden="true"
                  className="shrink-0 text-xs text-muted-foreground"
                >
                  {index + 1}/{slides.length}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {active?.action}
              <IconButton
                aria-label="Close"
                variant="secondary"
                icon={<X />}
                onClick={() => {
                  haptic("light");
                  onClose();
                }}
              />
            </div>
          </div>
        </div>
      </div>
      <div
        ref={setTrack}
        role="region"
        aria-roledescription="carousel"
        aria-label={label}
        onPointerDownCapture={takeOver}
        onWheelCapture={takeOver}
        onScroll={(event) => {
          const el = event.currentTarget;
          if (el.clientWidth > 0) {
            const nextIndex = Math.round(el.scrollLeft / el.clientWidth);
            if (glidingTo !== null) {
              if (glidingTo !== nextIndex) return;
              setGlidingTo(null);
            }
            if (nextIndex !== index) {
              setIndex(nextIndex);
              onSlideChange?.(nextIndex);
            }
          }
        }}
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain motion-safe:scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((slide, i) => (
          <section
            key={slide.key}
            role="group"
            aria-roledescription="slide"
            aria-label={`${slide.label}, ${i + 1} of ${slides.length}`}
            onClickCapture={(event) => {
              if (!visit || !(event.target instanceof Element)) return;
              if (!event.target.closest("a[href]")) return;
              returnToCard = {
                visit,
                card: slide.key,
                top: event.currentTarget.scrollTop,
              };
            }}
            onScroll={
              slide.photo
                ? (event) => markUnder(slide.key, event.currentTarget)
                : undefined
            }
            className="isolate flex w-full shrink-0 snap-start snap-always flex-col overflow-y-auto scroll-pt-[var(--story-head)] px-4 pb-5"
          >
            <div
              aria-hidden="true"
              className="story-cap"
              data-on-photo={
                slide.photo ? (under[slide.key] ?? "shade") : undefined
              }
            />
            <div
              className={cn(
                "mx-auto flex w-full max-w-lg flex-1 flex-col pt-[var(--story-head)]",
                !slide.photo && "mt-3"
              )}
            >
              {slide.render(() => {
                haptic("select");
                goTo(i + 1);
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
