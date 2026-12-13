import { useCallback, useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

export interface RecapSlide {
  key: string;
  /** What a screen reader hears for the slide: "Your week". */
  label: string;
  /** The slide's content, handed the way to the next one. */
  render: (next: () => void) => ReactNode;
}

/**
 * The weekly recap's frame (DS3): one card at a time, full screen, with
 * the progress bars and a close button above it, like a story.
 *
 * The cards are a horizontal scroll-snap track, so a swipe is the
 * phone's own gesture (momentum and all, in WKWebView too) and a card
 * taller than the screen still scrolls vertically inside itself. Each
 * card ends in a button to the next, so nothing needs a swipe to reach.
 *
 * That button passes no scroll behaviour of its own. The track glides
 * by CSS, and only where motion is allowed: an explicit behaviour would
 * beat Reduce Motion's reset (animations.css) by spec, which is the
 * rule reducedMotionScroll.spec.ts holds every source to.
 */
export default function RecapStory({
  eyebrow,
  slides,
  onClose,
  onSlideChange,
  title = "Weekly Review",
  label = "Weekly recap",
}: {
  /** The reviewed week's dates, above the cards. */
  eyebrow: string;
  slides: readonly RecapSlide[];
  onClose: () => void;
  /** Called whenever the active slide index changes (0-based). */
  onSlideChange?: (index: number) => void;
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

  const goTo = useCallback(
    (target: number) => {
      const i = Math.max(0, Math.min(slides.length - 1, target));
      setIndex(i);
      onSlideChange?.(i);
      if (!track) return;
      // Optional only because jsdom has no element scrolling.
      track.scrollTo?.({ left: i * track.clientWidth });
    },
    [track, slides.length, onSlideChange]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
      className="fixed inset-0 flex flex-col bg-background pl-[var(--safe-left)] pr-[var(--safe-right)]"
      style={{
        paddingTop: "var(--safe-top)",
        paddingBottom: "var(--safe-bottom)",
      }}
    >
      <h1 className="sr-only">{title}</h1>
      <div className="mx-auto w-full max-w-lg space-y-2 px-4 pt-3 pb-1">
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
        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <p className="truncate text-sm font-medium text-muted-foreground font-mono tabular-nums">
              {eyebrow}
            </p>
            {slides.length > 1 && (
              <span
                aria-hidden="true"
                className="shrink-0 text-xs text-muted-foreground font-mono tabular-nums"
              >
                {index + 1}/{slides.length}
              </span>
            )}
          </div>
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
      <div
        ref={setTrack}
        role="region"
        aria-roledescription="carousel"
        aria-label={label}
        onScroll={(event) => {
          const el = event.currentTarget;
          if (el.clientWidth > 0) {
            const nextIndex = Math.round(el.scrollLeft / el.clientWidth);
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
            className="flex w-full shrink-0 snap-start snap-always flex-col overflow-y-auto px-4 pb-5 pt-3"
          >
            <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">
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
