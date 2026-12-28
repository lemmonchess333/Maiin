/**
 * Draws each of troposfit.com's pages into its own HTML after the Hosting
 * build (`npm run build:hosting`; the website’s design (#3428), "How it is
 * built"). The website is React, so without this every address would
 * answer with an empty page that a script fills in: slow on a phone's
 * first visit, and blank to a link's preview and to any search engine
 * that does not run scripts.
 *
 * It builds `src/website/prerender.tsx` for the server, renders each page
 * in `SITE_PAGES`, and writes it into the Hosting build's own index.html
 * with that page's title, description, canonical address and preview
 * tags: Home over `dist/index.html`, every other page as
 * `dist/<page>/index.html`, which firebase.json's `trailingSlash: false`
 * serves at `/<page>`. Each names its own stylesheet and scripts
 * (`pageChunks.ts`), so it is drawn whole before any script has run, and
 * tells a search engine what it is (`structuredData.ts`). Then the 404 (`404.html`, which Hosting serves with
 * a 404 status), sitemap.xml, robots.txt and the preview pictures
 * (`src/website/og/`).
 *
 * `dist/index.html` stays the page Hosting sends for every address of the
 * app's own (firebase.json's last rewrite) and the page publicPostPage
 * fills with a shared post (functions/lib/publicPost.js), so it keeps no
 * canonical address: a post's page would otherwise name Home as itself.
 */
import { build } from "vite";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { DescribedPage } from "../../src/website/pageDescriptions";
import type { SitePage, SitePageKey } from "../../src/website/sitePages";
import { chunksOf, pageFiles, type Manifest } from "./pageChunks";
import {
  beforeReleaseTemplate,
  fillNotFound,
  fillPage,
  robotsTxt,
  sitemapXml,
} from "./pageHtml";
import { structuredData } from "./structuredData";
import { WEBSITE_HTML } from "./websiteEntry";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dist = join(root, "dist");
// Beside the pages and gone when they are written, so two checkouts that
// share one node_modules can build at once.
const serverOut = join(dist, ".server");

if (process.env.HOSTING_TARGET !== "firebase") {
  throw new Error(
    "prerender.ts draws the Hosting build: run it with HOSTING_TARGET=firebase after `vite build`."
  );
}

await build({
  root,
  logLevel: "warn",
  build: {
    ssr: "src/website/prerender.tsx",
    outDir: serverOut,
    emptyOutDir: true,
    copyPublicDir: false,
    minify: false,
  },
});

const server = (await import(
  pathToFileURL(join(serverOut, "prerender.js")).href
)) as {
  renderPage: (path: string) => Promise<string>;
  SITE_PAGES: readonly DescribedPage[];
  NOT_FOUND_TITLE: string;
  canonicalUrl: (page: SitePage) => string;
  PAGE_ALIASES: Readonly<Record<string, SitePageKey>>;
  BEFORE_RELEASE: boolean;
};

/** A page drawn whole: one headline, no part React left for the browser to
 *  draw again (`<!--$!-->`, a boundary that failed), and none it wrote at
 *  the end for a script in the HTML to move into place (`<template`), which
 *  the site's policy refuses to run. */
function assertDrawn(path: string, body: string): void {
  if (
    /<!--\$!-->|<template[\s>]/.test(body) ||
    body.match(/<h1[\s>]/g)?.length !== 1
  ) {
    throw new Error(`prerender: ${path} did not draw whole`);
  }
}

// The build's own list of its files, which nothing on the site reads.
const manifestDir = join(dist, ".vite");
const manifest = JSON.parse(
  readFileSync(join(manifestDir, "manifest.json"), "utf8")
) as Manifest;
rmSync(manifestDir, { recursive: true });
const sources = pageFiles(
  readFileSync(join(root, "src/website/pageModules.ts"), "utf8")
);

/** The page's file in `src/`. */
function sourceOf(page: SitePage): string {
  const file = sources[page.key];
  if (!file) throw new Error(`pageModules.ts has no line for ${page.key}`);
  return file;
}

function chunksFor(page: SitePage) {
  const { css, js } = chunksOf(manifest, sourceOf(page), WEBSITE_HTML);
  return { css: css.map((f) => `/${f}`), js: js.map((f) => `/${f}`) };
}

const og = join(root, "src/website/og");

/** The day the page's file last changed, or null in a checkout without the
 *  history to say. */
const whole =
  execFileSync("git", ["rev-parse", "--is-shallow-repository"], {
    cwd: root,
    encoding: "utf8",
  }).trim() === "false";
function lastChanged(page: SitePage): string | null {
  if (!whole) return null;
  const day = execFileSync(
    "git",
    ["log", "-1", "--format=%cs", "--", sourceOf(page)],
    { cwd: root, encoding: "utf8" }
  ).trim();
  return day === "" ? null : day;
}

function writePage(path: string, html: string): void {
  const file =
    path === "/"
      ? join(dist, "index.html")
      : join(dist, path.slice(1), "index.html");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

const { BEFORE_RELEASE: beforeRelease } = server;
const built = readFileSync(join(dist, "index.html"), "utf8");
const template = beforeRelease ? beforeReleaseTemplate(built) : built;
for (const page of server.SITE_PAGES) {
  const body = await server.renderPage(page.path);
  assertDrawn(page.path, body);
  const html = fillPage(template, page, body, server.canonicalUrl(page), {
    ...chunksFor(page),
    data: structuredData(page, server.SITE_PAGES, beforeRelease),
    beforeRelease,
  });
  writePage(page.path, html);
  // An older address of the same page, where its own HTML is needed: the
  // pages that sign in have a policy Home's HTML does not.
  for (const [alias, key] of Object.entries(server.PAGE_ALIASES))
    if (key === page.key && page.signsIn) writePage(alias, html);
  // firebase.json sends the old web app's Account to /account's file. With
  // the web account off that page is not built, so Home stands there, as it
  // does at the rest of Settings.
  if (page.key === "home" && !server.PAGE_ALIASES["/settings/account"])
    writePage("/settings/account", html);
}
// The 404. Any address with no page here and none of the app's own draws
// it, with a 404 status.
const notFound = await server.renderPage("/404");
assertDrawn("/404", notFound);
writeFileSync(
  join(dist, "404.html"),
  fillNotFound(template, server.NOT_FOUND_TITLE, notFound)
);

writeFileSync(
  join(dist, "sitemap.xml"),
  sitemapXml(server.SITE_PAGES, server.canonicalUrl, lastChanged)
);
writeFileSync(join(dist, "robots.txt"), robotsTxt());

rmSync(serverOut, { recursive: true });

mkdirSync(join(dist, "og"), { recursive: true });
for (const name of readdirSync(og)) {
  if (name.endsWith(".jpg"))
    copyFileSync(join(og, name), join(dist, "og", name));
}

console.log(
  `prerender: ${server.SITE_PAGES.length} pages, sitemap.xml, robots.txt`
);
