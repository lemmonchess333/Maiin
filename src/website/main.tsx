/**
 * troposfit.com's entry (App1 Q52): the website, built by
 * `npm run build:hosting` in place of the app (`website.html`, which
 * scripts/website/websiteEntry.ts writes out as the Hosting build's
 * index.html, and scripts/website/prerender.ts writes again for each page
 * with the page already drawn). No sign-in, no Firebase SDK and no service
 * worker of its own; the GitHub Pages build is still the whole app.
 *
 * A page whose HTML was written for this address is taken over as it is
 * (`hydrateRoot`): each page, Home for an address of the app's own, and
 * the 404 (Hosting's 404.html). A shared post or card, which arrives as
 * Home's HTML with its data, is drawn afresh, once its page's script is
 * in, so the routes' blank fallback never shows.
 */
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
// The site's own files of the app's face, then the app's styles.
import "@/website/styles/barlow.css";
import "@/index.css";
import "@/website/styles/site.css";
import "@/website/styles/chrome.css";
import "@/website/styles/parts.css";
import WebsiteRoutes from "@/website/WebsiteRoutes";
import { loadPage } from "@/website/pageModules";
import {
  prerenderedKeyFor,
  takesOverHtml,
  websiteRoute,
  withoutIndexFile,
} from "@/website/sitePages";

const container = document.getElementById("root")!;
const app = (
  <StrictMode>
    <BrowserRouter>
      <WebsiteRoutes />
    </BrowserRouter>
  </StrictMode>
);

async function start() {
  const { pathname: served, search, hash } = window.location;
  const pathname = withoutIndexFile(served);
  if (pathname !== served) {
    window.history.replaceState(
      window.history.state,
      "",
      pathname + search + hash
    );
  }
  const route = websiteRoute(pathname);
  // One of the app's own addresses draws Home; the 404 is already here.
  const key =
    route.kind === "post" || route.kind === "card"
      ? route.kind
      : prerenderedKeyFor(pathname);
  if (key) await loadPage(key)?.catch(() => undefined);
  if (takesOverHtml(pathname, container.dataset.page)) {
    hydrateRoot(container, app);
    return;
  }
  delete container.dataset.page;
  createRoot(container).render(app);
}

void start();
