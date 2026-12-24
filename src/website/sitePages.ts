/**
 * troposfit.com's pages, from the website’s design: each page's address,
 * its title and description, the picture a pasted link shows, whether it
 * is in the sitemap, and which of the header's links it belongs under. One
 * table, read by the routes, by the build step that writes each page out as
 * its own HTML (`scripts/website/prerender.ts`) and by the sitemap, so a
 * page cannot be in one and missing from another.
 *
 * Addresses have no trailing slash: firebase.json's `trailingSlash: false`
 * serves `/lifting` from `lifting/index.html` and sends `/lifting/` there.
 *
 * The three pages that take card payments and manage them (`webAccount`)
 * are in the table only with the owner's switch (`switches.ts`).
 */
import { PUBLIC_APP_ORIGIN } from "@/lib/publicLinks";
import { PRO_PLANS, TRIAL_DAYS, findPlan } from "@/lib/proPlans";
import { PLAN_WEEKS, RACE_COUNT } from "@/website/siteFigures";
import { WEB_ACCOUNT } from "@/website/switches";

export type SitePageKey =
  | "home"
  | "lifting"
  | "running"
  | "food"
  | "social"
  | "pro"
  | "racePlans"
  | "first5k"
  | "plan5k"
  | "plan10k"
  | "planHalf"
  | "planMarathon"
  | "hybrid"
  | "history"
  | "tools"
  | "toolPace"
  | "toolMax"
  | "toolCalories"
  | "toolPlates"
  | "help"
  | "about"
  | "press"
  | "support"
  | "privacy"
  | "terms"
  | "proInfo"
  | "proBuy"
  | "account";

/** The header's five links. A page lights the one it belongs under. */
export type SiteSection = "lifting" | "running" | "food" | "racePlans" | "pro";

export interface SitePage {
  key: SitePageKey;
  /** The address, from the root, without a trailing slash ("/" for Home). */
  path: string;
  /** The browser tab's title. */
  title: string;
  /** The search result's and a pasted link's line, 160 characters or fewer. */
  description: string;
  /** A pasted link's picture, 1200 x 630, under `/og/`. The build uses
   *  Home's until the page's own file is there (`previewPicture`). */
  image: string;
  /** What that picture shows, for someone who cannot see it. */
  imageAlt: string;
  /** Listed in sitemap.xml. */
  inSitemap: boolean;
  section?: SiteSection;
  /** The page this one is a copy of, which its canonical address names. */
  copyOf?: SitePageKey;
  /** Kept out of search. */
  noindex?: boolean;
  /** What the page tells a search engine it is
   *  (`scripts/website/structuredData.ts`). */
  structured?: "organization" | "app" | "tool" | "plan";
  /** Exists only with the owner's switch (`WEB_ACCOUNT`). */
  webAccount?: boolean;
  /** Signs a person in, so its policy allows Google and Apple's sign-in
   *  (`scripts/website/pageHtml.ts`). */
  signsIn?: boolean;
}

const YEARLY = findPlan(PRO_PLANS, "yearly").price;
const MONTHLY = findPlan(PRO_PLANS, "monthly").price;

type Row = Omit<SitePage, "image" | "imageAlt" | "inSitemap"> & {
  image?: string;
  inSitemap?: boolean;
};

