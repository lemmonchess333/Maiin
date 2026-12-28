import { ArrowRight } from "lucide-react";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import SiteLink from "@/website/chrome/SiteLink";
import { NOT_FOUND_TITLE } from "@/website/sitePages";
import { usePageHead } from "@/website/usePageHead";

const WAYS = [
  { to: "/", label: "Home" },
  { to: "/race-plans", label: "Race plans" },
  { to: "/running", label: "Running" },
  { to: "/lifting", label: "Lifting" },
  { to: "/pro", label: "Pro" },
  { to: "/help", label: "Help" },
] as const;

/**
 * Any address that is not the site's nor the app's. Hosting serves its
 * HTML, `404.html`, with a real 404; one of the app's own addresses shows
 * Home instead (App1 Q52, `websiteRoute`). The app's drawing of a rest-day
 * walk, and the six ways a lost visitor most likely wants.
 */
export default function NotFound() {
  usePageHead({
    title: NOT_FOUND_TITLE,
    noindex: true,
  });
  return (
    <SiteLayout>
      <section className="site-container grid items-center gap-8 pt-10 pb-16 md:grid-cols-[1.3fr_1fr] md:pt-16 md:pb-24">
        <div>
          <SiteHeadline>That page isn’t here</SiteHeadline>
          <p className="site-lede mt-5 max-w-[28em] text-muted-foreground">
            The link may be old or mistyped. One of these may be what you were
            after.
          </p>
          <nav aria-label="Pages" className="mt-8 max-w-[26rem]">
            <ul>
              {WAYS.map((way) => (
                <li
                  key={way.to}
                  className="border-t border-border first:border-0"
                >
                  <SiteLink
                    to={way.to}
                    className="group flex min-h-[56px] items-center justify-between text-xl font-semibold"
                  >
                    {way.label}
                    <ArrowRight
                      className="size-5 text-muted-foreground group-hover:text-foreground"
                      aria-hidden="true"
                    />
                  </SiteLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <img
          src="/form-art/rest-walk.webp"
          alt=""
          width={480}
          height={480}
          decoding="async"
          className="mx-auto w-[220px] md:order-none md:w-full md:max-w-[420px]"
        />
      </section>
    </SiteLayout>
  );
}
