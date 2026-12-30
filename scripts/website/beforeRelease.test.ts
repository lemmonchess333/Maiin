/**
 * The HTML the workflow publishes until the owner says the app is out
 * (`VITE_BEFORE_RELEASE=on`), every page and the 404 as the build writes
 * them: nothing in a page, its head or its line for a browser without
 * scripts leads to a listing that does not open.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_STORE_ID, beforeReleaseTemplate } from "./pageHtml";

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
    }
  );

  it(
    "they lead there once it is released",
    { timeout: WHOLE_SITE_MS },
    async () => {
      for (const [path, html] of await written("")) {
        expect(html, path).toContain(APP_STORE_ID);
        expect(html, path).not.toContain("not on the App Store yet");
      }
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