const ROWS: readonly Row[] = [
  {
    key: "home",
    path: "/",
    title: "Tropos: lifting, running and food in one plan",
    description:
      "Tropos plans your lifting and running week together and works out a daily calorie target. Race plans, a workout log and a food log in one iPhone app.",
  },
  {
    key: "lifting",
    path: "/lifting",
    section: "lifting",
    title: "Lifting: a plan that starts from your last session · Tropos",
    description:
      "A lifting plan for 2 to 6 days a week, over 150 drawn exercises, warm-up sets, a plate calculator and a map of the muscles you’ve worked.",
  },
  {
    key: "running",
    path: "/running",
    section: "running",
    title: "Running: race plans, paces and GPS runs · Tropos",
    description:
      "Race plans built back from race day, paces set from your last 10K, GPS runs with splits, and a plan for the day itself. Free 5K and 10K plans.",
  },
  {
    key: "food",
    path: "/food",
    section: "food",
    title: "Food: calories and macros beside your training · Tropos",
    description:
      "A daily calorie target with protein, carbs and fat. Log by typing, searching or scanning a barcode, free. Photo logging is part of Pro.",
  },
  {
    key: "social",
    path: "/social",
    title: "Train together: Circles, Spaces and challenges · Tropos",
    description: `Circles of up to 8 with meet-ups, Spaces for ${RACE_COUNT} races, challenges with medals, and a weekly league scored against your own plan.`,
  },
  {
    key: "pro",
    path: "/pro",
    section: "pro",
    structured: "app",
    title: "Tropos Pro: what it adds and what it costs",
    description: `Tropos Pro is ${MONTHLY} a month or ${YEARLY} a year, with ${TRIAL_DAYS} days free. See what Pro adds, what stays free and how to cancel.`,
  },
  {
    key: "racePlans",
    path: "/race-plans",
    section: "racePlans",
    title: "Race training plans from 5K to 100K · Tropos",
    description:
      "See every week of a 5K, 10K, half marathon or marathon plan before you download. Printed from Tropos, with lifting on the same week.",
  },
  {
    key: "first5k",
    path: "/race-plans/first-5k",
    section: "racePlans",
    structured: "plan",
    title: "First 5K plan: from walking to 30 min of running · Tropos",
    description:
      "Nine stages, from one-minute runs with walks to 30 minutes without a break. You move on when you’ve done two of a stage’s three runs.",
  },
  {
    key: "plan5k",
    path: "/race-plans/5k",
    section: "racePlans",
    structured: "plan",
    title: `5K training plan, ${PLAN_WEEKS["5k"]} weeks with lifting · Tropos`,
    description: `An ${PLAN_WEEKS["5k"]}-week 5K plan with three runs and two lifts a week, printed from Tropos. Free in the app, from the first week to race day.`,
  },
  {
    key: "plan10k",
    path: "/race-plans/10k",
    section: "racePlans",
    structured: "plan",
    title: `10K training plan, ${PLAN_WEEKS["10k"]} weeks with lifting · Tropos`,
    description: `A ${PLAN_WEEKS["10k"]}-week 10K plan with three runs and two lifts a week, printed from Tropos. Free in the app, from the first week to race day.`,
  },
  {
    key: "planHalf",
    path: "/race-plans/half-marathon",
    section: "racePlans",
    structured: "plan",
    title: `Half marathon training plan, ${PLAN_WEEKS.half} weeks with lifting · Tropos`,
    description: `A ${PLAN_WEEKS.half}-week half marathon plan with four runs and two lifts a week, printed from Tropos. Every session, with its pace. The first week is free.`,
  },
  {
    key: "planMarathon",
    path: "/race-plans/marathon",
    section: "racePlans",
    structured: "plan",
    title: `Marathon training plan, ${PLAN_WEEKS.marathon} weeks with lifting · Tropos`,
    description: `A ${PLAN_WEEKS.marathon}-week marathon plan with four runs and two lifts a week, printed from Tropos. Every session, with its pace. The first week is free.`,
  },
  {
    key: "hybrid",
    path: "/hybrid",
    title: "Hybrid training: lifting and running on one plan · Tropos",
    description:
      "A lifting split and a race plan on the same week. See a real week, what the research says about doing both, and what Tropos moves when life does.",
  },
  {
    key: "history",
    path: "/bring-your-history",
    title: "Import from Strava, Garmin, Hevy and MyFitnessPal files · Tropos",
    description:
      "Move your runs, lifts, weight and meals into Tropos from the files other apps export, and take everything out again when you like.",
  },
  {
    key: "tools",
    path: "/tools",
    title: "Free running, lifting and calorie calculators · Tropos",
    description:
      "Free calculators for running paces, race times, one-rep max, calories and plates. The same sums the app uses, and nothing you type is sent anywhere.",
  },
  {
    key: "toolPace",
    path: "/tools/pace-calculator",
    structured: "tool",
    title: "Running pace calculator with race times · Tropos",
    description:
      "Enter a recent race and get your easy, tempo and interval paces, times for 5K to marathon, and even or faster-finish splits.",
  },
  {
    key: "toolMax",
    path: "/tools/one-rep-max",
    structured: "tool",
    title: "One-rep max calculator that shows its range · Tropos",
    description:
      "Work out your one-rep max from a set. The range widens as reps go up, and past 15 reps there is no answer, because nobody can know it.",
  },
  {
    key: "toolCalories",
    path: "/tools/calorie-calculator",
    structured: "tool",
    title: "Calorie and macro calculator for training · Tropos",
    description:
      "Estimate your daily calories, protein, carbs and fat from your age, height, weight and training. For healthy adults, with its limits stated.",
  },
  {
    key: "toolPlates",
    path: "/tools/plate-calculator",
    structured: "tool",
    title: "Plate calculator with warm-up sets, kg and lb · Tropos",
    description:
      "See which plates go on each side of the bar, in kg or lb, and the warm-up sets on the way to your working weight.",
  },
  {
    key: "help",
    path: "/help",
    title: "Help · Tropos",
    description:
      "Answers about your plan, runs, lifts, food, Pro and your account, and how to reach us.",
  },
  {
    key: "about",
    path: "/about",
    structured: "organization",
    title: "About Tropos",
    description:
      "Why lifting, running and food share one plan, how Tropos treats you and your data, and who runs it.",
  },
  {
    key: "press",
    path: "/press",
    title: "Press kit · Tropos",
    description:
      "Screens, the logo and facts about Tropos, an iPhone app that plans lifting, running and food together. Free to use in a story about the app.",
  },
  {
    // The App Store listing's Support address: Help, opened at how to
    // reach us.
    key: "support",
    path: "/support",
    copyOf: "help",
    inSitemap: false,
    image: "/og/help.jpg",
    title: "Support · Tropos",
    description:
      "Get help with Tropos: how to reach support, what to send with a problem and what to do when you can’t sign in.",
  },
  {
    key: "privacy",
    path: "/privacy",
    image: "/og/home.jpg",
    title: "Privacy Policy · Tropos",
    description:
      "How Tropos collects, uses and protects your data, and the choices you have.",
  },
  {
    key: "terms",
    path: "/terms",
    image: "/og/home.jpg",
    title: "Terms of Service · Tropos",
    description:
      "The terms for using Tropos and Tropos Pro: your account, subscriptions, what you post and what each side is responsible for.",
  },
  {
    key: "proInfo",
    path: "/pro/information",
    section: "pro",
    webAccount: true,
    title: "Buying Tropos Pro on this website · Tropos",
    description:
      "The full information before you pay for Tropos Pro by card in the UK: price, renewal, cancelling, refunds, who sells it and where to write.",
  },
  {
    key: "proBuy",
    path: "/pro/buy",
    section: "pro",
    webAccount: true,
    signsIn: true,
    noindex: true,
    inSitemap: false,
    image: "/og/pro.jpg",
    title: "Get Pro on the web · Tropos",
    description:
      "Buy a year of Tropos Pro by card in the UK, for the account you already use in the iPhone app.",
  },
  {
    key: "account",
    path: "/account",
    webAccount: true,
    signsIn: true,
    noindex: true,
    inSitemap: false,
    image: "/og/pro.jpg",
    title: "Your subscription · Tropos",
    description:
      "See and cancel the Tropos Pro subscription you bought by card on this website.",
  },
];

