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
import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { ReactNode } from "react";
import { haptic } from "@/lib/haptic";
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
  return (
    <div className="space-y-4 pb-8">
      {/* Back-arrow row. Lives above the page title so a tall content
          block can scroll under the back affordance without obscuring
          it. Touch target meets the 44px floor. */}
      <button
        type="button"
        onClick={() => {
          haptic();
          navigate(backTo);
        }}
        aria-label={`Back to ${backLabel.toLowerCase()}`}
        className="inline-flex items-center gap-1 -ml-2 p-2 min-h-[44px] rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground transition-[transform,color] motion-safe:active:scale-95"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        <span>{backLabel}</span>
      </button>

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
        <h1 className="text-h1 @max-[10em]:text-h2 leading-tight tracking-tight font-extrabold text-foreground break-words hyphens-auto">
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
