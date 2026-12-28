/**
 * What `check-site.ts` asks of a page beyond answering: its budgets, axe,
 * Reduce Motion, no script, and the parts a keyboard works. Each returns
 * what is wrong, in words, or nothing.
 */
import { gzipSync } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import type { Page, Response } from "@playwright/test";

const kB = (bytes: number) => Math.round(bytes / 100) / 10;

/** Gzipped, in kilobytes, as Hosting would send them at worst. Lower these
 *  as pages get lighter; raise one only with the reason in the pull
 *  request. */
const BUDGET = {
  /** React, its DOM and the router are 72 of each. Home and Pro carry the
   *  most that works, and the two sign-in pages Firebase's sign-in (32).
   *  First measured on 24 December 2026, on the built pages: the design's
   *  targets of 105 and 95 were guessed from mocks. */
  script: { "/": 114, "/pro": 101, signsIn: 140, other: 96 },
  /** The app's own style file, which the site shares: 25.7 since the app's
   *  new look of 27 December 2026, 24 before it. */
  sharedStyles: 26,
  /** Home includes the planner and app stories. */
  pageStyles: { "/": 9.5, other: 8 },
  fonts: 60,
  /** Before anything is scrolled. */
  pictures: { 393: 150, 1440: 320 } as Record<number, number>,
  /** A phone may fetch the first screen of the app below the planner
   *  while the hero is still visible. Only the photograph is high priority. */
  homePictures: 210,
  /** How far content may jump while a page arrives and is scrolled. */
  shift: 0.02,
  /** The same with every font held back, which only a slow connection sees.
   *  A line here and there still breaks elsewhere in the face before
   *  Barlow (0.03 at most when this was set); a headline that does so is
   *  0.1 and up. */
  fontShift: 0.05,
};

/** How tall a page may be before it says so: a warning, not a failure. */
const LONG = {
  home: { 393: 11_000, 1440: 11_600 } as Record<number, number>,
  other: 14_200,
};

/** Libraries of the app's that no marketing page needs. */
const NOT_HERE =
  /\/(maplibre|firebase|capacitor|three|charts|barcode|site-account)[-.\w]*\.js$/;

/** The app's own legal pages are shared with it, words and weight. */
const LEGAL = ["/privacy", "/terms"];
/** The pages that sign a person in, whose sign-in may load. */
const SIGNS_IN = ["/pro/buy", "/account"];

/** Adds up how far a page's content jumps, from its first moment. */
const countShifts = (page: Page) =>
  page.addInitScript(() => {
    const at = window as unknown as { siteShift: number };
    at.siteShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        value: number;
        hadRecentInput: boolean;
      }[])
        if (!entry.hadRecentInput) at.siteShift += entry.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
const shiftSoFar = (page: Page) =>
  page.evaluate(() => (window as unknown as { siteShift: number }).siteShift);

/**
 * How far a page jumps on a slow connection: it is drawn whole in the
 * fallback face first, then Barlow comes, and the cover face last. A line
 * that breaks elsewhere in the new letters moves all that is under it.
 */
export async function fontJumpProblems(
  page: Page,
  origin: string,
  path: string
): Promise<string[]> {
  await countShifts(page);
  const held: { cover: boolean; go: () => Promise<void> }[] = [];
  let holding = true;
  await page.route("**/*.woff2", (route) => {
    if (!holding) return route.continue();
    held.push({
      cover: route.request().url().includes("archivo"),
      go: () => route.continue(),
    });
  });
  const settle = () => page.waitForTimeout(250);
  await page.goto(origin + path, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.fonts.status === "loading");
  await settle();
  for (const cover of [false, true]) {
    if (cover) holding = false;
    await Promise.all(held.filter((f) => f.cover === cover).map((f) => f.go()));
    await settle();
  }
  await page.evaluate(() => document.fonts.ready);
  await settle();
  const shift = await shiftSoFar(page);
  const budget = LEGAL.includes(path) ? 0.15 : BUDGET.fontShift;
  return shift > budget
    ? [`its content jumps by ${shift.toFixed(3)} as its fonts arrive`]
    : [];
}

