/**
 * The HTML each page is written into at build time (`pageHtml.ts`): its
 * head is its own, its body is the page drawn, and Home keeps no
 * canonical address, because Home's HTML is also the page a shared post
 * and every other address arrive on.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { PRO_PLANS } from "@/lib/proPlans";
import { APP_STORE_URL, PUBLIC_APP_ORIGIN } from "@/lib/publicLinks";
import { described } from "@/website/pageDescriptions";
import {
  canonicalUrl,
  sitePage as pageOf,
  sitePagesWith as pagesWith,
  SITE_PAGES as PAGES,
  type SitePageKey,
} from "@/website/sitePages";
import {
  APP_STORE_ID,
  SITE_ORIGIN,
  fillNotFound,
  fillPage,
  robotsTxt,
  sitemapXml,
} from "./pageHtml";
import { importGraph } from "./importGraph";
import { chunksOf, pageFiles } from "./pageChunks";
import { structuredData } from "./structuredData";
import { WEBSITE_ENTRY } from "./websiteEntry";
import { scopedTo } from "./websiteStyles";

// As the build has them, each with its description.
const SITE_PAGES = PAGES.map(described);
const sitePage = (key: SitePageKey) => described(pageOf(key));
const sitePagesWith = (webAccount: boolean) =>
  pagesWith(webAccount).map(described);

const TEMPLATE = `<!doctype html>
<html lang="en-GB">
  <head>
    <meta name="description" content="The shell's line." />
    <meta property="og:title" content="Tropos" />
    <meta name="twitter:card" content="summary" />
    <title>Tropos</title>
  </head>
  <body><div id="root"></div></body>
</html>`;

describe("fillPage", () => {
  it("writes a page's own head and its drawing", () => {
    const page = sitePage("lifting");
    const html = fillPage(
      TEMPLATE,
      page,
      "<main>drawn</main>",
      canonicalUrl(page)
    );
    expect(html).toContain(`<title>${page.title}</title>`);
    expect(html).toContain(
      '<link rel="canonical" href="https://troposfit.com/lifting" />'
    );
    expect(html).toContain(
      '<meta property="og:image" content="https://troposfit.com/og/lifting.jpg" />'
    );
    expect(html).toContain(
      '<div id="root" data-page="lifting"><main>drawn</main></div>'
    );
    // The shell's own lines are gone, not doubled.
    expect(html).not.toContain("The shell's line.");
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(html.match(/property="og:title"/g)).toHaveLength(1);
  });

  it("gives every page but Home Safari's Smart App Banner, once", () => {
    for (const page of SITE_PAGES.filter((p) => p.path !== "/")) {
      const html = fillPage(TEMPLATE, page, "", canonicalUrl(page));
      expect(html.split('name="apple-itunes-app"'), page.path).toHaveLength(2);
      expect(html).toContain(
        `<meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}" />`
      );
    }
    expect(APP_STORE_URL).toBe(`https://apps.apple.com/app/id${APP_STORE_ID}`);
  });

  it("gives Home no canonical address and no banner, which a shared post's page adds itself", () => {
    const page = sitePage("home");
    const html = fillPage(TEMPLATE, page, "", canonicalUrl(page));
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain("apple-itunes-app");
    expect(html).toContain(
      'property="og:url" content="https://troposfit.com/"'
    );
  });

  it("escapes what it writes into an attribute, and keeps a $ in the page", () => {
    const page = { ...sitePage("pro"), title: 'Pro "for" <you>' };
    const html = fillPage(
      TEMPLATE,
      page,
      "<p>$1 &amp; $&</p>",
      canonicalUrl(page)
    );
    expect(html).toContain("<title>Pro &quot;for&quot; &lt;you&gt;</title>");
    expect(html).toContain("<p>$1 &amp; $&</p>");
  });

  it("replaces website.html's own head, not adds to it", () => {
    // The real page, as Vite writes it out as index.html: its tags must be
    // the shape PREVIEW_META removes, or every page ships two of each.
    const real = readFileSync(`${process.cwd()}/website.html`, "utf8");
    const page = sitePage("running");
    const html = fillPage(real, page, "<main>drawn</main>", canonicalUrl(page));
    for (const tag of [
      'name="description"',
      'property="og:title"',
      'property="og:image"',
      'name="twitter:card"',
    ]) {
      expect(html.split(tag), tag).toHaveLength(2);
    }
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain(`<title>${page.title}</title>`);
  });

  it("names the page's own styles and scripts, its language and its picture's words", () => {
    const page = sitePage("lifting");
    const html = fillPage(TEMPLATE, page, "", canonicalUrl(page), {
      css: ["/assets/Lifting.css"],
      js: ["/assets/Lifting.js"],
    });
    expect(html).toContain(
      '<link rel="stylesheet" crossorigin href="/assets/Lifting.css" />'
    );
    expect(html).toContain(
      '<link rel="modulepreload" fetchpriority="low" crossorigin href="/assets/Lifting.js" />'
    );
    expect(html).toContain('property="og:locale" content="en_GB"');
    expect(html).toContain(
      'property="og:image:alt" content="Two screens of the app: a barbell squat'
    );
  });

  it("asks for every script after the styles and the fonts", () => {
    const template = TEMPLATE.replace(
      "</head>",
      '<script type="module" crossorigin src="/assets/website.js"></script><link rel="modulepreload" crossorigin href="/assets/vendor.js"></head>'
    );
    const page = sitePage("lifting");
    for (const html of [
      fillPage(template, page, "", canonicalUrl(page), {
        js: ["/assets/Lifting.js"],
      }),
      fillNotFound(template, "No page", ""),
    ]) {
      const scripts = html.match(
        /<link rel="modulepreload"[^>]*>|<script type="module"[^>]*>/g
      );
      expect(scripts?.length).toBeGreaterThan(1);
      for (const tag of scripts ?? [])
        expect(tag.match(/fetchpriority="low"/g), tag).toHaveLength(1);
    }
  });

  it("lets the two pages that sign a person in reach Google and Firebase, and no other page", () => {
    const real = readFileSync(`${process.cwd()}/website.html`, "utf8");
    for (const page of sitePagesWith(true)) {
      const html = fillPage(real, page, "", "https://troposfit.com/x");
      const policy =
        /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(
          html
        )?.[1] ?? "";
      const rule = (name: string) =>
        new RegExp(`\\s${name} ([^;]+);`).exec(policy)?.[1];
      if (page.key === "proBuy" || page.key === "account") {
        expect(rule("script-src")).toBe("'self' https://apis.google.com");
        expect(rule("connect-src")).toMatch(
          /identitytoolkit\.googleapis\.com https:\/\/securetoken\.googleapis\.com$/
        );
        expect(rule("frame-src")).toBe("'self'");
        expect(html).toContain('<meta name="robots" content="noindex" />');
        expect(html).not.toContain("apple-itunes-app");
      } else {
        expect(rule("script-src"), page.path).toBe("'self'");
        expect(policy).not.toMatch(/google\.com|identitytoolkit|frame-src/);
        expect(html).not.toContain('content="noindex"');
      }
      expect(rule("object-src")).toBe("'none'");
    }
  });

  it("writes structured data that cannot close its own script", () => {
    const page = sitePage("about");
    const html = fillPage(TEMPLATE, page, "", canonicalUrl(page), {
      data: { name: "</script><b>" },
    });
    expect(html).toContain(
      '<script type="application/ld+json">{"name":"\\u003c/script>\\u003cb>"}</script>'
    );
  });

  it("refuses a template without one empty #root", () => {
    expect(() =>
      fillPage("<html></html>", sitePage("home"), "", PUBLIC_APP_ORIGIN)
    ).toThrow(/#root|root/);
  });
});

describe("fillNotFound", () => {
  it("writes the 404 with no preview, no canonical, and noindex", () => {
    const html = fillNotFound(
      TEMPLATE,
      "Page not found · Tropos",
      "<h1>x</h1>"
    );
    expect(html).toContain("<title>Page not found · Tropos</title>");
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toMatch(
      /og:|twitter:|name="description"|canonical|apple-itunes-app/
    );
    expect(html).toContain(
      '<div id="root" data-page="notFound"><h1>x</h1></div>'
    );
  });
});

describe("the sitemap and robots.txt", () => {
  it("names the site's own origin", () => {
    expect(SITE_ORIGIN).toBe(PUBLIC_APP_ORIGIN);
  });

  it("lists every page the table puts in it, once", () => {
    const xml = sitemapXml(SITE_PAGES, canonicalUrl);
    for (const page of SITE_PAGES.filter((p) => p.inSitemap)) {
      expect(xml.split(`<loc>${canonicalUrl(page)}</loc>`)).toHaveLength(2);
    }
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>/);
  });

  it("says when a page last changed where the build knows", () => {
    const xml = sitemapXml([sitePage("pro")], canonicalUrl, () => "2026-12-24");
    expect(xml).toContain(
      "<loc>https://troposfit.com/pro</loc><lastmod>2026-12-24</lastmod>"
    );
  });

  it("lets every address be read and names the sitemap", () => {
    expect(robotsTxt()).toBe(
      "User-agent: *\nAllow: /\n\nSitemap: https://troposfit.com/sitemap.xml\n"
    );
  });
});

describe("structuredData", () => {
  const pages = sitePagesWith(true);
  const data = (key: Parameters<typeof sitePage>[0]) =>
    JSON.stringify(structuredData(sitePage(key), pages));

  it("says nothing on Home, and never a rating or a set of questions", () => {
    expect(structuredData(sitePage("home"), pages)).toBeNull();
    for (const page of pages)
      expect(JSON.stringify(structuredData(page, pages))).not.toMatch(
        /"(aggregateRating|review)"|FAQPage|HowTo/
      );
  });

  it("gives Pro's prices as the app has them", () => {
    const pro = data("pro");
    for (const plan of PRO_PLANS)
      expect(pro).toContain(`"price":${String(plan.priceValue)}`);
    expect(pro).toContain('"price":0');
    expect(pro).toContain('"priceCurrency":"GBP"');
  });

  it("says where a plan and a calculator sit, by addresses the site has", () => {
    const paths = new Set(pages.map((p) => p.path));
    for (const key of ["plan10k", "toolPace"] as const) {
      const items = [...data(key).matchAll(/"item":"([^"]+)"/g)].map(
        (m) => new URL(m[1]).pathname
      );
      expect(items).toHaveLength(3);
      for (const path of items) expect(paths.has(path), path).toBe(true);
    }
    expect(data("about")).toContain('"@type":"Organization"');
  });
});

describe("the files each page needs", () => {
  it("finds a file for every page, and it is there", () => {
    const files = pageFiles(readFileSync("src/website/pageModules.ts", "utf8"));
    for (const { key } of sitePagesWith(true)) {
      expect(files[key], key).toBeDefined();
      expect(existsSync(files[key] ?? ""), files[key]).toBe(true);
    }
  });

  it("names what a page adds to the first script, and nothing twice", () => {
    const manifest = {
      "website.html": { file: "site.js", css: ["site.css"], imports: ["_v"] },
      _v: { file: "vendor.js" },
      "src/P.tsx": { file: "P.js", css: ["P.css"], imports: ["_part", "_v"] },
      _part: { file: "part.js", css: ["part.css", "site.css"] },
    };
    expect(chunksOf(manifest, "src/P.tsx", "website.html")).toEqual({
      css: ["P.css", "part.css"],
      js: ["P.js", "part.js"],
    });
    expect(() => chunksOf(manifest, "src/Q.tsx", "website.html")).toThrow(
      /src\/Q\.tsx/
    );
  });
});

describe("the website's stylesheet", () => {
  it("is made from the website's files, not the whole app's", () => {
    const css = scopedTo(readFileSync("src/index.css", "utf8"), [
      "/a/Home.tsx",
    ]);
    expect(css).toContain('@import "tailwindcss" source(none);');
    expect(css).toContain('@source "/a/Home.tsx";');
    expect(css).not.toMatch(/^@source "\.\.\/index\.html"/m);
    expect(() => scopedTo("body {}", [])).toThrow(/APP_SOURCES/);
  });

  it("ends in the website's own colours, which the app's never holds", () => {
    const app = readFileSync("src/index.css", "utf8");
    const palette = readFileSync("src/website/styles/palette.css", "utf8");
    expect(scopedTo(app, [], palette).endsWith(palette)).toBe(true);
    expect(app).not.toContain("palette.css");
  });
});

describe("importGraph", () => {
  const root = process.cwd();
  it("finds every page from the first script", () => {
    const { files } = importGraph(root, [WEBSITE_ENTRY]);
    const names = files.map((f) => f.replace(`${root}/`, ""));
    for (const file of Object.values(
      pageFiles(readFileSync("src/website/pageModules.ts", "utf8"))
    ))
      expect(names).toContain(file);
  });

  it("holds what every visit loads to React, the icons and class names", () => {
    // Home and the shell: no Firebase, no native bridge, no map, no
    // programme engine.
    const { files, packages } = importGraph(
      root,
      [WEBSITE_ENTRY, "src/website/pages/Home.tsx"],
      { lazy: false }
    );
    expect(packages).toEqual([
      "clsx",
      "lucide-react",
      "react",
      "react-dom",
      "react-router-dom",
    ]);
    expect(files.filter((f) => f.includes("/features/program/"))).toEqual([]);
  });
});
