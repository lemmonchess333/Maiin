/**
 * SettingsSection — wrapper for nested settings pages (Set1.1).
 *
 * Provides the page chrome for an iOS-style nested settings screen:
 * back arrow → /settings, page title, content slot. Consumers render
 * their section-specific controls as children.
 *
 * Pattern (from Set1 locked decision — iOS Settings nested pages):
 *
 *   /settings              → SettingsIndex (top-level list with chevrons)
 *   /settings/<slug>       → SettingsSection wrapping the section UI
 *
 * Reuse a Settings index that opened this section. Direct links still
 * have an explicit parent, even when another page preceded them.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { BackButton } from "@/components/ui/BackButton";
import TrackSettingsSectionView from "./TrackSettingsSectionView";
import type { SettingsSection as SettingsSectionId } from "@/lib/settingsAnalytics";

interface SettingsSectionProps {
  title: string;
  /** Optional one-line description rendered under the title. */
  subtitle?: string;
  backTo?: string;
  backLabel?: string;
  /**
   * Analytics id. When given, emits `settings_section_viewed` once, the
   * first time the content crosses into view.
   *
   * Threaded HERE rather than at each page's JSX because this component is
   * already the one chrome every nested settings page renders — so the
   * wrapper goes in once and each page adds a prop, instead of twelve
   * near-identical hand-wrapped edits that can silently disagree.
   *
   * NOTE the semantics shifted with the Set1.2 nested IA and the dashboard
   * should be read accordingly. `TrackSettingsSectionView` was built when
   * Settings was ONE page and sections scrolled past; now each section IS a
   * page, so the event means "opened this settings page" rather than
   * "scrolled past this section". That is the more useful of the two, and
   * it is worth stating because the event name no longer says it.
   *
   * Optional so the defensive empty-chrome states (rendered while a profile
   * is still loading) don't fire a view for a page that showed nothing.
   */
  section?: SettingsSectionId;
  /** The text steps from before 24 December 2026 and 16px between groups.
   *  Nutrition's, whose first screen the larger steps pushed down (owner,
   *  25 December 2026). */
  compact?: boolean;
  /** Optional. Empty when the consumer is rendering a defensive
   *  empty-chrome state (e.g. while the profile is still loading). */
  children?: ReactNode;
}

export default function SettingsSection({
  title,
  subtitle,
  backTo = "/settings",
  backLabel = "Settings",
  section,
  compact = false,
  children,
}: SettingsSectionProps) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const barRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [compactTitle, setCompactTitle] = useState(false);

  useEffect(() => {
    const el = titleRef.current;
    const bar = barRef.current;
    if (!el || !bar || typeof IntersectionObserver === "undefined") return;
    /* The title counts as gone once it is under the bar, not once it has
       left the screen. Waiting for the screen's edge took another 50 to
       110px of scrolling, and Account and Profile do not scroll that far,
       so they never showed a title again once their own had gone. The bar
       pins under the status bar, whose height it reads from its own `top`. */
    const line =
      (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setCompactTitle(
          !entry.isIntersecting && entry.boundingClientRect.top < line
        );
      },
      { threshold: 0, rootMargin: `-${Math.round(line)}px 0px 0px 0px` }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const rhythm = compact ? "space-y-4" : "space-y-6";

  return (
    <div className={cn(rhythm, "pb-8", compact && "compact-type")}>
      {/* Sticky frosted iOS-style pushed nav bar: back control stays pinned
          above scrolling content and reveals the centered compact title once
          the large H1 scrolls off-screen. */}
      <div
        ref={barRef}
        className={cn(
          "sticky z-20 -mx-[16px] -mt-2 flex items-center justify-between gap-2 px-[16px] py-1 pushed-nav-bar border-b motion-safe:transition-colors duration-150",
          compactTitle ? "border-border/50" : "border-transparent"
        )}
        style={{ top: "var(--safe-top)" }}
      >
        <BackButton
          round
          aria-label={`Back to ${backLabel.toLowerCase()}`}
          onClick={() => {
            haptic();
            if (backTo === "/settings" && state?.fromSettings === true)
              navigate(-1);
            else navigate(backTo, { replace: true });
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none min-w-0 truncate text-sm font-bold text-foreground"
        >
          {compactTitle ? title : ""}
        </span>
        {/* Centres the title, and gives way to it first: at larger text it
            cut "Lift plan" short with room to its right. */}
        <span className="w-[44px] min-w-0 shrink-[999]" aria-hidden="true" />
      </div>

      <header className="@container space-y-1">
        {/* The H1 token, as PageShell sets it for every other page title
            (DS3) and for the Settings list these pages open from. It was
            text-xl from DS2, when every page title was; once PageShell
            moved them to text-h1 these were left a tier smaller.
            At double text on a 320px phone one word ("Subscription",
            "preferences") is wider than the page, so a long word
            hyphenates rather than running off the screen. Under 10em of
            header (double text on a 320px phone, nowhere else) the title
            steps down to the H2 size, as iOS caps its large titles:
            "Notifications" at H1 was a pixel wider than the page. */}
        <h1
          ref={titleRef}
          className="text-h1 @max-[10em]:text-h2 font-extrabold text-foreground break-words hyphens-auto"
        >
          {title}
        </h1>
        {subtitle ? (
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        ) : null}
      </header>

      {/* 24px between groups, 8 between a heading and its own card, so a
          heading belongs to what is under it. */}
      <div className={rhythm}>
        {section ? (
          <TrackSettingsSectionView section={section}>
            {/* The tracker's own div would otherwise swallow the gap
                between this page's groups. */}
            <div className={rhythm}>{children}</div>
          </TrackSettingsSectionView>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
