/**
 * Opens troposfit.com as Firebase Hosting would serve it, in Chromium, from
 * a small phone's width (320 px) to a computer's (1440 px), and fails on
 * what the unit tests cannot see:
 *
 * - a page that does not answer as its address says it should, a console
 *   error (a failed hydration among them), a page wider than the screen,
 *   words printed over words, or a picture that did not load;
 * - a page over its budget of script, styles, fonts or first pictures, one
 *   that asks another host for anything, or one whose content jumps as it
 *   arrives, or as its fonts come late (`siteChecks.ts`);
 * - a page that says nothing without a script, that moves with Reduce
 *   Motion on, or whose header, week and price card cannot be worked by
 *   keyboard;
 * - what axe finds wrong.
 *
 *   npm run build:hosting && npm run check:site
 *   CHECK_SITE_ONLY=/pro,/running npm run check:site
 *
 * It serves `dist/` with `serveHosting.ts` (firebase.json's slashes,
 * rewrites and headers, and the real `publicPostPage` over one demo post)
 * and refuses every request that leaves it, so nothing is fetched from
 * production. What each address should show comes from the routes' own
 * table (`websiteRoute`), so a page added to `SITE_PAGES` or an address
 * of the app's is checked without a change here. CI's `website` job runs
 * it (ci.yml).
 */
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  chromium,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import {
  axeProblems,
  budgetProblems,
  fontJumpProblems,
  keyboardProblems,
  reducedMotionProblems,
  scriptlessProblems,
  textOnText,
  weekProblems,
} from "./siteChecks";
import {
  APP_ADDRESS_PREFIXES,
  NOT_FOUND_TITLE,
  SITE_PAGES,
  normalisePath,
  sitePage,
  websiteRoute,
  withoutIndexFile,
} from "../../src/website/sitePages";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = Number(process.env.CHECK_SITE_PORT ?? 5057);
const ORIGIN = `http://127.0.0.1:${PORT}`;
/** Only these pages, while one is being built. */
const ONLY = process.env.CHECK_SITE_ONLY?.split(",").filter(Boolean);
const PAGES = SITE_PAGES.map((page) => page.path).filter(
  (path) => !ONLY || ONLY.includes(path)
);
const WIDTHS = [320, 393, 768, 1440];
const heightOf = (width: number) =>
  width === 1440
    ? 900
    : width === 1280
      ? 800
      : width === 768
        ? 1024
        : width === 393
          ? 852
          : 568;
const HOME_TITLE = sitePage("home").title;
/** A shared post's page names the post, not the website (WebsiteRoutes). */
const POST_TITLE = "Tropos";

/** Each page with its slash, a page by its file's name, every
 *  address of the app's, the addresses a link hands out, a shared post
 *  and one nobody hands out. */
function otherAddresses(): string[] {
  const out = new Set<string>();
  for (const page of SITE_PAGES)
    if (page.path !== "/") out.add(`${page.path}/`);
  out.add("/index.html");
  out.add("/lifting/index.html");
  for (const prefix of APP_ADDRESS_PREFIXES) {
    out.add(prefix);
    out.add(`${prefix}/x`);
  }
  out.add("/?invite=K7P49M2H");
  out.add("/upgrade?checkout=success");
  out.add("/space/brighton-marathon/post/p1");
  out.add("/activity/demo-run");
  out.add("/activity/no-such-post");
  out.add("/pro/buy");
  out.add("/account");
  out.add("/settings/account");
  out.add("/blog");
  out.add("/no-such-page/deeper");
  return [...out];
}

interface Expected {
  status: number;
  path: string;
  title: string | null;
}

/** What an address should answer with, from the routes' own table. */
function expected(address: string): Expected {
  const { pathname } = new URL(address, ORIGIN);
  const path = withoutIndexFile(normalisePath(pathname));
  const route = websiteRoute(path);
  if (route.kind === "page") {
    return { status: 200, path, title: sitePage(route.key).title };
  }
  if (route.kind === "appAddress") {
    return { status: 200, path, title: HOME_TITLE };
  }
  if (route.kind === "post") {
    // A post that cannot be shown has a page of its own words.
    return {
      status: 200,
      path,
      title: path === "/activity/demo-run" ? POST_TITLE : null,
    };
  }
  return { status: 404, path: pathname, title: NOT_FOUND_TITLE };
}

