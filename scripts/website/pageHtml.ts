/**
 * The HTML around a page drawn at build time (`prerender.ts`): the Hosting
 * build's index.html with the page in `#root` and the page's own head,
 * and the sitemap and robots.txt that list the pages. Plain functions, so
 * `pageHtml.test.ts` reads what they write without a build.
 */
import type { DescribedPage } from "../../src/website/pageDescriptions";
import type { SitePage } from "../../src/website/sitePages";

/** troposfit.com (`PUBLIC_APP_ORIGIN`), named here so this file needs
 *  nothing from the app. `pageHtml.test.ts` holds the two together. */
export const SITE_ORIGIN = "https://troposfit.com";

/** Tropos's App Store id (`APP_STORE_URL`), for Safari's Smart App
 *  Banner. `pageHtml.test.ts` holds the two together. */
export const APP_STORE_ID = "6762416918";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** The tags a search result and a pasted link read. The same family
 *  publicPostPage takes out of the page before it adds a post's own
 *  (functions/lib/publicPost.js, `PREVIEW_META`). */
const PREVIEW_META =
  /<meta\s+(?:name|property)="(?:description|og:[\w:]+|twitter:[\w:]+)"[^>]*>\s*/g;

const ROOT = '<div id="root"></div>';

const NOSCRIPT = /<noscript[\s\S]*?<\/noscript\s*>/g;

/**
 * The template for a build made before the App Store release: its line for
 * a browser without scripts, which every page carries, says the app isn't
 * out rather than lead to a listing that answers 404. Fails on a template
 * with no such line.
 */
export function beforeReleaseTemplate(template: string): string {
  if (template.match(NOSCRIPT)?.length !== 1)
    throw new Error("the template has no single <noscript>");
  return template.replace(
    NOSCRIPT,
    '<noscript><div style="padding: 2rem; text-align: center">Tropos is an iPhone app. It is not on the App Store yet.</div></noscript>'
  );
}

/**
 * What a page that signs a person in may reach, on top of the site's own
 * policy (`website.html`): Google's sign-in script, Firebase's two sign-in
 * services and its frame, which Hosting serves from this address. Those
 * pages alone have it (`SitePage.signsIn`), and links in and out of them
 * load the page whole, because a policy belongs to a document.
 */
export const SIGN_IN_POLICY: Readonly<Record<string, string>> = {
  "script-src": "https://apis.google.com",
  "connect-src":
    "https://identitytoolkit.googleapis.com https://securetoken.googleapis.com",
};

/** The template with the wider policy. Fails if the policy it widens has
 *  changed shape, rather than writing a page that cannot sign in. */
function widenPolicy(template: string): string {
  let html = template;
  for (const [directive, hosts] of Object.entries(SIGN_IN_POLICY)) {
    const before = html;
    html = html.replace(
      new RegExp(`(\\s${directive} [^;]+);`),
      (_, rule: string) => `${rule} ${hosts};`
    );
    if (html === before) throw new Error(`the page has no ${directive}`);
  }
  return html.replace(/(\s)object-src /, "$1frame-src 'self';$1object-src ");
}

/** What the build found for a page (`prerender.ts`). */
export interface PageFiles {
  /** Its own stylesheets and scripts, by their addresses. */
  css?: readonly string[];
  js?: readonly string[];
  /** Its JSON-LD (`structuredData.ts`). */
  data?: object | null;
  /** Built before the App Store release (`BEFORE_RELEASE`): no Smart App
   *  Banner for an app Safari cannot find. */
  beforeRelease?: boolean;
}

/**
 * `template` (the built index.html) as the page `page`: its title, its
 * description and preview tags, its canonical address unless it is Home,
 * Safari's Smart App Banner (Install, or Open where Tropos is on the
 * iPhone) unless it is Home, and `body`, the page drawn, in `#root`,
 * marked with the page's key so the browser knows it may take the HTML
 * over (`main.tsx`). Home's HTML is also the page a shared post arrives on,
 * and `publicPostPage` adds a banner of its own there that opens the post
 * (functions/lib/publicPost.js), so Home carries none to double it.
 */
