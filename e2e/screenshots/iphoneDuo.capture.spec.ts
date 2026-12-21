/**
 * The iPhone Duo (docs/ios/iphone-duo.md, DESIGN_DECISIONS §14aa): its outer
 * display behaves like any iPhone, its inner display open on its side lays
 * Home out in two panes with the gap on the fold, and folding or unfolding
 * mid-workout or mid-run loses nothing.
 *
 * A fold is a resize of the same page (Apple: "a fold can resize your app
 * in the middle of a session"; the scene is not disconnected), so these
 * resize the page between the outer and inner sizes and check what a
 * person would lose: a weight half typed in a focused field, a run's clock.
 * They check the same elements are still there, not new ones drawn in
 * their place. The workout and the run keep one column on every screen
 * until their wide forms are designed (§14aa).
 *
 * The sizes are src/test/iphoneDuo.ts's, all touch screens, since the
 * wide layouts answer a coarse pointer only. What only the phone can show
 * (the status bar's side column, the crease, the scene surviving a fold)
 * is in docs/qa/pre-launch-backlog.md.
 */
import {
  test,
  expect,
  type ElementHandle,
  type Locator,
  type Page,
} from "@playwright/test";
import { signInAsTestUser } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";
import { settleImages } from "../helpers/settleImages";
import { sizeTo, type ScreenSize } from "../helpers/screenSize";
import { IPHONE_DUO } from "../../src/test/iphoneDuo";

const OUTER = { ...IPHONE_DUO.outer, touch: true };
const INNER = { ...IPHONE_DUO.innerLandscape, touch: true };
const STANDING = { ...IPHONE_DUO.innerPortrait, touch: true };

const START = { latitude: 51.5074, longitude: -0.1657 };
test.use({
  geolocation: { ...START, accuracy: 5 },
  permissions: ["geolocation"],
  ...(process.env.PW_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
    : {}),
});

async function shoot(page: Page, name: string) {
  await settleImages(page);
  await page.screenshot({
    animations: "disabled",
    path: `screenshots/${name}.png`,
  });
}

/** Resizes as a fold does, and lets the layout and its listeners settle. */
async function fold(page: Page, size: ScreenSize) {
  await sizeTo(page, size);
  await page.waitForTimeout(700);
}

/** True when the locator now finds the very element held before. */
async function same(page: Page, held: ElementHandle, now: Locator) {
  const found = await now.elementHandle();
  return page.evaluate(([x, y]) => x === y, [held, found] as const);
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error("not on screen");
  return b;
}

/** A page in two panes (ui/TwoPanes) open on its side: one pane either
 *  side of the fold, and nothing drawn in either within 8 px of it, as the
 *  HIG keeps important elements clear of the centre. What runs past a
 *  scroller inside a pane is clipped, not drawn, so it is left out. */
async function expectTwoPanes(page: Page) {
  const panes = page.locator("[data-two-panes] > *");
  await expect(panes).toHaveCount(2);
  const middle = INNER.width / 2;
  const first = await box(panes.nth(0));
  const second = await box(panes.nth(1));
  expect(first.x + first.width).toBeLessThanOrEqual(middle);
  expect(second.x).toBeGreaterThanOrEqual(middle);
  const onTheFold = await page.evaluate((middle) => {
    const found: string[] = [];
    const panes = Array.from(document.querySelectorAll("[data-two-panes] > *"));
    panes.forEach((pane, side) => {
      for (const el of Array.from(pane.querySelectorAll("*"))) {
        // Not drawn here: fixed to the screen, or not drawn at all (a
        // chart's tooltip waiting for a touch).
        const look = getComputedStyle(el);
        if (
          look.position === "fixed" ||
          look.visibility === "hidden" ||
          look.opacity === "0"
        )
          continue;
        let clipped = false;
        for (
          let up = el.parentElement;
          up && up !== pane;
          up = up.parentElement
        )
          if (getComputedStyle(up).overflowX !== "visible") {
            clipped = true;
            break;
          }
        if (clipped) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (side === 0 ? r.right > middle - 8 : r.left < middle + 8)
          found.push(
            `${el.tagName.toLowerCase()} ${el.getAttribute("class") ?? ""}`.slice(
              0,
              120
            )
          );
      }
    });
    return found;
  }, middle);
  expect(onTheFold).toEqual([]);
}

