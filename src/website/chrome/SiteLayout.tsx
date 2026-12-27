import type { ReactNode } from "react";
import SiteFooter from "@/website/chrome/SiteFooter";
import SiteHeader from "@/website/chrome/SiteHeader";

/**
 * A page of troposfit.com: the way past the header, the header, the page
 * and the foot.
 *
 * - `ground="photo"` lays the header over the page's first picture.
 * - `week` is Home's: between Monday and Sunday the header carries the
 *   days and stays on screen (`WeekStrip`).
 * - `variant="buying"` is the checkout's and the account's: nothing on
 *   the page leads away from it but the way back to Pro.
 */
export default function SiteLayout({
  children,
  ground = "page",
  week = false,
  variant = "site",
  email,
  ownMain = false,
}: {
  children: ReactNode;
  ground?: "page" | "photo";
  week?: boolean;
  variant?: "site" | "buying";
  /** Who is signed in, for the buying header. */
  email?: string | null;
  /** The page draws its own <main> (the app's legal pages do), so the
   *  layout's is a plain box: a page has one main landmark. */
  ownMain?: boolean;
}) {
  const Main = ownMain ? "div" : "main";
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <a href="#main" className="site-skip">
        Skip to the page
      </a>
      <SiteHeader ground={ground} week={week} variant={variant} email={email} />
      <Main id="main" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </Main>
      <SiteFooter variant={variant} />
    </div>
  );
}
