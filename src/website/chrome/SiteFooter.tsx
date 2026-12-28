import { BEFORE_RELEASE } from "@/website/switches";
import SiteMark from "@/website/chrome/SiteMark";
import { APPLE_CREDIT } from "@/website/AppStoreBadge";
import SiteLink from "@/website/chrome/SiteLink";
import { BUYING_LINKS, FOOT_COLUMNS } from "@/website/chrome/footPages";
import { MODELS_LINE, PHOTO_CREDITS } from "@/website/photos/credits";

/** The basemap's licence asks for this wherever a map is drawn, and the
 *  site's maps are pictures and films as well as live ones. */
function MapCredit() {
  return (
    <p>
      Maps:{" "}
      <a href="https://openfreemap.org" rel="noreferrer">
        OpenFreeMap
      </a>{" "}
      <a href="https://www.openmaptiles.org/" rel="noreferrer">
        © OpenMapTiles
      </a>
      , data from{" "}
      <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">
        OpenStreetMap
      </a>
      .
    </p>
  );
}

/**
 * Every page's foot, on the dark ground: what Tropos is in a line, the
 * site's pages in four columns, and the credits the site owes once: Apple
 * for its badge (App Store Marketing Guidelines), the photographers, and
 * the maps. No badge here: a page has one, under its own message.
 *
 * `buying` is the checkout's: help, the terms and who is selling.
 */
export default function SiteFooter({
  variant = "site",
}: {
  variant?: "site" | "buying";
}) {
  if (variant === "buying") {
    return (
      <footer className="dark site-dark site-foot">
        <div className="site-container site-foot-columns flex! flex-wrap items-center justify-between gap-x-8! gap-y-2!">
          <ul className="flex flex-wrap gap-x-6">
            {BUYING_LINKS.map((link) => (
              <li key={link.to}>
                <SiteLink to={link.to} fullLoad>
                  {link.label}
                </SiteLink>
              </li>
            ))}
          </ul>
          <p className="site-small text-muted-foreground">
            The seller is Tropos. © 2026 Tropos
          </p>
        </div>
      </footer>
    );
  }
  return (
    <footer className="dark site-dark site-foot">
      <div className="site-container">
        <div className="site-foot-top">
          <div className="site-foot-brand">
            <p className="flex items-center gap-2.5">
              <SiteMark height={24} />
              <span className="ds-wordmark">Tropos</span>
            </p>
            <p className="mt-4 max-w-[17em] text-muted-foreground">
              {BEFORE_RELEASE
                ? "Not on the App Store yet"
                : "Lifting, running and food in one iPhone app."}
            </p>
          </div>
          <div className="site-foot-columns">
            {FOOT_COLUMNS.map((column) => (
              <nav key={column.heading} aria-label={column.heading}>
                <h2>{column.heading}</h2>
                <ul className="mt-2">
                  {column.links.map((link) => (
                    <li key={link.to}>
                      <SiteLink to={link.to}>{link.label}</SiteLink>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="site-foot-end site-small text-muted-foreground">
          <p>© 2026 Tropos</p>
          <details>
            <summary>Photo credits</summary>
            <p>
              {MODELS_LINE} Photographs from Unsplash
              {PHOTO_CREDITS.length > 0 && ` by ${PHOTO_CREDITS.join(", ")}`}.
            </p>
          </details>
          <MapCredit />
          <p>{APPLE_CREDIT}</p>
        </div>
      </div>
    </footer>
  );
}