export async function budgetProblems(
  page: Page,
  origin: string,
  path: string,
  refused: readonly string[]
): Promise<{ problems: string[]; line: string }> {
  const width = page.viewportSize()?.width ?? 0;
  const responses: Response[] = [];
  page.on("response", (response) => responses.push(response));
  await countShifts(page);
  await page.goto(origin + path, { waitUntil: "networkidle" });

  const size = { script: 0, shared: 0, own: 0, fonts: 0, pictures: 0 };
  const names: string[] = [];
  for (const response of responses.splice(0)) {
    if (response.status() !== 200) continue;
    const url = new URL(response.url());
    const body = await response.body().catch(() => Buffer.alloc(0));
    const type = response.request().resourceType();
    if (/\.js$/.test(url.pathname)) {
      size.script += gzipSync(body).length;
      names.push(url.pathname);
    } else if (/\.css$/.test(url.pathname)) {
      const shared = /\/website-[^/]+\.css$/.test(url.pathname);
      size[shared ? "shared" : "own"] += gzipSync(body).length;
    } else if (/\.woff2$/.test(url.pathname)) size.fonts += body.length;
    else if (type === "image") size.pictures += body.length;
  }

  // Through the page once, for what arrives late.
  const height = await page.evaluate(async () => {
    const step = window.innerHeight * 0.8;
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((done) => setTimeout(done, 60));
    }
    return document.documentElement.scrollHeight;
  });
  const shift = await shiftSoFar(page);

  const problems: string[] = [];
  const over = (what: string, bytes: number, budget: number) => {
    if (kB(bytes) > budget)
      problems.push(`${what} ${kB(bytes)} kB, over ${budget} kB`);
  };
  const home = path === "/";
  if (!LEGAL.includes(path)) {
    const signsIn = SIGNS_IN.includes(path);
    over(
      "script",
      size.script,
      signsIn
        ? BUDGET.script.signsIn
        : path === "/" || path === "/pro"
          ? BUDGET.script[path]
          : BUDGET.script.other
    );
    for (const name of names)
      if (!signsIn && NOT_HERE.test(name)) problems.push(`it loads ${name}`);
  }
  over("shared styles", size.shared, BUDGET.sharedStyles);
  over(
    "the page's styles",
    size.own,
    home ? BUDGET.pageStyles["/"] : BUDGET.pageStyles.other
  );
  over("fonts", size.fonts, BUDGET.fonts);
  over(
    "first pictures",
    size.pictures,
    home && width === 393 ? BUDGET.homePictures : BUDGET.pictures[width]
  );
  // The app's legal shell reads its list of sections from the page once a
  // script runs (`LegalPage`), which is one jump of a line's height.
  if (shift > (LEGAL.includes(path) ? 0.15 : BUDGET.shift))
    problems.push(`its content jumps by ${shift.toFixed(3)}`);
  for (const url of refused) problems.push(`it asks for ${url}`);
  const long = home ? LONG.home[width] : LONG.other;
  if (height > long)
    console.log(`  long: ${path} is ${height} px at ${width}, over ${long}`);
  return {
    problems,
    line: `script ${kB(size.script)}, styles ${kB(size.shared)} + ${kB(size.own)}, fonts ${kB(size.fonts)}, pictures ${kB(size.pictures)} kB, ${height} px`,
  };
}

export async function axeProblems(page: Page, url: string): Promise<string[]> {
  await page.goto(url, { waitUntil: "networkidle" });
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return violations.map(
    (v) =>
      `${v.id}: ${v.help} (${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(" "))
        .join(", ")})`
  );
}

/** With Reduce Motion nothing is moving, at the top or part way down. */
export async function reducedMotionProblems(
  page: Page,
  url: string
): Promise<string[]> {
  await page.goto(url, { waitUntil: "networkidle" });
  return page.evaluate(async () => {
    const moving = new Set<string>();
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((done) => setTimeout(done, 80));
      for (const animation of document.getAnimations()) {
        const timing = animation.effect?.getComputedTiming();
        // The app's rule cuts every animation to 0.01 ms.
        if (Number(timing?.duration ?? 0) * (timing?.iterations ?? 1) < 20)
          continue;
        const el = (animation.effect as KeyframeEffect).target;
        moving.add(`it moves: ${el?.tagName} ${el?.className.toString()}`);
      }
    }
    return [...moving];
  });
}