export function fillPage(
  template: string,
  page: DescribedPage,
  body: string,
  canonical: string,
  files: PageFiles = {}
): string {
  if (template.split(ROOT).length !== 2) {
    throw new Error(`the template has no single ${ROOT}`);
  }
  const title = escapeHtml(page.title);
  const description = escapeHtml(page.description);
  const url = escapeHtml(canonical);
  const image = escapeHtml(SITE_ORIGIN + page.image);
  const tags = [
    `<meta name="description" content="${description}" />`,
    `<meta property="og:site_name" content="Tropos" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="en_GB" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escapeHtml(page.imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    ...(page.path === "/" ? [] : [`<link rel="canonical" href="${url}" />`]),
    // Not over a payment, nor for an app that isn't out.
    ...(page.path === "/" || page.signsIn || files.beforeRelease
      ? []
      : [`<meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}" />`]),
    ...(page.noindex ? [`<meta name="robots" content="noindex" />`] : []),
    ...(files.css ?? []).map(
      (href) => `<link rel="stylesheet" crossorigin href="${href}" />`
    ),
    ...(files.js ?? []).map(
      (href) =>
        `<link rel="modulepreload" fetchpriority="low" crossorigin href="${href}" />`
    ),
    ...(files.data
      ? [
          // "<" as its escape: nothing in the data can close the script.
          `<script type="application/ld+json">${JSON.stringify(files.data).replaceAll("<", "\\u003c")}</script>`,
        ]
      : []),
  ].join("\n    ");
  return scriptsLast(page.signsIn ? widenPolicy(template) : template)
    .replace(PREVIEW_META, "")
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${title}</title>`)
    .replace("</head>", () => `    ${tags}\n  </head>`)
    .replace(
      ROOT,
      () => `<div id="root" data-page="${page.key}">${body}</div>`
    );
}

/** Every script after the styles, the fonts and the first picture. The page
 *  reads whole without a script, and on a phone's connection forty of them
 *  at a stylesheet's priority held back the headline. */
function scriptsLast(template: string): string {
  return template
    .replaceAll(
      /<link rel="modulepreload"(?! fetchpriority)/g,
      '<link rel="modulepreload" fetchpriority="low"'
    )
    .replaceAll(
      /<script type="module"(?=[^>]*\ssrc=)(?! fetchpriority)/g,
      '<script type="module" fetchpriority="low"'
    );
}

/**
 * `template` as the 404, which Hosting serves with a 404 status for any
 * address firebase.json does not send elsewhere: the page drawn, its
 * title, no description, preview or canonical address, and a word to
 * search engines not to keep it.
 */
export function fillNotFound(
  template: string,
  title: string,
  body: string
): string {
  if (template.split(ROOT).length !== 2) {
    throw new Error(`the template has no single ${ROOT}`);
  }
  return scriptsLast(template)
    .replace(PREVIEW_META, "")
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
    .replace(
      "</head>",
      `    <meta name="robots" content="noindex" />\n  </head>`
    )
    .replace(ROOT, () => `<div id="root" data-page="notFound">${body}</div>`);
}

/** sitemap.xml: every page the table lists for it, by its canonical
 *  address, with the day it last changed where the build knows it. */
export function sitemapXml(
  pages: readonly SitePage[],
  canonicalUrl: (page: SitePage) => string,
  lastChanged: (page: SitePage) => string | null = () => null
): string {
  const urls = pages
    .filter((page) => page.inSitemap)
    .map((page) => {
      const day = lastChanged(page);
      return `  <url><loc>${escapeHtml(canonicalUrl(page))}</loc>${day ? `<lastmod>${day}</lastmod>` : ""}</url>`;
    });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

/** robots.txt: every address may be read, and where the sitemap is. A
 *  shared post stays readable: a link's preview is fetched by crawlers
 *  that obey this file. */
export function robotsTxt(): string {
  return [
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
    "",
  ].join("\n");
}