/** Asks for every lazy picture at once, waits for them, then lists the
 *  ones that are drawn and did not load. */
async function brokenPictures(page: Page): Promise<string[]> {
  await page.evaluate(() => {
    for (const img of document.querySelectorAll("img[loading=lazy]"))
      (img as HTMLImageElement).loading = "eager";
  });
  await page
    .waitForFunction(
      () => [...document.images].every((img) => img.complete),
      undefined,
      { timeout: 10_000 }
    )
    .catch(() => undefined);
  return page.evaluate(() =>
    [...document.images]
      .filter((img) => {
        const box = img.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      })
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.currentSrc || img.src)
  );
}

const LOST = "the browser did not answer";
const LOST_TAB =
  /did not answer|crashed|has been closed|browser has disconnected/i;

async function check(page: Page, address: string): Promise<string[]> {
  const want = expected(address);
  const errors: string[] = [];
  const onConsole = (m: { type(): string; text(): string }) => {
    if (m.type() !== "error") return;
    // The 404's own status, which the console reports as a failed load.
    if (want.status === 404 && /status of 404/.test(m.text())) return;
    errors.push(m.text());
  };
  const onError = (e: Error) => errors.push(String(e));
  page.on("console", onConsole);
  page.on("pageerror", onError);
  const problems: string[] = [];
  try {
    const res = await page.goto(ORIGIN + address, { waitUntil: "networkidle" });
    const status = res?.status() ?? 0;
    if (status !== want.status)
      problems.push(`status ${status}, not ${want.status}`);
    const path = new URL(page.url()).pathname;
    if (normalisePath(path) !== normalisePath(want.path))
      problems.push(`at ${path}, not ${want.path}`);
    const h1 = await page.locator("h1").count();
    if (h1 !== 1) problems.push(`${h1} headlines, not 1`);
    const title = await page.title();
    if (want.title !== null && title !== want.title)
      problems.push(`title "${title}", not "${want.title}"`);
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    if (wide) problems.push("wider than the screen");
    // One that is wider than its column but not the screen: a card or a
    // line of text in the margin, which nothing scrolls to give away.
    const inMargin = await page.evaluate(() => {
      if (window.innerWidth > 393) return [];
      const text = "main :is(h1, h2, h3, p, .site-card, .site-button)";
      return [...document.querySelectorAll<HTMLElement>(text)]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          if (box.width < 2 || box.right <= window.innerWidth - 12)
            return false;
          for (let up = el.parentElement; up; up = up.parentElement)
            if (/auto|scroll/.test(getComputedStyle(up).overflowX))
              return false;
          return true;
        })
        .map((el) => el.innerText.slice(0, 40).replace(/\s+/g, " "));
    });
    for (const words of inMargin) problems.push(`in the margin: "${words}"`);
    for (const src of await brokenPictures(page))
      problems.push(`picture did not load: ${src}`);
    for (const pair of await textOnText(page)) problems.push(pair);
  } catch (error) {
    if (LOST_TAB.test(String(error))) throw error;
    problems.push(String(error));
  } finally {
    page.off("console", onConsole);
    page.off("pageerror", onError);
  }
  for (const error of errors) problems.push(`console: ${error.slice(0, 200)}`);
  return problems;
}

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`${ORIGIN}/robots.txt`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`check-site: the server did not answer at ${ORIGIN}`);
}

const server = spawn(
  process.execPath,
  ["--import", "tsx", "scripts/website/serveHosting.ts", String(PORT)],
  { cwd: root, stdio: ["ignore", "inherit", "inherit"] }
);

let failed = 0;
let passed = 0;
function report(what: string, problems: readonly string[]): void {
  if (problems.length === 0) {
    passed++;
    console.log(`✓ ${what}`);
  } else {
    failed++;
    console.log(`✗ ${what}\n    ${problems.join("\n    ")}`);
  }
}

