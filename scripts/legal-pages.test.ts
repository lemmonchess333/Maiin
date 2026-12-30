/**
 * The public copies of the Privacy Policy and the Terms must say exactly
 * what the in-app pages say. Apple's reviewer reads the public copies;
 * the app's users read the pages. Why they are generated:
 * `scripts/legal-pages/staticPage.ts`. To fix a failure here, run
 * `npm run legal:sync`.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import PrivacyPolicy from "../src/pages/PrivacyPolicy";
import TermsOfService from "../src/pages/TermsOfService";
import { canonicalUrl, sitePage } from "../src/website/sitePages";
import {
  readable,
  rebuildPage,
  renderStaticBody,
} from "./legal-pages/staticPage";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/* The app's build copies these three files too, so the GitHub Pages preview
   carries them beside troposfit.com's, and only its own page asks search
   engines to leave it out. */
describe("the page a search shows", () => {
  it.each(["privacy", "terms", "support"] as const)(
    "is troposfit.com's, whichever copy of %s was read",
    (name) => {
      const html = readFileSync(
        resolve(root, `public/legal/${name}.html`),
        "utf8"
      );
      const head = html.slice(0, html.indexOf("</head>"));
      expect(
        [...head.matchAll(/<link rel="canonical" href="([^"]+)" \/>/g)].map(
          (match) => match[1]
        )
      ).toEqual([canonicalUrl(sitePage(name))]);
    }
  );
});

describe.each([
  { file: "public/legal/privacy.html", page: PrivacyPolicy },
  { file: "public/legal/terms.html", page: TermsOfService },
])("$file", ({ file, page }) => {
  const committed = readFileSync(resolve(root, file), "utf8");
  const fresh = rebuildPage(committed, renderStaticBody(page));

  it("says what the in-app page says", () => {
    expect(
      readable(committed).words,
      `${file} is out of date: run npm run legal:sync`
    ).toBe(readable(fresh).words);
  });

  it("links where the in-app page links", () => {
    expect(readable(committed).links).toEqual(readable(fresh).links);
  });

  it("points in-app links at the other static pages", () => {
    // A "/terms" left in the static copy would resolve against the
    // host's root, which is not where the copies are served from.
    for (const href of readable(fresh).links) {
      expect(href).not.toMatch(/^\/(privacy|terms|support)$/);
    }
  });
});
