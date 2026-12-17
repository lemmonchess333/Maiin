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
 * The back-arrow always routes to /settings rather than browser back
 * so the user lands at the index regardless of how they navigated in
 * (e.g. deeplinks from Programme → /settings/training shouldn't pop
 * back to Programme, they should pop to Settings).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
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
  children,
}: SettingsSectionProps) {
  const navigate = useNavigate();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [compactTitle, setCompactTitle] = useState(false);

  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setCompactTitle(
          !entry.isIntersecting && entry.boundingClientRect.top < 0
        );
      },
      { threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="space-y-4 pb-8">
      {/* Sticky frosted iOS-style pushed nav bar: back control stays pinned
          above scrolling content and reveals the centered compact title once
          the large H1 scrolls off-screen. */}
      <div
        className={cn(
          "sticky z-20 -mx-[16px] -mt-2 flex items-center justify-between gap-2 px-[16px] py-1 pushed-nav-bar border-b motion-safe:transition-colors duration-150",
          compactTitle ? "border-border/50" : "border-transparent"
        )}
        style={{ top: "var(--safe-top)" }}
      >
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            haptic();
            navigate(backTo);
          }}
          aria-label={`Back to ${backLabel.toLowerCase()}`}
          leftIcon={<ChevronLeft className="size-4 -mr-1" aria-hidden="true" />}
          className="-ml-3 shrink-0 px-3 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          {backLabel}
        </Button>
        <span
          aria-hidden="true"
          className="pointer-events-none min-w-0 truncate text-sm font-bold text-foreground"
        >
          {compactTitle ? title : ""}
        </span>
        <span className="w-16 shrink-0" aria-hidden="true" />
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
          className="text-h1 @max-[10em]:text-h2 leading-tight tracking-tight font-extrabold text-foreground break-words hyphens-auto"
        >
          {title}
        </h1>
        {subtitle ? (
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        ) : null}
      </header>

      <div className="space-y-4">
        {section ? (
          <TrackSettingsSectionView section={section}>
            {/* The tracker's own div would otherwise swallow the gap
                between this page's groups. */}
            <div className="space-y-4">{children}</div>
          </TrackSettingsSectionView>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