/** The same page standing up or folded: its panes one under the other. */
async function expectOneColumn(page: Page) {
  const panes = page.locator("[data-two-panes] > *");
  const first = await box(panes.nth(0));
  const second = await box(panes.nth(1));
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
}

test.describe("iPhone Duo", () => {
  test.skip(
    !emulatorActive,
    "needs the Firebase emulator (auth-emulator project)"
  );

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent =
          ".firebase-emulator-warning{display:none !important}";
        document.head.appendChild(style);
      });
    });
  });

  test("Home: one column on the outer display, two panes open", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await sizeTo(page, OUTER);
    await signInAsTestUser(page);
    await page.goto("");
    const training = page.getByRole("group", { name: "Today’s training" });
    const water = page.getByRole("button", { name: /add water/i }).first();
    await training.waitFor({ timeout: 20_000 });
    await water.waitFor({ timeout: 20_000 });
    await page.waitForTimeout(1200);

    // The outer display is a phone: everything in one column.
    await expectOneColumn(page);
    let t = await box(training);
    let w = await box(water);
    expect(w.y).toBeGreaterThan(t.y + t.height);
    const held = (await training.elementHandle())!;
    await shoot(page, "duo-home-outer");

    // Open on its side: training on one side, food and water on the
    // other, the gap between them on the fold, and nothing on it.
    await fold(page, INNER);
    await expectTwoPanes(page);
    t = await box(training);
    w = await box(water);
    const middle = INNER.width / 2;
    expect(t.x + t.width).toBeLessThanOrEqual(middle);
    expect(w.x).toBeGreaterThanOrEqual(middle);
    expect(await same(page, held, training)).toBe(true);
    await shoot(page, "duo-home-inner");

    // Standing up, the inner display is one column again.
    await fold(page, STANDING);
    await expectOneColumn(page);
    await shoot(page, "duo-home-standing");

    // And back to the outer display: the page it left.
    await fold(page, OUTER);
    expect(await same(page, held, training)).toBe(true);
  });

  /* Chromium reports no side safe area, so these stand in for the
     device's: a column on the outer display's right, and on the inner
     display open on its side the same on both sides (Tropos decision 2).
     Apple publishes no width; 62 and 84 (Safari's own side column there)
     are stand-ins, and the device row in the backlog checks the real one. */
  test("the side column: nothing to tap under it, and the panes stay on the fold", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const column = async (left: number, right: number) => {
      await page.addStyleTag({
        content: `:root{--safe-left:${left}px !important;--safe-right:${right}px !important}`,
      });
      await page.waitForTimeout(300);
    };
    /** Every visible control's box, against the column on each side. */
    const underColumn = (width: number, left: number, right: number) =>
      page.evaluate(
        ([width, left, right]) =>
          Array.from(
            document.querySelectorAll<HTMLElement>(
              "button, a[href], input, [role='button'], [role='tab']"
            )
          )
            .filter((el) => {
              const r = el.getBoundingClientRect();
              const look = getComputedStyle(el);
              // Drawn, on screen, and not a screen reader's 1px box.
              if (r.width <= 2 || r.height <= 2) return false;
              if (look.visibility === "hidden" || look.opacity === "0")
                return false;
              if (r.bottom <= 0 || r.top >= innerHeight) return false;
              if (r.right <= 0 || r.left >= innerWidth) return false;
              // What runs past a sideways scroller is clipped by it.
              for (let up = el.parentElement; up; up = up.parentElement)
                if (["auto", "scroll"].includes(getComputedStyle(up).overflowX))
                  return false;
              return r.left < left - 1 || r.right > width - right + 1;
            })
            .map(
              (el) =>
                el.getAttribute("aria-label") ??
                el.textContent?.trim().slice(0, 40) ??
                el.tagName
            ),
        [width, left, right] as const
      );

    await sizeTo(page, OUTER);
    await signInAsTestUser(page);
    await page.goto("");
    const training = page.getByRole("group", { name: "Today’s training" });
    await training.waitFor({ timeout: 20_000 });
    await page.waitForTimeout(1200);
    await column(0, 62);
    expect(await underColumn(OUTER.width, 0, 62)).toEqual([]);
    await shoot(page, "duo-home-outer-column");

    await fold(page, INNER);
    await column(84, 84);
    await expectTwoPanes(page);
    expect(await underColumn(INNER.width, 84, 84)).toEqual([]);
    await shoot(page, "duo-home-inner-column");
  });

  test("a workout: a fold mid-set keeps the figure being typed", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await sizeTo(page, OUTER);
    await signInAsTestUser(page);
    await page.goto("program");
    const start = page.getByRole("button", {
      name: "Start workout",
      exact: true,
    });
    await start.waitFor({ timeout: 20_000 });
    await start.click();
    // The first set's reps in the set table (#3856): a whole number, so
    // nothing rounds it to the lifter's plates as a weight would be. The
    // table has a field per set, the first is the set in hand, and a tab
    // kept alive behind this one (#3874) may hold fields of its own, so
    // the visible ones only.
    const field = page
      .getByRole("spinbutton", { name: /(reps|seconds)$/ })
      .filter({ visible: true })
      .first();
    await field.waitFor({ timeout: 20_000 });
    await page
      .getByRole("button", { name: /^Log (set|warm-up)\b/ })
      .waitFor({ timeout: 20_000 });
    await page.waitForTimeout(4000);

    // A figure half typed, the field still focused.
    await field.focus();
    await field.fill("");
    await field.pressSequentially("1");
    const held = (await field.elementHandle())!;
    await shoot(page, "duo-workout-outer");

    // Unfold: the same field, its figure and its focus.
    await fold(page, INNER);
    expect(await same(page, held, field)).toBe(true);
    await expect(field).toHaveValue("1");
    expect(await field.evaluate((el) => el === document.activeElement)).toBe(
      true
    );
    await shoot(page, "duo-workout-inner");

    // Finish the number and fold again: still the same field, still there.
    await field.pressSequentially("2");
    await fold(page, OUTER);
    expect(await same(page, held, field)).toBe(true);
    await expect(field).toHaveValue("12");
  });

  test("a run: a fold mid-run keeps the clock running", async ({ page }) => {
    test.setTimeout(180_000);
    await sizeTo(page, OUTER);
    await signInAsTestUser(page);
    await page.goto("run");
    await page.waitForTimeout(2500);
    const freeRun = page.getByRole("button", { name: /free run/i }).first();
    const launch = page
      .getByRole("button", { name: /^start( run)?$/i })
      .first();
    const entered = await freeRun
      .click({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    if (!entered) await launch.click({ timeout: 10_000 });
    const walk = async (from: number, steps: number) => {
      for (let i = from; i < from + steps; i++) {
        await page.context().setGeolocation({
          latitude: START.latitude + (i * 6) / 111_320,
          longitude: START.longitude,
          accuracy: 5,
        });
        await page.waitForTimeout(1500);
      }
    };
    await walk(0, 5);
    const time = page.getByTestId("run-hud-time").first();
    await expect(time).toBeVisible();
    const seconds = async () => {
      const [m, s] = ((await time.textContent()) ?? "0:0")
        .trim()
        .split(":")
        .slice(-2)
        .map(Number);
      return m * 60 + s;
    };
    const before = await seconds();
    const clock = (await time.elementHandle())!;
    await shoot(page, "duo-run-outer");

    // Unfold: the same clock, still running, and Pause in reach.
    await fold(page, INNER);
    await walk(5, 2);
    expect(await same(page, clock, time)).toBe(true);
    expect(await seconds()).toBeGreaterThan(before);
    await expect(
      page.getByRole("button", { name: /pause/i }).first()
    ).toBeVisible();
    await shoot(page, "duo-run-inner");

    // Fold again: no reset.
    const opened = await seconds();
    await fold(page, OUTER);
    await walk(7, 2);
    expect(await same(page, clock, time)).toBe(true);
    expect(await seconds()).toBeGreaterThan(opened);
  });
});
