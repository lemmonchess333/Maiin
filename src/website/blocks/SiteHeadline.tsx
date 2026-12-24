import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { takePageMove } from "@/website/pageMove";

/**
 * A website page's one headline: the hero's words at the website's scale
 * (`.site-h1`, 48 px on a phone and 88 px wide; the website’s design,
 * "Type"), not the app's page-title token, which a hero would read
 * as small print at 1440 px. Every website page draws its h1 here, so
 * `designSystemInvariants.test.ts` counts this file once, as it does the
 * app's `PageShell`.
 *
 * It takes the focus when a visitor arrives from another page of the site,
 * where the browser would leave it on a link that is gone. An address with
 * a place in it (`/running#flight`) goes to that place instead.
 */
export default function SiteHeadline({
  children,
  id,
  className,
}: {
  children: ReactNode;
  id?: string;
  className?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!takePageMove()) return;
    const place = window.location.hash.slice(1);
    const target = place ? document.getElementById(place) : null;
    if (target) target.scrollIntoView({ behavior: "instant" });
    else heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h1
      ref={heading}
      id={id}
      tabIndex={-1}
      className={cn("site-h1", className)}
    >
      {children}
    </h1>
  );
}
