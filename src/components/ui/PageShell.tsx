/**
 * PageShell — the one page template.
 *
 * Every route-level page assembled its own header, its own column, its own
 * entrance stagger and its own vertical rhythm, and the measurements say
 * what that produced: five pages, three header idioms, page titles at
 * `text-xl` (20px — the H3 *card title* tier) while the `--text-h1` token
 * (~31px) went used once in the whole app, and Home alone on nine distinct
 * vertical gaps. The result is a card title outranking the page title on
 * the same screen and nothing reading as grouped, which is what "thrown
 * together" is.
 *
 * `Button` fixed the same class of drift for controls by being CODE the
 * pages render through rather than a paragraph they are asked to follow.
 * This is the page-level equivalent. What it owns:
 *
 *   - the header: title at the real H1 scale, an optional line above it
 *     (Home's date), an optional subtitle with a reservable height, a
 *     right action cluster, and an optional controls row beneath (a
 *     segmented control). Every page's header is the same plain one: DS3
 *     retired the two that differed, Home's uppercase TROPOS wordmark
 *     (`brand`) for the date and "Today", and Train's sport-tinted header
 *     zone (`accent`) with its icon tile (`leading`), because the Lift/Run
 *     switch and the page's own content already say which mode is on
 *   - the section variants, which Food, Social and History each declared
 *     identically and Home inlined. The page starts settled
 *     (`initial={false}`): switching tabs is the most frequent thing in the
 *     app, and restaggering every section on each switch only slowed it
 *   - the rhythm between page sections
 *
 * What it does NOT own, deliberately: the column and gutter. `Layout`'s
 * `<main>` already sets `max-w-md mx-auto px-4 py-6`, and a page that
 * re-declared those would render in a different column from its siblings.
 * (A full-screen overlay outside `<main>`, such as Social's people search,
 * legitimately sets its own.) Pages pass sections as children and nothing
 * else.
 */
import { AnimatePresence, m, type HTMLMotionProps } from "framer-motion";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Button from "@/components/ui/Button";
import { useDaylightCover, usePhotoIsCard } from "@/hooks/usePhotoCover";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import { DURATION_FAST, EASE_OUT, SPRING_SNAP } from "@/lib/motion";
import { setSyncSlot } from "@/lib/syncSlot";
import { cn } from "@/lib/utils";
import { pageItemVariant, pageStaggerContainer } from "./pageMotion";

/* Root props pass straight through: Food pins its bottom padding to the
   `--page-bottom-pad` safe-area token, and Social and History spread their
   pull-to-refresh touch handlers onto the root. The shell owns the header
   and the rhythm, not the page's other responsibilities. */
type RootProps = Omit<
  HTMLMotionProps<"div">,
  "children" | "title" | "initial" | "animate" | "variants"
>;

