import type { SitePageKey } from "@/website/sitePages";

/**
 * Where each of the website's pages lives, for the routes
 * (`WebsiteRoutes`, each behind `lazyRetry`), for the first script, which
 * fetches the page on screen before it takes over that page's HTML
 * (`main.tsx`), so the visitor never sees the routes' blank fallback, and
 * for the build, which reads this file to link each page's own styles and
 * script from its HTML (`scripts/website/pageChunks.ts`): keep one page a
 * line, `key: () => import("…")`. The 404 is in the first script and has no
 * entry.
 *
 * The three pages behind the owner's switch are left out of the build
 * whole while it is off: `import.meta.env.VITE_WEB_ACCOUNT` is read here,
 * and not through `switches.ts`, so the bundler sees a constant.
 */
export const WEBSITE_PAGE_MODULES = {
  home: () => import("@/website/pages/Home"),
  lifting: () => import("@/website/pages/Lifting"),
  running: () => import("@/website/pages/Running"),
  food: () => import("@/website/pages/Food"),
  social: () => import("@/website/pages/Social"),
  pro: () => import("@/website/pages/Pro"),
  racePlans: () => import("@/website/pages/RacePlans"),
  first5k: () => import("@/website/pages/RacePlanFirst5k"),
  plan5k: () => import("@/website/pages/RacePlan5k"),
  plan10k: () => import("@/website/pages/RacePlan10k"),
  planHalf: () => import("@/website/pages/RacePlanHalf"),
  planMarathon: () => import("@/website/pages/RacePlanMarathon"),
  hybrid: () => import("@/website/pages/Hybrid"),
  history: () => import("@/website/pages/BringYourHistory"),
  tools: () => import("@/website/pages/tools/Tools"),
  toolPace: () => import("@/website/pages/tools/PaceCalculator"),
  toolMax: () => import("@/website/pages/tools/OneRepMax"),
  toolCalories: () => import("@/website/pages/tools/CalorieCalculator"),
  toolPlates: () => import("@/website/pages/tools/PlateCalculator"),
  help: () => import("@/website/pages/Help"),
  about: () => import("@/website/pages/About"),
  press: () => import("@/website/pages/Press"),
  support: () => import("@/website/pages/Support"),
  privacy: () => import("@/pages/PrivacyPolicy"),
  terms: () => import("@/pages/TermsOfService"),
  post: () => import("@/pages/PublicPost"),
  card: () => import("@/website/pages/SharedCard"),
} satisfies Record<
  Exclude<SitePageKey, WebAccountPage> | "post" | "card",
  () => Promise<unknown>
>;

export type WebAccountPage = "proInfo" | "proBuy" | "account";

/** The pages behind the owner's switch, or null while it is off. */
export const WEB_ACCOUNT_MODULES =
  import.meta.env.VITE_WEB_ACCOUNT === "on"
    ? ({
        proInfo: () => import("@/website/pages/ProInformation"),
        proBuy: () => import("@/website/pages/Buy"),
        account: () => import("@/website/pages/Account"),
      } satisfies Record<WebAccountPage, () => Promise<unknown>>)
    : null;

/** Fetches the page `key` draws, so it is there before the routes ask. */
export function loadPage(
  key: SitePageKey | "post" | "card"
): Promise<unknown> | null {
  if (key === "proInfo" || key === "proBuy" || key === "account")
    return WEB_ACCOUNT_MODULES?.[key]() ?? null;
  return WEBSITE_PAGE_MODULES[key]();
}