/** With no script the page still says what it is, leads somewhere, and
 *  shows its pictures; Pro still says what it costs. */
export async function scriptlessProblems(
  page: Page,
  origin: string,
  path: string
): Promise<string[]> {
  await page.goto(origin + path);
  const problems: string[] = [];
  if (!(await page.locator("h1").isVisible())) problems.push("no headline");
  const menu = page.locator(".site-menu > summary");
  if ((await menu.count()) > 0) {
    await menu.click();
    if (!(await page.locator(".site-menu-panel").isVisible()))
      problems.push("the menu does not open");
  }
  const text = await page.locator("main, #main").first().innerText();
  if (text.length < 80) problems.push("the page is empty");
  if (path === "/pro")
    for (const price of ["£39.99", "£8.99"])
      if (!text.includes(price)) problems.push(`no ${price}`);
  if (/^\/race-plans\/./.test(path) && !/week/i.test(text))
    problems.push("no plan");
  return problems;
}

/** The header, its menu and the price card, by keyboard alone. */
export async function keyboardProblems(
  page: Page,
  origin: string,
  width: number
): Promise<string[]> {
  const problems: string[] = [];
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const box = el?.getBoundingClientRect();
      const style = el ? getComputedStyle(el) : null;
      return {
        name: el?.getAttribute("aria-label") ?? el?.innerText.trim() ?? "",
        seen: !!box && box.top >= 0 && box.width > 0,
        ring: style?.outlineStyle !== "none",
      };
    });

  await page.goto(`${origin}/pro`, { waitUntil: "networkidle" });
  await page.keyboard.press("Tab");
  const skip = await focused();
  if (skip.name !== "Skip to the page" || !skip.seen)
    problems.push(`the first Tab reaches "${skip.name}", not the way past`);
  await page.keyboard.press("Enter");
  if ((await page.evaluate(() => document.activeElement?.id)) !== "main")
    problems.push("the way past does not reach the page");
  // Past the header, the next stop is in the page: the chosen price.
  await page.keyboard.press("Tab");
  const terms = page.locator('[data-plan="monthly"]').first();
  if (await terms.isVisible()) problems.push("a price's terms show unchosen");
  await page.keyboard.press("ArrowDown");
  if (!(await terms.isVisible()))
    problems.push("the arrow keys do not choose the monthly price");

  if (width < 1120) {
    await page.locator(".site-menu > summary").focus();
    await page.keyboard.press("Enter");
    const panel = page.locator(".site-menu-panel");
    if (!(await panel.isVisible())) problems.push("Enter opens no menu");
    await page.keyboard.press("Tab");
    const first = await focused();
    if (first.name !== "Lifting" || !first.ring)
      problems.push(`the menu starts at "${first.name}"`);
    await page.keyboard.press("Escape");
    if (await panel.isVisible()) problems.push("Escape leaves the menu open");
    if ((await focused()).name !== "Menu")
      problems.push("closing the menu loses the focus");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
  } else {
    await page.locator(".site-nav a").first().focus();
    await page.keyboard.press("Enter");
  }
  await page.waitForURL(`${origin}/lifting`);
  await page
    .waitForFunction(
      () => document.activeElement?.tagName === "H1",
      undefined,
      { timeout: 5000 }
    )
    .catch(() => problems.push("a new page does not start at its headline"));
  return problems;
}

/** Reach the full week and all three examples from the first action by
 *  keyboard. Check every distance and lift count, including the days that
 *  move between weeks, and keep the session and link in sync. */