export interface PageShellProps extends RootProps {
  /** The page name. */
  title: ReactNode;
  /** The page name for screen readers only: a screen whose hero names it
   *  draws no large title above the hero (DS4, DESIGN_GUIDE §14m) and
   *  keeps its h1 for a reader landing on the page. Home's. */
  titleHidden?: boolean;
  /** A short line above the title — Home's date. */
  eyebrow?: ReactNode;
  /** A control in the title's place, beside the actions, for a screen
   *  whose title is hidden: Social's Together/Feed switch. The header is
   *  then one row, the control and the actions (DS4, DESIGN_GUIDE §14m:
   *  no large title above a hero, one control row of 32-40pt). */
  lead?: ReactNode;
  /** A line beneath the title. It wraps rather than truncating. */
  subtitle?: ReactNode;
  /** The other lines a switching subtitle can show (Train's is
   *  tab-aware). Each is laid in the subtitle's own place, unseen and
   *  unread, so the header is as tall as the tallest of them at any
   *  width and text size, and switching moves nothing below it. */
  subtitleAlternates?: ReactNode[];
  /** Lays the subtitle under the title and the actions, the header's full
   *  width, rather than in the title's column beside the actions. Train's:
   *  in the column its line ran to two at 393pt and three at 320. */
  subtitleBelow?: boolean;
  /** The right-hand action cluster: icon buttons, pills, a settings link. */
  actions?: ReactNode;
  /** A small picture under the subtitle: Train's plan strip. Part of the
   *  header, so a switching subtitle and the controls keep their places
   *  around it. */
  summary?: ReactNode;
  /** Put the controls row straight under the title, above the subtitle
   *  and the summary: for a page whose controls switch what those two
   *  describe (Train's Lift and Run). The line and the picture then
   *  belong to the chosen part, and the control stays where it is when
   *  they change. */
  controlsAbove?: boolean;
  /** A controls row inside the header zone, beneath the title —
   *  Train's Lift/Run switch. */
  controls?: ReactNode;
  /** Rendered above the header, inside the rhythm — the offline notices
   *  Food and Train show before their title. */
  banner?: ReactNode;
  /** The page opens on a photograph that runs up behind this header
   *  (Home's hero, `PhotoHeroFrame`): below 768 px, where the photograph is
   *  full width, the header is then dark in both themes, unless the
   *  photograph is a daylight one. */
  overPhoto?: boolean;
  /** Optional compact pill rendered beside the title in the scrolled sticky
   *  header bar (e.g. Train's Resume / Start CTA while scrolling exercises). */
  compactAction?: ReactNode;
  /** Page sections. */
  children: ReactNode;
  className?: string;
}

