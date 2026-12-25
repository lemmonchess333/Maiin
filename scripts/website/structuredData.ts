/**
 * What a page tells a search engine it is, as JSON-LD (the website's
 * design, "JSON-LD"): the site's name on About, the app and its prices on
 * Pro, a calculator on each calculator, and where a plan or a calculator
 * sits. No rating, because the App Store has none to quote, and no
 * questions-and-answers or how-to markup, which search engines no longer
 * draw for a site like this. Every figure comes from the app's own plans.
 */
import type { DescribedPage } from "../../src/website/pageDescriptions";
import type { SitePage } from "../../src/website/sitePages";
import { PRO_PLANS } from "../../src/lib/proPlans";
import { APP_STORE_ID, SITE_ORIGIN } from "./pageHtml";

const ORGANIZATION = {
  "@type": "Organization",
  "@id": `${SITE_ORIGIN}/#organization`,
  name: "Tropos",
  url: `${SITE_ORIGIN}/`,
  logo: `${SITE_ORIGIN}/icons/icon-512x512.png`,
  email: "support@troposfit.com",
};

const nameOf = (page: SitePage) => page.title.replace(/ · Tropos$/, "");

/** Home, the page's section, the page. */
function breadcrumb(page: SitePage, section: SitePage, sectionName: string) {
  const steps = [
    ["Tropos", `${SITE_ORIGIN}/`],
    [sectionName, SITE_ORIGIN + section.path],
    [nameOf(page), SITE_ORIGIN + page.path],
  ];
  return {
    "@type": "BreadcrumbList",
    itemListElement: steps.map(([name, item], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item,
    })),
  };
}

/** The page's objects, or none. `pages` finds the section it is in. Before
 *  the App Store release there is no app to list and nothing on offer. */
export function structuredData(
  page: DescribedPage,
  pages: readonly SitePage[],
  beforeRelease = false
): object | null {
  const graph: object[] = [];
  const section = (key: SitePage["key"], name: string) => {
    const parent = pages.find((p) => p.key === key);
    if (parent) graph.push(breadcrumb(page, parent, name));
  };
  switch (page.structured) {
    case "organization":
      graph.push(ORGANIZATION);
      break;
    case "app":
      if (beforeRelease) break;
      graph.push({
        "@type": "SoftwareApplication",
        name: "Tropos",
        applicationCategory: "HealthApplication",
        operatingSystem: "iOS",
        description: page.description,
        url: `https://apps.apple.com/app/id${APP_STORE_ID}`,
        offers: [
          { price: 0, name: "Free" },
          ...PRO_PLANS.map((plan) => ({
            price: plan.priceValue,
            name: `Tropos Pro, ${plan.label.toLowerCase()}`,
          })),
        ].map((offer) => ({
          "@type": "Offer",
          ...offer,
          priceCurrency: "GBP",
        })),
      });
      break;
    case "tool":
      graph.push({
        "@type": "WebApplication",
        name: nameOf(page),
        description: page.description,
        url: SITE_ORIGIN + page.path,
        applicationCategory: "HealthApplication",
        operatingSystem: "Any",
        offers: { "@type": "Offer", price: 0, priceCurrency: "GBP" },
      });
      section("tools", "Calculators");
      break;
    case "plan":
      section("racePlans", "Race plans");
      break;
  }
  return graph.length > 0
    ? { "@context": "https://schema.org", "@graph": graph }
    : null;
}
