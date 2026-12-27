import { Suspense, useEffect, useRef, type ReactNode } from "react";
import {
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { lazyRetry } from "@/lib/lazyRetry";
import SiteLayout from "@/website/chrome/SiteLayout";
import NotFound from "@/website/pages/NotFound";
import {
  WEBSITE_PAGE_MODULES,
  WEB_ACCOUNT_MODULES,
} from "@/website/pageModules";
import { markPageMove } from "@/website/pageMove";
import {
  PAGE_ALIASES,
  SITE_PAGES,
  sitePage,
  websiteRoute,
  type SitePageKey,
} from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/* The 404 is in the first script; every page is fetched when its address
   is opened, so none carries another's code or styles. */
const PAGES = Object.fromEntries(
  Object.entries({ ...WEBSITE_PAGE_MODULES, ...WEB_ACCOUNT_MODULES }).map(
    ([key, load]) => [key, lazyRetry(load)]
  )
) as Record<SitePageKey, ReturnType<typeof lazyRetry>>;
const PublicPost = lazyRetry(WEBSITE_PAGE_MODULES.post);
const SharedCard = lazyRetry(WEBSITE_PAGE_MODULES.card);

/** A shared post's or card's page names what it shows, not the website. */
const POST_TITLE = "Tropos";

/** The app's legal pages, as the app draws them, inside the website's
 *  header and foot. */
function Legal({
  page,
  children,
}: {
  page: "privacy" | "terms";
  children: ReactNode;
}) {
  usePageHead(sitePageHead(sitePage(page)));
  return <SiteLayout ownMain>{children}</SiteLayout>;
}

/** What a page of the table draws. */
function drawn(key: SitePageKey): ReactNode {
  const Page = PAGES[key];
  return key === "privacy" || key === "terms" ? (
    <Legal page={key}>
      <Page />
    </Legal>
  ) : (
    <Page />
  );
}

/** A shared post's page and a shared card's (Soc17) are named by what
 *  they show in their preview, and kept out of search, as the server's
 *  robots tag and header ask: the head's robots tag is put back in place
 *  of the one the page's own head would take out. */
function Post() {
  usePageHead({ title: POST_TITLE, noindex: true });
  return <PublicPost />;
}

function Card() {
  usePageHead({ title: POST_TITLE, noindex: true });
  return <SharedCard />;
}

/** Any other address: one of the app's own lands on Home, which points to
 *  the App Store (App1 Q52); anything else is the 404. */
function Elsewhere() {
  const { pathname } = useLocation();
  return websiteRoute(pathname).kind === "appAddress" ? (
    drawn("home")
  ) : (
    <NotFound />
  );
}

/** A new page opens at its top and at its headline (`SiteHeadline` takes
 *  the focus), as a page loaded afresh does. The page the browser loaded
 *  keeps the place it restored, and so does one reached by going back. */
function PageMoves() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  const last = useRef(pathname);
  useEffect(() => {
    if (pathname === last.current) return;
    last.current = pathname;
    if (type !== "POP")
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    markPageMove();
  }, [pathname, type]);
  return null;
}

/**
 * troposfit.com's addresses (App1 Q52 and the website’s design): the
 * website's pages, straight from their table (`sitePages.ts`), a shared
 * post's public page (Q51), a shared card's page (Soc17), Home for every
 * address of the app's own, and the 404. firebase.json sends every address
 * here but a shared post and a shared card, which reach it through
 * `publicPostPage` and `sharedCardPage`, and Hosting's own `/__/` handlers;
 * each page in `SITE_PAGES` also has its own HTML, written at build time
 * (scripts/website/prerender.ts), which this takes over.
 */
export default function WebsiteRoutes() {
  return (
    <>
      <PageMoves />
      <Suspense fallback={<div className="min-h-screen bg-background" />}>
        <Routes>
          {SITE_PAGES.map((page) => (
            <Route key={page.key} path={page.path} element={drawn(page.key)} />
          ))}
          {Object.entries(PAGE_ALIASES).map(([path, key]) => (
            <Route key={path} path={path} element={drawn(key)} />
          ))}
          <Route path="/activity/:activityId" element={<Post />} />
          <Route path="/card/:token" element={<Card />} />
          <Route path="*" element={<Elsewhere />} />
        </Routes>
      </Suspense>
    </>
  );
}