export async function weekProblems(
  page: Page,
  origin: string
): Promise<string[]> {
  const problems: string[] = [];
  await page.goto(`${origin}/`, { waitUntil: "networkidle" });
  const week = page.locator("#sample-week");
  const keys = page.keyboard;
  await page.getByRole("link", { name: "Try a sample week" }).focus();
  await keys.press("Enter");
  if (!(await week.evaluate((el) => el === document.activeElement)))
    problems.push("the first action did not focus the sample week");
  const radio = async (label: string, value: string) => {
    const selected = page
      .getByRole("group", { name: label })
      .getByRole("radio", { name: value, exact: true });
    if (
      !(await selected.isChecked()) ||
      !(await selected.evaluate((el) => el === document.activeElement))
    ) {
      problems.push(`${label} did not move to ${value}`);
    }
  };
  const rows = week.locator("ol li");
  const days = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
  ];
  const checkDays = async () => {
    const ids = await rows.evaluateAll((els) =>
      els
        .filter(
          (el) =>
            el.getBoundingClientRect().height > 0 &&
            el.querySelector(".sample-session")
        )
        .map((el) => el.id)
    );
    if (ids.join() !== days.join())
      problems.push("missing day or session in the sample week");
  };
  await keys.press("Tab");
  await radio("Training for", "10K");
  await checkDays();
  for (const [name, slug] of [
    ["Half", "half-marathon"],
    ["Marathon", "marathon"],
    ["5K", "5k"],
    ["10K", "10k"],
  ]) {
    await keys.press("ArrowRight");
    await radio("Training for", name);
    await checkDays();
    if (
      (await week.getByRole("link").getAttribute("href")) !==
      `/race-plans/${slug}`
    )
      problems.push(`the week does not lead to the ${name} plan`);
  }
  await keys.press("Tab");
  await radio("Lifts per week", "2");
  for (const n of ["3", "4", "2"]) {
    await keys.press("ArrowRight");
    await radio("Lifts per week", n);
    await checkDays();
    if (
      n === "3" &&
      !(await week.locator("#sunday").innerText()).includes("Long run")
    )
      problems.push("the long run did not move to Sunday");
  }
  await keys.press("Tab");
  if (
    !(await week
      .getByRole("link")
      .evaluate((el) => el === document.activeElement))
  )
    problems.push("Tab did not reach the full plan");
  await keys.press("Tab");
  for (const sport of ["Lifting", "Running", "Food"]) {
    if (sport !== "Lifting") await keys.press("ArrowRight");
    await radio("In the app", sport);
    const link = page.getByRole("link", {
      name: `Explore ${sport.toLowerCase()}`,
      exact: true,
    });
    if (
      !(await link.isVisible()) ||
      (await link.getAttribute("href")) !== `/${sport.toLowerCase()}`
    )
      problems.push(`no link to the ${sport} page`);
    if (!(await page.locator(".story-capture img").isVisible()))
      problems.push(`no app screen for ${sport}`);
  }
  return problems;
}

/**
 * Words printed over other words, each pair once: two labels on one line
 * that a longer value or a narrower screen has pushed together, which no
 * other check sees (a marathon's eight splits did it on a phone). What is
 * hidden, folded, or in the header, which lies over the page on purpose,
 * is left out.
 */
export async function textOnText(page: Page): Promise<string[]> {
  await page.addStyleTag({
    content: "*{content-visibility:visible!important}",
  });
  return page.evaluate(() => {
    const lines: {
      from: Element;
      words: string;
      left: number;
      right: number;
      top: number;
      bottom: number;
    }[] = [];
    const texts = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT
    );
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const words = node.textContent?.trim();
      const from = node.parentElement;
      if (!words || !from || from.closest("header, svg")) continue;
      if (!from.checkVisibility({ visibilityProperty: true })) continue;
      let seen = 1;
      for (let up: Element | null = from; up; up = up.parentElement) {
        const { opacity, clip, clipPath } = getComputedStyle(up);
        seen *= Number(opacity);
        if (clip !== "auto" || clipPath !== "none") seen = 0;
      }
      if (seen < 0.1) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      // The middle half of each line: tight lines of one heading share the
      // space above and below their letters.
      for (const box of range.getClientRects())
        if (box.width > 3 && box.height > 3)
          lines.push({
            from,
            words: words.slice(0, 28),
            left: box.left,
            right: box.right,
            top: box.top + box.height / 4,
            bottom: box.bottom - box.height / 4,
          });
    }
    lines.sort((a, b) => a.top - b.top);
    const found = new Set<string>();
    lines.forEach((a, i) => {
      for (let j = i + 1; j < lines.length && lines[j].top < a.bottom; j++) {
        const b = lines[j];
        if (a.from === b.from) continue;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1.5)
          found.add(`"${a.words}" over "${b.words}"`);
      }
    });
    return [...found].slice(0, 6);
  });
}