/** A page's picture is named after its address: `/race-plans/10k` has
 *  `/og/race-plans-10k.jpg`. */
function pictureOf(path: string): string {
  const name = path === "/" ? "home" : path.slice(1).replaceAll("/", "-");
  return `/og/${name}.jpg`;
}

/** The pages there are, with the owner's switch off or on. */
export function sitePagesWith(webAccount: boolean): readonly SitePage[] {
  return ROWS.filter((row) => webAccount || !row.webAccount).map((row) => ({
    inSitemap: true,
    image: pictureOf(row.path),
    imageAlt: `Tropos. ${row.title.replace(/ · Tropos$/, "")}`,
    ...row,
  }));
}

export const SITE_PAGES: readonly SitePage[] = sitePagesWith(WEB_ACCOUNT);

/** The page with this key. */
export function sitePage(key: SitePageKey): SitePage {
  const page = SITE_PAGES.find((p) => p.key === key);
  if (!page) throw new Error(`No site page ${key}`);
  return page;
}

/** A page's full address, as a search engine and a pasted link name it: its
 *  own, or that of the page it is a copy of. */
export function canonicalUrl(page: SitePage): string {
  const { path } = page.copyOf ? sitePage(page.copyOf) : page;
  return path === "/" ? `${PUBLIC_APP_ORIGIN}/` : PUBLIC_APP_ORIGIN + path;
}

/** The title a page that is not in the table shows: the 404's. */
export const NOT_FOUND_TITLE = "Page not found · Tropos";

