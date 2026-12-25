import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { APP_STORE_URL } from "@/lib/publicLinks";
import AppStoreBadge from "@/website/AppStoreBadge";
import { FREE_TO_DOWNLOAD } from "@/website/downloadLines";
import qr from "@/website/art/app-store-qr.svg?no-inline";
import SiteLink from "@/website/chrome/SiteLink";
import { BEFORE_RELEASE } from "@/website/switches";

/**
 * The end of a page, on the dark ground it shares with the foot: one line
 * on what to do next, the way to the App Store, and on a computer a QR
 * code that opens the listing on the phone in the visitor's pocket. The
 * way is a button where the page's one App Store badge is further up
 * (Apple: one badge per layout), and the badge itself where there is none
 * (`badge`). `next` names the page after this one.
 */
export default function GetTheApp({
  title,
  art,
  line = `Setup takes a few questions, and your first week is ready at the end of them. ${FREE_TO_DOWNLOAD}`,
  next,
  badge = false,
}: {
  /** The page's own ending. */
  title: ReactNode;
  /** One drawn thing of the page's, over the title: the bar, the plan's
   *  weeks, a plate. */
  art?: ReactNode;
  line?: ReactNode;
  next?: { to: string; label: string };
  badge?: boolean;
}) {
  return (
    <section className="dark site-dark site-section">
      <div className="site-container flex items-end justify-between gap-16">
        {" "}
        <div className="min-w-0 flex-1">
          {art && <div className="site-end-art">{art}</div>}
          <h2 className="site-h1 max-w-[12em]">{title}</h2>
          <p className="site-lede mt-6 max-w-[34em] text-muted-foreground">
            {line}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-3">
            {badge || BEFORE_RELEASE ? (
              <AppStoreBadge />
            ) : (
              <a href={APP_STORE_URL} className="site-button">
                Get the app
              </a>
            )}
            {next && (
              <SiteLink to={next.to} className="site-link">
                {next.label}
                <ArrowRight className="size-[18px]" aria-hidden="true" />
              </SiteLink>
            )}
          </div>
        </div>
        {!BEFORE_RELEASE && (
          <div className="site-qr shrink-0">
            <img
              src={qr}
              alt="QR code that opens Tropos on the App Store"
              width={208}
              height={208}
              loading="lazy"
            />
            <p className="site-small text-center text-muted-foreground">
              Point your iPhone’s camera here.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