export default function PageShell({
  title,
  titleHidden = false,
  eyebrow,
  lead,
  subtitle,
  subtitleAlternates,
  subtitleBelow = false,
  actions,
  summary,
  controls,
  controlsAbove = false,
  banner,
  overPhoto = false,
  compactAction,
  children,
  className,
  ...rest
}: PageShellProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [scrolledPastTitle, setScrolledPastTitle] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const photoIsCard = usePhotoIsCard();
  const daylight = useDaylightCover();

  useEffect(() => {
    if (titleHidden || typeof IntersectionObserver === "undefined") return;
    const node = titleRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const passedTop =
          !entry.isIntersecting &&
          entry.boundingClientRect.height > 0 &&
          entry.boundingClientRect.bottom <= 0;
        setScrolledPastTitle(passedTop);
      },
      { threshold: 0 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [titleHidden]);

  const showCompactHeader = !titleHidden && scrolledPastTitle;

  /* The compact bar is portalled to the body, to stay fixed to the screen.
     Layout keeps the five tabs mounted in <Activity>, which hides a tab by
     display: none on its own element and does not reach a portal inside
     it: a scrolled Train left its pill, Start and veil over every other
     tab (TestFlight build 33). A hidden tab's layout effects are cleaned
     up in the commit that hides it and set up again in the one that shows
     it, so the bar's layer goes and comes back with its tab. */
  const compactLayerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const layer = compactLayerRef.current;
    if (!layer) return;
    layer.style.display = "";
    return () => {
      layer.style.display = "none";
    };
  }, []);

  const scrollToTop = () => {
    haptic("light");
    window.scrollTo({ top: 0 });
  };

  const titleClass = "text-h1 font-extrabold text-foreground";

  /* Under the title row, which is the actions' 44pt and so already
     leaves room below the title's 36, the line needs no gap of its own. */
  const subtitleGap = subtitleBelow ? "mt-0" : "mt-1";
  const subtitleLine =
    subtitle === undefined ? null : subtitleAlternates?.length ? (
      /* One grid cell holds every line: the shown one, and the others
         invisible beneath it, so the cell is the height of the tallest. */
      <p className={cn("grid text-sm text-muted-foreground", subtitleGap)}>
        <span className="col-start-1 row-start-1">{subtitle}</span>
        {subtitleAlternates.map((line, i) => (
          <span
            key={i}
            aria-hidden="true"
            className="invisible col-start-1 row-start-1"
          >
            {line}
          </span>
        ))}
      </p>
    ) : (
      <p className={cn("text-sm text-muted-foreground", subtitleGap)}>
        {subtitle}
      </p>
    );

  const compactBar =
    typeof document !== "undefined"
      ? createPortal(
          <div ref={compactLayerRef} data-compact-header-layer="">
            <AnimatePresence>
              {showCompactHeader && (
                <m.div
                  key="compact-page-header"
                  data-testid="compact-page-header"
                  initial={
                    prefersReducedMotion ? false : { opacity: 0, y: -10 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: -8 }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : {
                          ...SPRING_SNAP,
                          opacity: { duration: DURATION_FAST, ease: EASE_OUT },
                        }
                  }
                  className="pointer-events-none fixed top-0 left-0 right-0 z-40 lg:left-56 compact-header-veil pb-6"
                  style={{ paddingTop: "calc(var(--safe-top) + 6px)" }}
                >
                  <div className="mx-auto flex max-w-md items-center justify-center gap-2 px-[16px] md:max-w-lg lg:max-w-2xl">
                    <Button
                      variant="ghost"
                      size="md"
                      onClick={scrollToTop}
                      aria-label="Scroll to top"
                      className="liquid-glass-pill relative pointer-events-auto max-w-[60%] truncate rounded-full px-5 text-sm font-bold text-foreground hover:bg-transparent"
                    >
                      {title}
                    </Button>
                    {compactAction && (
                      <div className="pointer-events-auto shrink-0">
                        {compactAction}
                      </div>
                    )}
                  </div>
                </m.div>
              )}
            </AnimatePresence>
          </div>,
          document.body
        )
      : null;

  return (
    <m.div
      {...rest}
      className={cn("space-y-4", className)}
      initial={false}
      animate="visible"
      variants={pageStaggerContainer}
    >
      {compactBar}
      {banner}
      <m.header
        variants={pageItemVariant}
        className={
          overPhoto && !photoIsCard
            ? daylight
              ? "on-daylight"
              : "dark on-photo"
            : undefined
        }
      >
        {/* The title's column is never narrower than its longest word,
            and the row wraps: at large text, actions that no longer fit
            beside the title (Food's date switcher) move under it rather
            than being drawn over it. */}
        <div
          className={cn(
            "flex flex-wrap justify-between gap-x-3 gap-y-2 pt-1 pb-1",
            /* With no title the row is the eyebrow or the lead control
               beside the actions, so the two share a centre line. */
            titleHidden ? "items-center" : "items-start"
          )}
        >
          <div className="min-w-min flex-1">
            {eyebrow !== undefined && (
              <p className="text-sm font-semibold text-muted-foreground">
                {eyebrow}
              </p>
            )}
            {lead !== undefined && <div>{lead}</div>}
            {/* The actions are 44px tall and a title's line 36, so beside
                them the title stands in the same 44, on their centre line. */}
            <h1
              ref={titleRef}
              className={
                titleHidden
                  ? "sr-only"
                  : cn(titleClass, actions && "flex min-h-[44px] items-center")
              }
            >
              {title}
            </h1>
            {!subtitleBelow && subtitleLine}
          </div>
          {actions && (
            /* A plain word that ends the row ends on the page's margin, as
               the way back at the other end does; its padding hangs out. */
            <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1 [&>.ghost-word:last-child]:-mr-[16px]">
              {actions}
            </div>
          )}
        </div>
        {controls && controlsAbove && <div className="pb-3">{controls}</div>}
        {subtitleBelow && subtitleLine}
        {summary && <div className="pt-1">{summary}</div>}
        {controls && !controlsAbove && <div className="pt-2">{controls}</div>}
        {/* The shell's sync line, when there is one: on the picture, just
            under whatever height this header turned out to be. The hero
            gives up the room it takes (`--cover-top`), so the session's
            words stay where they are when it comes. */}
        {overPhoto && !photoIsCard && <div ref={setSyncSlot} />}
      </m.header>
      {children}
    </m.div>
  );
}