/**
 * The app's own addresses, from its routes (src/App.tsx), which shared
 * links, widgets and the old web app on this domain handed out. The
 * website answers each with Home, which points to the App Store, rather
 * than the 404 (`websiteRoute`). `appRoutesKept.test.ts` holds this list
 * to App.tsx, so a route added to the app is kept here too.
 */
export const APP_ADDRESS_PREFIXES: readonly string[] = [
  "/admin",
  "/circuit",
  "/diagnostics",
  "/dev",
  "/empty-workout",
  "/followers",
  "/following",
  "/history",
  "/league",
  "/onboarding",
  "/program",
  "/review",
  "/routine",
  "/run",
  "/run-summary",
  "/segment",
  "/settings",
  "/setup",
  "/space",
  "/trial-offer",
  "/upgrade",
  "/user",
  "/workout",
];

/**
 * Addresses of the app's that open one of the website's pages rather than
 * Home: the app's Pro page (`/upgrade`) opens the website's, where the
 * price is. firebase.json serves that page's HTML there, and the
 * checkout's return (`?checkout=success`) adds its line to it
 * (`websiteAddress.ts`). The page names its own address as the canonical
 * copy, and firebase.json asks search engines not to index `/upgrade`.
 *
 * With the owner's switch on, the emails' link to manage a subscription
 * (`/settings/account`) opens `/account`; the build writes that page's HTML
 * at both (`scripts/website/prerender.ts`). Off, it is Home as before.
 */
export function pageAliasesWith(
  webAccount: boolean
): Readonly<Record<string, SitePageKey>> {
  return {
    "/upgrade": "pro",
    ...(webAccount && { "/settings/account": "account" as const }),
  };
}

export const PAGE_ALIASES = pageAliasesWith(WEB_ACCOUNT);

/** What the website shows at an address: a page in the table, a shared
 *  post or card, Home for one of the app's addresses, or the 404. */
export type WebsiteRoute =
  | { kind: "page"; key: SitePageKey }
  | { kind: "post" }
  | { kind: "card" }
  | { kind: "appAddress" }
  | { kind: "notFound" };

/**
 * The address without the file's name a page is also reached by:
 * Hosting serves `/lifting/index.html` and `/index.html` as the files they
 * name, which are Lifting's and Home's pages, so the browser writes
 * `/lifting` and `/` in their place (`main.tsx`) and takes the page over
 * rather than draw the 404 on it.
 */
export function withoutIndexFile(pathname: string): string {
  const stripped = pathname.replace(/\/index\.html$/, "");
  return stripped === "" ? "/" : stripped;
}

/** The address without its trailing slashes ("/" stays "/"). */
export function normalisePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

export function websiteRoute(pathname: string): WebsiteRoute {
  const path = normalisePath(pathname);
  const page = SITE_PAGES.find((p) => p.path === path);
  if (page) return { kind: "page", key: page.key };
  const alias = PAGE_ALIASES[path];
  if (alias) return { kind: "page", key: alias };
  if (/^\/activity\/[^/]+$/.test(path)) return { kind: "post" };
  if (/^\/card\/[^/]+$/.test(path)) return { kind: "card" };
  const app = APP_ADDRESS_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );
  return app ? { kind: "appAddress" } : { kind: "notFound" };
}

/**
 * Whether the browser takes over the HTML it was sent for `pathname`
 * (`hydrateRoot`) or draws the page afresh: only when the HTML was written
 * for the page this address draws (`written`, its `#root` `data-page`).
 * Home's HTML arrives for a shared post too (publicPostPage fills it), and
 * the 404's for any unknown address.
 */
export function takesOverHtml(
  pathname: string,
  written: string | undefined
): boolean {
  if (!written) return false;
  const route = websiteRoute(pathname);
  const drawn =
    route.kind === "notFound" ? "notFound" : prerenderedKeyFor(pathname);
  return written === drawn;
}

/**
 * Which pre-written page an address draws, so the browser can take over
 * the HTML it was sent (`main.tsx`) rather than draw it again. One of the
 * app's addresses draws Home, the page Hosting sends for it. A shared post
 * or card arrives as Home's HTML with its data, and is drawn afresh.
 */
export function prerenderedKeyFor(pathname: string): SitePageKey | null {
  const route = websiteRoute(pathname);
  if (route.kind === "page") return route.key;
  if (route.kind === "appAddress") return "home";
  return null;
}
