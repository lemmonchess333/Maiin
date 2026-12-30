/**
 * The HTML the workflow publishes until the owner says the app is out
 * (`VITE_BEFORE_RELEASE=on`), every page and the 404 as the build writes
 * them: nothing in a page, its head or its line for a browser without
 * scripts leads to a listing that does not open.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_STORE_ID, beforeReleaseTemplate } from "./pageHtml";

const require = createRequire(import.meta.url);
type Serve = (
  req: { method: string; path: string },
  res: unknown,
  deps: { db: unknown; loadShell: () => Promise<string> }
) => Promise<void>;
const { servePublicPost } = require("../../functions/lib/publicPost") as {
  servePublicPost: Serve;
};
const { serveSharedCard } = require("../../functions/lib/sharedCardPage") as {
  serveSharedCard: Serve;
};
const { memoryFirestore } =
  require("../../functions/__tests__/helpers/memoryFirestore.cjs") as {
    memoryFirestore: (seed: Record<string, unknown>) => unknown;
  };

/** What the server sends for a shared link when Home's page is `home`. */
async function sharedPage(serve: Serve, path: string, home: string) {
  let sent = "";
  const res = {
    set: () => res,
    status: () => res,
    send: (body: string) => {
      sent = body;
      return res;
    },
  };
  await serve({ method: "GET", path }, res, {
    db: memoryFirestore({}),
    loadShell: async () => home,
  });
  return sent;
}

const SHARED_LINKS: [Serve, string][] = [
  [servePublicPost, "/activity/abc123"],
  [serveSharedCard, "/card/demoRunCard00000000001"],
];

/** Every page's HTML, put together as `prerender.ts` does. */
async function written(beforeRelease: string): Promise<[string, string][]> {
  vi.resetModules();
  vi.stubEnv("VITE_BEFORE_RELEASE", beforeRelease);
  const [server, { fillNotFound, fillPage }] = await Promise.all([
    import("@/website/prerender"),
    import("./pageHtml"),
  ]);
  const real = readFileSync(`${process.cwd()}/website.html`, "utf8");
  const template = server.BEFORE_RELEASE ? beforeReleaseTemplate(real) : real;
  const pages: [string, string][] = [];
  for (const page of server.SITE_PAGES)
    pages.push([
      page.path,
      fillPage(
        template,
        page,
        await server.renderPage(page.path),
        server.canonicalUrl(page),
        { beforeRelease: server.BEFORE_RELEASE }
      ),
    ]);
  pages.push([
    "/404",
    fillNotFound(template, "Page not found", await server.renderPage("/404")),
  ]);
  return pages;
}

/* Each of the two builds the whole site anew, modules and all: about a second
   on its own, and past the runner's 5 on a busy machine. */
const WHOLE_SITE_MS = 60_000;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the pages as they are published before the App Store release", () => {
  it(
    "no page leads to the listing or says the app can be had now",
    { timeout: WHOLE_SITE_MS },
    async () => {
      const pages = await written("on");
      expect(pages.length).toBe(12);
      for (const [path, html] of pages) {
        expect(html, path).not.toContain(APP_STORE_ID);
        expect(html, path).not.toMatch(
          /(Get it|Download|Get the app|free) on the App Store|is free to download|>\s*Free to download/i
        );
        expect(html, path).toMatch(
          /<noscript>[^]*It is not on the App Store yet\.[^]*<\/noscript>/
        );
      }
      // A shared post's page and a card's are Home's with a head of their
      // own, which the server writes.
      const home = pages.find(([path]) => path === "/")![1];
      for (const [serve, path] of SHARED_LINKS) {
        const html = await sharedPage(serve, path, home);
        expect(html, path).toContain('<meta name="robots" content="noindex"');
        expect(html, path).not.toContain(APP_STORE_ID);
      }
    }
  );

  it(
    "they lead there once it is released",
    { timeout: WHOLE_SITE_MS },
    async () => {
      const pages = await written("");
      for (const [path, html] of pages) {
        expect(html, path).toContain(APP_STORE_ID);
        expect(html, path).not.toContain("not on the App Store yet");
      }
      const home = pages.find(([path]) => path === "/")![1];
      for (const [serve, path] of SHARED_LINKS)
        expect(await sharedPage(serve, path, home), path).toContain(
          `<meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}, app-argument=https://troposfit.com${path}" />`
        );
    }
  );

  it("stops on a template whose line it cannot find", () => {
    expect(() => beforeReleaseTemplate("<html></html>")).toThrow(/noscript/);
  });

  it("is what the publishing workflow builds until APP_RELEASED is on", () => {
    const workflow = readFileSync(
      ".github/workflows/deploy-hosting.yml",
      "utf8"
    );
    const build = workflow.slice(workflow.indexOf("npm run build:hosting"));
    expect(build).toContain(
      "VITE_BEFORE_RELEASE: ${{ vars.APP_RELEASED != 'on' && 'on' || '' }}"
    );
  });
});
