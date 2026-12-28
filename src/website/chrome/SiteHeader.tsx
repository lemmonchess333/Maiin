import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import SiteMark from "@/website/chrome/SiteMark";
import { APP_STORE_URL } from "@/lib/publicLinks";
import SiteLink from "@/website/chrome/SiteLink";
import { FOOT_COLUMNS } from "@/website/chrome/footPages";
import { HEADER_PAGES } from "@/website/headerPages";
import { SITE_PAGES, websiteRoute } from "@/website/sitePages";
import { BEFORE_RELEASE } from "@/website/switches";

const NAMED: ReadonlySet<string> = new Set(HEADER_PAGES.map((p) => p.to));

/** What the menu adds to the header’s six: the rest of the foot's first
 *  three columns. */
const MORE = FOOT_COLUMNS.slice(0, 3)
  .flatMap((column) => column.links)
  .filter((link) => !NAMED.has(link.to));

/**
 * troposfit.com's header: the lockup (DS8 call 3, the mark beside the
 * name), the six main sections and, once released, the App Store.
 *
 * Below 1120px a menu holds every page. It is a <details>, so it opens
 * before any script has loaded, and closes on Escape, a press outside it
 * and a change of page.
 */
export default function SiteHeader({
  ground = "page",
  variant = "site",
  email,
}: {
  ground?: "page" | "photo";
  variant?: "site" | "buying";
  email?: string | null;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const { pathname } = useLocation();
  const route = websiteRoute(pathname);
  const page =
    route.kind === "page"
      ? SITE_PAGES.find((p) => p.key === route.key)
      : undefined;

  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const close = (event: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        el.open = false;
        el.querySelector("summary")?.focus();
      } else if (!el.contains(event.target as Node)) {
        el.open = false;
      }
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, []);

  const lockup = (
    <SiteLink
      to="/"
      className="site-lockup"
      aria-label="Tropos home"
      fullLoad={variant === "buying"}
    >
      <SiteMark height={26} />
      <span className="ds-wordmark">Tropos</span>
    </SiteLink>
  );

  if (variant === "buying") {
    return (
      <header className="site-header">
        <div className="site-container site-header-row">
          {lockup}
          <SiteLink to="/pro" className="site-nav-link" fullLoad>
            What Pro adds
          </SiteLink>
          {email && (
            <p className="hidden md:block min-w-0 truncate text-muted-foreground">
              {email}
            </p>
          )}
        </div>
      </header>
    );
  }

  /** The page itself, or the section it belongs under. */
  const current = (to: string, section?: string) =>
    page?.path === to
      ? ("page" as const)
      : section && page?.section === section
        ? ("true" as const)
        : undefined;

  return (
    <header className="site-header" data-ground={ground}>
      <div className="site-container site-header-row">
        {lockup}
        <nav aria-label="Main" className="site-nav">
          {HEADER_PAGES.map((link) => (
            <SiteLink
              key={link.to}
              to={link.to}
              className="site-nav-link"
              aria-current={current(link.to, link.section)}
            >
              {link.label}
            </SiteLink>
          ))}
        </nav>
        {!BEFORE_RELEASE && (
          <a href={APP_STORE_URL} className="site-button site-button--small">
            Get the app
          </a>
        )}
        <details ref={menu} className="site-menu">
          <summary aria-label="Menu">
            <svg
              viewBox="0 0 24 24"
              width={24}
              height={24}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M3 5h18" />
              <path d="M3 12h18" />
              <path d="M3 19h18" />
            </svg>
          </summary>
          <nav aria-label="Every page" className="site-menu-panel">
            <div className="site-container">
              <ul className="site-menu-main">
                {HEADER_PAGES.map((link) => (
                  <li key={link.to}>
                    <SiteLink
                      to={link.to}
                      aria-current={current(link.to, link.section)}
                    >
                      {link.label}
                    </SiteLink>
                  </li>
                ))}
              </ul>
              <ul className="site-menu-more">
                {MORE.map((link) => (
                  <li key={link.to}>
                    <SiteLink to={link.to} aria-current={current(link.to)}>
                      {link.label}
                    </SiteLink>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
        </details>
      </div>
    </header>
  );
}
