/* eslint-disable react-refresh/only-export-components -- a server entry
   for the build, never hot-reloaded in the browser. */
/**
 * The website drawn at build time (scripts/website/prerender.ts): each
 * page in `SITE_PAGES` rendered to HTML on the server, so troposfit.com
 * answers every page with its words already in it, for a person on a
 * slow connection and for a search engine or a pasted link's preview. The
 * browser takes the HTML over (`main.tsx`).
 *
 * `prerenderToNodeStream` waits for every page fetched later (the routes'
 * `lazyRetry`) before it answers, where `renderToString` would write the
 * routes' blank fallback.
 */
import { prerenderToNodeStream } from "react-dom/static";
import { StaticRouter } from "react-router-dom";
import WebsiteRoutes from "@/website/WebsiteRoutes";
import { described } from "@/website/pageDescriptions";
import { SITE_PAGES as PAGES } from "@/website/sitePages";

export {
  NOT_FOUND_TITLE,
  PAGE_ALIASES,
  canonicalUrl,
} from "@/website/sitePages";
export { BEFORE_RELEASE } from "@/website/switches";

/** Every page, with the description only its HTML carries. */
export const SITE_PAGES = PAGES.map(described);

/**
 * The HTML inside `#root` for the page at `path`. A page that throws while
 * it is drawn would otherwise come out as the routes' blank fallback with
 * no error at all (React hands it to the browser to retry), so any error
 * fails the build here instead.
 */
export async function renderPage(path: string): Promise<string> {
  const errors: unknown[] = [];
  const { prelude } = await prerenderToNodeStream(
    <StaticRouter location={path}>
      <WebsiteRoutes />
    </StaticRouter>,
    {
      onError: (error) => void errors.push(error),
      // React writes a large part it fetched later into a hidden box at the
      // end of the page and moves it with a script in the HTML, which the
      // site's policy refuses: the part would be missing with no script.
      progressiveChunkSize: Number.POSITIVE_INFINITY,
    }
  );
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk));
  if (errors.length > 0) {
    throw new Error(`${path} failed to draw: ${String(errors[0])}`, {
      cause: errors[0],
    });
  }
  return Buffer.concat(chunks).toString("utf8");
}