const launch = () =>
  chromium.launch(
    process.env.PW_CHROMIUM
      ? { executablePath: process.env.PW_CHROMIUM }
      : undefined
  );
let browser: Browser | null = null;

/** The longest one check takes, on a slow machine. */
const LIMIT = 60_000;

/**
 * One check, in a window of its own that reaches nothing off the served
 * build: no production, no font host. A machine short of memory ends a
 * tab, and what was asked of it then never answers, which says nothing of
 * the page: so a check has a limit, and a lost one runs again in a new
 * browser.
 */
async function inWindow<T>(
  width: number,
  options: BrowserContextOptions,
  look: (page: Page, refused: readonly string[]) => Promise<T>
): Promise<T> {
  for (let go = 1; ; go++) {
    let timer: NodeJS.Timeout | undefined;
    const lost = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(LOST)), LIMIT);
    });
    lost.catch(() => undefined);
    const attempt = async () => {
      browser ??= await launch();
      const context = await browser.newContext({
        viewport: { width, height: heightOf(width) },
        ...options,
      });
      const refused: string[] = [];
      await context.route("**/*", (route) => {
        const url = route.request().url();
        if (url.startsWith(ORIGIN)) return route.continue();
        refused.push(url);
        return route.abort();
      });
      const found = await look(await context.newPage(), refused);
      await context.close();
      return found;
    };
    try {
      return await Promise.race([attempt(), lost]);
    } catch (error) {
      if (go === 4 || !LOST_TAB.test(String(error))) throw error;
      console.log(`  the browser was lost; again (${go})`);
      const old = browser;
      browser = null;
      await Promise.race([
        old?.close().catch(() => undefined),
        new Promise((done) => setTimeout(done, 5000)),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** What went wrong, for a check that threw. */
const orThrown = (error: unknown) => [String(error).slice(0, 300)];

try {
  await waitForServer();
  for (const width of WIDTHS) {
    // An address that only leads to a page is the same at every width.
    const at = width === 393 && !ONLY ? [...PAGES, ...otherAddresses()] : PAGES;
    for (const address of at)
      report(
        `${width} ${address}`,
        await inWindow(width, {}, (page) => check(page, address)).catch(
          orThrown
        )
      );
  }

  for (const path of PAGES) {
    const url = ORIGIN + path;
    for (const width of [393, 1440]) {
      const { problems, line } = await inWindow(width, {}, (page, refused) =>
        budgetProblems(page, ORIGIN, path, refused)
      ).catch((error) => ({ problems: orThrown(error), line: "not measured" }));
      report(`budget ${width} ${path}: ${line}`, problems);
    }
    // A laptop's width too: the largest words are at their widest there.
    for (const width of [320, 393, 1280])
      report(
        `late fonts ${width} ${path}`,
        await inWindow(width, {}, (page) =>
          fontJumpProblems(page, ORIGIN, path)
        ).catch(orThrown)
      );
    for (const width of [393, 1440])
      report(
        `axe ${width} ${path}`,
        await inWindow(width, {}, (page) => axeProblems(page, url)).catch(
          orThrown
        )
      );
    report(
      `reduced motion ${path}`,
      await inWindow(393, { reducedMotion: "reduce" }, (page) =>
        reducedMotionProblems(page, url)
      ).catch(orThrown)
    );
    report(
      `no script ${path}`,
      await inWindow(393, { javaScriptEnabled: false }, (page) =>
        scriptlessProblems(page, ORIGIN, path)
      ).catch(orThrown)
    );
  }

  if (!ONLY || ONLY.includes("/"))
    for (const width of [393, 1440]) {
      report(
        `keyboard ${width}`,
        await inWindow(width, {}, (page) =>
          keyboardProblems(page, ORIGIN, width)
        ).catch(orThrown)
      );
      report(
        `the week ${width}`,
        await inWindow(width, {}, (page) => weekProblems(page, ORIGIN)).catch(
          orThrown
        )
      );
    }
  // Set inside `inWindow`, which the compiler does not follow.
  await (browser as Browser | null)?.close();
} finally {
  server.kill();
}

console.log(`check-site: ${passed} of ${passed + failed} passed`);
if (failed) process.exit(1);
