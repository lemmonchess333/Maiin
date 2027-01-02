/**
 * The app at large text, measured. The iPhone app follows the phone's
 * text size between 1× and 2× (src/lib/systemTextSize.ts), and three
 * passes (#2588, #2592, #2594) fixed some forty places where larger text
 * ran a word out of its card or a control off the screen. Nothing else
 * would notice one coming back: a new fixed width, a row that cannot
 * wrap, a picture that never gives way all pass every other test.
 *
 * The screens: Home, Train, History's five pages (and its charts again
 * on a Monday, and the overview's Score details open for a Pro account),
 * Food, its meal menu and its manual entry and edit
 * sheets, Social's
 * Together tab (again with a challenge's sheet open) and its feed
 * on Following and on Explore, a Space, a profile and its followers and
 * following, Settings and every section of it, Train's exercise menu, a
 * workout, a run before, during and after, the exercise, run and workout
 * detail pages, a run's 3D flyover, the Weekly review, sign-up, setup
 * (with the health-details agreement, and its Not now) and the Pro page, and the same agreement as
 * an account set up before it meets it, before the app. The
 * sheets: the weight log,
 * the streak's days, Social's notifications and a run's share, options and
 * rename sheets,
 * with Food's two above.
 *
 * And the surfaces the notification tray, a return and a session left
 * open lead to: one shared session and one Space post on their own pages,
 * each with its comments and the Space post's not-available state; a
 * runner's welcome back on Home; a Circle's invite code live and expired,
 * in both sheets that show it; and the In progress strip on Home and on
 * Train, for a programme workout and for a saved routine's; and an empty
 * workout's review, with the sheets that say when it started and name it,
 * and the exercise picker that starts it, with a kit, a muscle and an
 * exercise picked.
 * And circuit mode: its picker, a circuit at work and at rest, its end
 * question and its finish.
 * And the everyday sheets (DESIGN_DECISIONS §14bd): water, My foods and how
 * much, over Food; Load the bar, with its warm-up sets open; the question
 * about a workout left half done; and the one about today's swaps.
 *
 * And the training plan's week and all sessions: the plan page, its week
 * reset (as opened, and after a week that felt like a bit much) with the
 * Express chooser and the usual-week editor it opens, a race plan's week
 * with the sheet that moves a run, and Training history with its dates
 * sheet and a period with nothing in it.
 *
 * Each screen is opened at 393px and at 320px (Display Zoom on an SE or
 * a mini), and on the iPhone Duo's two screens as touch screens, the
 * outer display (466 x 678) and the inner one open on its side (951 x
 * 669), where Home lays out in two panes (DESIGN_DECISIONS §14aa). Each is
 * measured with the root font at 135% (the largest standard size) and
 * 200% (where the app's scaling stops), with layoutBreaks:
 * nothing may reach past the screen, and no text may be wider than its
 * own box unless it ends in an ellipsis on purpose.
 *
 * Skipped: rows that scroll sideways by design, text only for screen
 * readers, and the drawings inside SVGs. ACCEPTED lists the breaks that were judged and kept;
 * each says why. Add to it only with a reason, never to get green.
 */
import { test, expect, type Page } from "@playwright/test";
import {
  openSetup,
  openSignInForm,
  saveYourPlanWithEmail,
  signInAsTestUser,
} from "../helpers/auth";
import { setTestUserTier } from "../helpers/testUserTier";
import { emulatorActive } from "../helpers/emulator";
import { SETUP, TRIAL_OFFER } from "../../src/test/journeyScreens";
import { settleCommunity } from "../helpers/settleCommunity";
import { brokenWords, cutChoices, layoutBreaks } from "../helpers/layoutBreaks";
import {
  openCircuit,
  runCircuitClock,
  runCircuitUntil,
  TEN_MINUTE_CIRCUIT,
} from "../helpers/circuit";
import { finishSetupWithoutHealthConsent } from "../helpers/healthConsent";
import { sizeTo } from "../helpers/screenSize";
import { IPHONE_DUO } from "../../src/test/iphoneDuo";

/** The phones at 852 tall, then the Duo's two screens as touch screens,
 *  which is what its wide layouts answer (index.css's `split`). */
const VIEWPORTS = [
  { width: 393, height: 852, touch: false },
  { width: 320, height: 852, touch: false },
  { ...IPHONE_DUO.outer, touch: true },
  { ...IPHONE_DUO.innerLandscape, touch: true },
] as const;
const SCALES = [135, 200] as const;

/* Not skipped: aria-hidden. Much of what it marks is visible text that
   is announced another way (a chart's axis dates, a row's status word),
   and it breaks the same as any other. */
const IGNORE = [
  ".sr-only",
  "[data-clipped-now]",
  "svg",
  '[class*="snap-x"]',
  '[class*="overflow-x-auto"]',
  ".firebase-emulator-warning",
].join(", ");

/** Breaks judged and kept. `text` matches the quoted start of the label. */
const ACCEPTED: {
  screen: string;
  width: number;
  scale: number;
  text: RegExp;
  why: string;
}[] = [
  {
    screen: "workout",
    width: 320,
    scale: 200,
    text: /"(kg|Reps)"/,
    why:
      "The set table's column headers run a few px past their columns at " +
      "the extreme; the columns themselves fit, and nothing leaves the " +
      "screen (#2592).",
  },
];

/** Every Settings section, as App.tsx routes them. */
const SETTINGS_PAGES = [
  "profile",
  "account",
  "lift-plan",
  "run-plan",
  "nutrition",
  "pantry",
  "widgets",
  "hidden-posts",
  "recently-deleted-meals",
  "health",
  "shoes",
  "notifications",
  "privacy",
  "coach-voice",
  "units-appearance",
  "support-legal",
  "credits",
] as const;

const START = { latitude: 51.5074, longitude: -0.1657 };
test.use({
  geolocation: { ...START, accuracy: 5 },
  permissions: ["geolocation"],
});

test.describe("large text", () => {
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

  /** Measures the screen as it stands at each text size, then resets.
   *  `within` is the part to measure: a sheet, where the screen behind it
   *  is measured on its own. */
  async function measure(
    page: Page,
    screen: string,
    width: number,
    found: string[],
    more?: (page: Page) => Promise<string[]>,
    within = "body"
  ) {
    for (const scale of SCALES) {
      await page.evaluate((s) => {
        document.documentElement.style.fontSize = `${s}%`;
      }, scale);
      await page.waitForTimeout(400);
      /* `@max-[14em]:sr-only` is sr-only at some sizes and not at others,
         so what is clipped to nothing is read from the drawn page, at each
         size, and marked for IGNORE. */
      await page.evaluate(() => {
        for (const el of document.querySelectorAll("body [class*=':sr-only']"))
          el.toggleAttribute(
            "data-clipped-now",
            getComputedStyle(el).clipPath === "inset(50%)"
          );
      });
      const breaks = [
        ...(await layoutBreaks(page, `${within} *`, "html", IGNORE)),
        ...(await brokenWords(page, IGNORE)),
        ...(more ? await more(page) : []),
      ];
      // The page itself, which the per-element check cannot see when what
      // widens it is skipped (a chart's axis labels are aria-hidden).
      const wider = await page.evaluate(
        () =>
          Math.max(
            document.documentElement.scrollWidth,
            document.body.scrollWidth
          ) - document.documentElement.clientWidth
      );
      if (wider > 1) breaks.push(`the page scrolls sideways by ${wider}px`);
      for (const b of breaks) {
        const kept = ACCEPTED.some(
          (a) =>
            a.screen === screen &&
            a.width === width &&
            a.scale === scale &&
            a.text.test(b)
        );
        if (!kept) found.push(`${screen} ${width}px ${scale}%: ${b}`);
      }
    }
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
  }

  /** `measure`, and the words of the screen's switch at those sizes and at
   *  the normal one, where a 320px phone cut "Leaderboard". */
  async function measureWithSwitch(
    page: Page,
    screen: string,
    width: number,
    found: string[],
    name: string
  ) {
    for (const cut of await cutChoices(page, name))
      found.push(`${screen} ${width}px 100%: ${cut}`);
    await measure(page, screen, width, found, (p) => cutChoices(p, name));
  }

  /** Waits for a screen's marker, then closes anything that opened over it. */
  async function ready(page: Page, marker: ReturnType<Page["getByRole"]>) {
    await marker.waitFor({ state: "visible", timeout: 20_000 });
    for (let i = 0; i < 6; i++) {
      if (
        !(await page
          .getByRole("dialog")
          .isVisible()
          .catch(() => false))
      )
        break;
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
    }
    await page.waitForTimeout(600);
  }

  /* The Feed's sources, each name whole in its part. A part cut short
     is clipped inside the switch, where no check above looks: nothing
     leaves the screen. Explore's new-content dot made it reach past the
     screen too, but only when it showed, which depends on which read
     lands first. */
  async function wholeSources(page: Page): Promise<string[]> {
    return page
      .getByRole("radiogroup", { name: "Feed source" })
      .getByRole("radio")
      .evaluateAll((radios) =>
        radios.flatMap((radio) => {
          const label = radio.firstElementChild;
          const over = label
            ? label.getBoundingClientRect().width - radio.clientWidth
            : 0;
          return over > 1
            ? [
                `cuts "${radio.textContent?.trim()}" by ${Math.round(over)}px in the feed's source switch`,
              ]
            : [];
        })
      );
  }

  /* A flight does not scroll, so a control its words push down is off the
     screen for good, which the checks above, all of width, cannot see. */
  async function offTheFoot(page: Page): Promise<string[]> {
    return page
      .getByRole("dialog")
      .locator("button, [role=slider]")
      .evaluateAll((controls) =>
        controls.flatMap((control) => {
          const { top, bottom } = control.getBoundingClientRect();
          const past = Math.max(-top, bottom - window.innerHeight);
          const name =
            control.getAttribute("aria-label") ?? control.textContent?.trim();
          return past > 1
            ? [`"${name}" is ${Math.round(past)}px off the screen`]
            : [];
        })
      );
  }

  for (const { width, height, touch } of VIEWPORTS) {
    test(`the main screens at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];
      const nav = page.getByRole("navigation").first();

      await page.goto("");
      await ready(page, nav);
      await measure(page, "home", width, found);

      // The streak's days (Mob1 call 4): the seeded meals make a streak,
      // so the flame opens its page.
      await page
        .getByRole("button", { name: /-day streak, show the days$/ })
        .click();
      await page
        .getByRole("dialog", { name: "Your streak" })
        .waitFor({ state: "visible", timeout: 10_000 });
      await page.waitForTimeout(600);
      await measure(page, "home-streak", width, found);
      await page.keyboard.press("Escape");

      await page.goto("program");
      await ready(page, page.getByRole("heading", { name: "Train" }));
      await measure(page, "train", width, found);

      // A lift's own page (TrainWk1 call 2): the week's first lift.
      await page.goto("program/lift/0");
      await ready(
        page,
        page.getByRole("button", { name: "Reorder exercises", exact: true })
      );
      await measure(page, "lift-session", width, found);

      for (const view of ["", "lifting", "running", "body", "food"]) {
        await page.goto(view ? `history?view=${view}` : "history");
        await ready(page, nav);
        await measure(page, `history${view ? `-${view}` : ""}`, width, found);
      }

      await page.goto("food");
      await ready(page, page.getByRole("button", { name: "Enter manually" }));
      await measure(page, "food", width, found);
      await page.getByRole("button", { name: "Enter manually" }).click();
      await page.waitForTimeout(800);
      await measure(page, "food-manual-entry", width, found);
      await page.keyboard.press("Escape");

      // The focused box's Quick add list, its More row and its Quick add
      // row (Mob2), opened to fifteen.
      await page.waitForTimeout(600);
      await page.getByLabel("What did you eat").focus();
      const more = page.getByRole("button", { name: "More", exact: true });
      if (await more.isVisible({ timeout: 3_000 }).catch(() => false))
        await more.click();
      await page
        .getByRole("button", { name: /^Quick add Calories/ })
        .waitFor({ state: "visible", timeout: 20_000 });
      await measure(page, "food-quick-add", width, found);
      await page.getByLabel("What did you eat").blur();

      // A diary row's sheet, with the day's line and Copy to another day,
      // and the copy sheet it opens, from yesterday's diary: seed:rich logs
      // meals on the five days up to the one it ran on, so yesterday has
      // them whether or not the run has crossed midnight since it seeded,
      // as the edit sheet below reads it. A run seeded at 23:46 on 14
      // November 2026 reached this step after midnight and found today's
      // diary empty at 320 px.
      const yesterday = await page.evaluate(() => {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      });
      await page.goto(`food?date=${yesterday}`);
      // A diary row is named by what it shows, then ", edit".
      const diaryRow = page
        .locator("[data-food-row]")
        .getByRole("button", { name: /\bedit$/ })
        .first();
      await ready(page, diaryRow);
      await page.waitForTimeout(600);
      await diaryRow.click();
      const copy = page.getByRole("button", { name: "Copy to another day" });
      await copy.waitFor({ state: "visible", timeout: 20_000 });
      await page.waitForTimeout(800);
      await measure(page, "food-edit", width, found);
      await copy.click();
      await page
        .getByRole("dialog", { name: "Copy to another day" })
        .waitFor({ state: "visible", timeout: 20_000 });
      await page.waitForTimeout(800);
      await measure(page, "food-copy-entry", width, found);
      await page.keyboard.press("Escape");

      await page.goto("settings");
      await ready(page, nav);
      await measure(page, "settings", width, found);

      expect(found).toEqual([]);
    });

    /* How many bars a History chart draws depends on the day: the 30 days
       up to a Monday begin on a Sunday and touch six weeks, every other
       day's touch five, and a card that holds five weeks' labels need not
       hold six (binAxis.ts). So History is measured on a Monday whatever
       day this runs, at each range whose chart names every bar: a week's
       days, a month's weeks, six months. */
    test(`History's charts on a Monday at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      // The coming Monday, so everything seeded is in the past.
      const monday = new Date();
      monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7));
      monday.setHours(12, 0, 0, 0);
      await page.clock.setFixedTime(monday);
      // Six months is a Pro range (whole-app grill Q84).
      await setTestUserTier("pro");
      const found: string[] = [];
      try {
        await signInAsTestUser(page);
        const nav = page.getByRole("navigation").first();

        for (const [range, views] of [
          ["1W", [""]],
          ["1M", ["", "lifting", "running"]],
          ["6M", ["", "lifting", "running"]],
        ] as const) {
          for (const view of views) {
            await page.goto(
              `history?${view ? `view=${view}&` : ""}range=${range}`
            );
            await ready(page, nav);
            // The chart is what this measures: a page without it would pass.
            await page
              .getByTestId("axis-ends")
              .first()
              .waitFor({ state: "attached", timeout: 20_000 });
            await measure(
              page,
              `history${view ? `-${view}` : ""}-${range}-monday`,
              width,
              found
            );
          }
        }
      } finally {
        await setTestUserTier("free");
      }

      expect(found).toEqual([]);
    });

    /* Progress's Score details, open (App1 Q10): the score in its ring,
       its window and its change, the 12-week chart, the breakdown with
       the food logged and the 12-week average. They are Pro (Q84), so
       the account is Pro for the pass, and the lead above them, whose
       verdict steps down to the card's width, is measured with them. */
    test(`Progress's Score details at ${width}px`, async ({ page }) => {
      test.setTimeout(180_000);
      await sizeTo(page, { width, height, touch });
      await setTestUserTier("pro");
      const found: string[] = [];
      try {
        await signInAsTestUser(page);
        await page.goto("history?score=details");
        await ready(page, page.getByRole("region", { name: "Your score" }));
        await measure(page, "history-score-details", width, found);
      } finally {
        await setTestUserTier("free");
      }

      expect(found).toEqual([]);
    });

    test(`the everyday sheets at ${width}px`, async ({ page }) => {
      test.setTimeout(420_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];
      const sheet = page.getByRole("dialog");
      const measureSheet = async (screen: string) => {
        await sheet.last().waitFor({ state: "visible", timeout: 20_000 });
        await page.waitForTimeout(900);
        await measure(page, screen, width, found, undefined, "[role=dialog]");
      };
      const food = async () => {
        await page.goto("food");
        await ready(page, page.getByRole("button", { name: "Enter manually" }));
      };

      await food();
      await page.getByRole("button", { name: /^Water/ }).click();
      await measureSheet("food-water");
      await food();
      await page.getByRole("button", { name: /^My foods/ }).click();
      await measureSheet("food-my-foods");
      // A food the app knows, typed alone: its tap asks how much.
      await food();
      await page.getByLabel("What did you eat").fill("oatmeal");
      await page
        .getByRole("button", { name: /^Oatmeal.*Choose portion$/ })
        .first()
        .click();
      await measureSheet("food-how-much");

      /** Opens the first day of the plan, from `from`, that `has` one. */
      const logSet = page.getByRole("button", { name: /^Log (set|warm-up)\b/ });
      const openDay = async (from: number, has = logSet) => {
        for (let day = from; day < 7; day++) {
          await page.goto(`program?day=${day}&start=1`);
          const open = await has
            .first()
            .waitFor({ state: "visible", timeout: 6_000 })
            .then(() => true)
            .catch(() => false);
          if (open) return day;
        }
        throw new Error("no day of the plan opened");
      };

      const plates = page.getByRole("button", { name: "Plate calculator" });
      const day = await openDay(0, plates);
      const weight = page.getByRole("textbox", { name: /weight$/ }).first();
      await weight.fill("82");
      await weight.blur();
      await plates.first().click();
      await measureSheet("load-the-bar");
      await page.getByRole("button", { name: /^Warm-up sets/ }).click();
      await measureSheet("load-the-bar-warm-ups");
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);

      /* Swap the first lift, then do every set: Finish asks whether the
         swap stays. Nothing here is saved. */
      await page
        .getByRole("button", { name: /^More for / })
        .first()
        .click();
      await page.getByRole("button", { name: /^Swap for today/ }).click();
      await page
        .getByRole("button", { name: /^Swap for today: / })
        .first()
        .click();
      await expect(sheet).toHaveCount(0);

      // One set in, starting a workout again asks about this one.
      await logSet.first().click();
      await page.waitForTimeout(600);
      await page.goto(`program?day=${day}&start=1`);
      await sheet
        .getByRole("button", { name: "Resume workout", exact: true })
        .waitFor({ timeout: 20_000 });
      await measureSheet("resume-workout");
      await sheet
        .getByRole("button", { name: "Resume workout", exact: true })
        .click();
      await logSet.first().waitFor({ timeout: 20_000 });

      const save = page.getByRole("button", { name: "Save workout" });
      for (let i = 0; i < 60 && !(await save.isVisible()); i++) {
        for (const field of await page
          .getByRole("textbox", { name: /weight$/ })
          .all())
          if ((await field.isEnabled()) && !(await field.inputValue()))
            await field.fill("16");
        for (const name of ["End rest", "Skip rest", "Got it", "Log it anyway"])
          await page
            .getByRole("button", { name, exact: true })
            .first()
            .click({ timeout: 100 })
            .catch(() => {});
        await logSet
          .first()
          .click({ timeout: 1_000 })
          .catch(() => {});
        await page.waitForTimeout(150);
      }
      await save.click();
      await measureSheet("which-swaps-stay");

      expect(found).toEqual([]);
    });

    test(`a workout and a run at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];

      await page.goto("program");
      const more = page
        .getByRole("button", { name: /^More options for / })
        .first();
      await ready(page, more);
      await more.click();
      await page.waitForTimeout(600);
      await measure(page, "exercise-menu", width, found);
      await page.keyboard.press("Escape");

      await page.goto("program");
      const start = page.getByRole("button", {
        name: "Start workout",
        exact: true,
      });
      await ready(page, start);
      await start.click();
      const log = page.getByRole("button", { name: /^Log (set|warm-up)\b/ });
      await log.waitFor({ timeout: 20_000 });
      await page.waitForTimeout(1500);
      await measure(page, "workout", width, found);

      // The rest it starts, and the sheet that sets how long one is.
      await log.click();
      await page.getByRole("button", { name: "Skip rest" }).waitFor();
      await page.waitForTimeout(600);
      await measure(
        page,
        "workout-rest",
        width,
        found,
        undefined,
        '[aria-label="Rest timer"]'
      );
      await page
        .getByRole("button", { name: /^Rest timer for / })
        .first()
        .click();
      await page.waitForTimeout(600);
      await measure(
        page,
        "workout-rest-sheet",
        width,
        found,
        undefined,
        "[role=dialog]"
      );

      await page.goto("run");
      await page.waitForTimeout(2500);
      await measureWithSwitch(page, "run-start", width, found, "Run location");
      const freeRun = page.getByRole("button", { name: /free run/i }).first();
      const launch = page
        .getByRole("button", { name: /^start( run)?$/i })
        .first();
      const entered = await freeRun
        .click({ timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      if (!entered) await launch.click({ timeout: 10_000 });
      for (let i = 0; i < 5; i++) {
        await page.context().setGeolocation({
          latitude: START.latitude + (i * 6) / 111_320,
          longitude: START.longitude,
          accuracy: 5,
        });
        await page.waitForTimeout(2000);
      }
      await expect(
        page.getByRole("button", { name: /pause/i }).first()
      ).toBeVisible();
      await measure(page, "run-live", width, found);

      expect(found).toEqual([]);
    });

    test(`sign-in, setup, Save your plan and the trial offer at ${width}px`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      const found: string[] = [];
      const next = async () => {
        await page
          .getByRole("button", { name: /continue/i })
          .first()
          .click({ timeout: 8000 });
        await page.waitForTimeout(500);
      };

      await page.goto("/");
      await page
        .getByRole("heading", {
          name: "Run. Lift. Or do both.",
        })
        .waitFor({ timeout: 20_000 });
      await measure(page, "welcome", width, found);
      await openSignInForm(page);
      await page.waitForTimeout(500);
      await measure(page, "sign-in", width, found);
      // Setup before the account (A6).
      await page.goto("/");
      await openSetup(page);
      const email = `e2e-large-text-${width}-${Date.now()}@tropos.test`;
      await measure(page, "setup-sport", width, found);
      await page
        .getByRole("radio", { name: "Run + strength", exact: true })
        .click();
      await measure(page, "setup-goal", width, found);
      await page.getByRole("radio", { name: /build muscle/i }).click();
      await next();
      await measure(page, "setup-days", width, found);
      await next();
      await page.getByRole("button", { name: /regular runner/i }).click();
      await measure(page, "setup-running-level", width, found);
      // Where someone who runs already starts: the ongoing plan's screen.
      await next();
      await measure(page, "setup-running-ongoing", width, found);
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.getByRole("radio", { name: /race plan/i }).click();
      await next();
      await page.getByRole("radio", { name: /^full$/i }).click();
      // Run9: nothing is chosen for a new goal's event, and setup holds
      // until it is.
      await page
        .getByRole("radiogroup", { name: SETUP.raceEntry })
        .getByRole("radio", { name: SETUP.raceEntered, exact: true })
        .click();
      await page
        .getByLabel(/race target date/i)
        .fill(
          new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)
        );
      // Everything the step can hold, its closed row open.
      await page.locator("summary", { hasText: SETUP.fineTune }).click();
      // The widest a recent race's time gets: a marathon in 4:45:59.
      const recentRace = page.getByRole("region", { name: "Recent race" });
      await recentRace.getByRole("radio", { name: "Marathon" }).click();
      await recentRace.getByRole("textbox", { name: "Hours" }).fill("4");
      await recentRace.getByRole("textbox", { name: "Minutes" }).fill("45");
      await recentRace.getByRole("textbox", { name: "Seconds" }).fill("59");
      await recentRace.getByRole("radio", { name: "3–12 months ago" }).click();
      // R5: the running the plan starts from, which setup holds for.
      await page.getByRole("textbox", { name: SETUP.weekMinutes }).fill("180");
      await page.getByRole("textbox", { name: SETUP.longestRun }).fill("70");
      await page.waitForTimeout(500);
      await measure(page, "setup-running", width, found);
      await next();
      await measure(page, "setup-equipment", width, found);
      await page.getByRole("button", { name: /full gym/i }).click();
      await page.getByRole("button", { name: /some experience/i }).click();
      await next();
      // Priv1 call 1: the agreement to store health details, as asked and
      // as Not now leaves it.
      await page
        .getByRole("heading", { name: SETUP.healthDetails, level: 1 })
        .waitFor({ timeout: 8000 });
      await measure(page, "setup-health", width, found);
      await page.getByRole("button", { name: "Not now", exact: true }).click();
      await page.waitForTimeout(500);
      await measure(page, "setup-health-declined", width, found);
      await page.getByRole("button", { name: "Go back", exact: true }).click();
      await page
        .getByRole("button", { name: SETUP.agreeHealth, exact: true })
        .click();
      await page.waitForTimeout(500);
      await measure(page, "setup-limitations", width, found);
      await page.getByRole("button", { name: "None", exact: true }).click();
      await next();
      await measure(page, "setup-about-you", width, found);
      await page
        .getByRole("textbox", { name: SETUP.name, exact: true })
        .fill("Large text");
      await page.getByLabel("Weight (kg)", { exact: true }).fill("81.5");
      await page.getByLabel("Height (cm)", { exact: true }).fill("175");
      await page
        .getByRole("textbox", { name: SETUP.birthYear, exact: true })
        .fill("1995");
      await next();
      await measure(page, "setup-summary", width, found);

      // Save your plan, where the account is made; the capture rig runs no
      // Functions, so the plan it then builds is refused, and the review
      // says so with Try again.
      await page
        .getByRole("button", { name: SETUP.saveNext, exact: true })
        .click();
      await page.waitForTimeout(500);
      await measure(page, "save-your-plan", width, found);
      await saveYourPlanWithEmail(page, email, "test-password-123");
      await page
        .getByRole("button", { name: /^(Try again|Not now)$/ })
        .first()
        .waitFor({ timeout: 30_000 });

      // The same agreement for an account set up before setup asked: one
      // screen before the app, on its next open.
      await finishSetupWithoutHealthConsent(email);
      await page.goto("/");
      await page
        .getByRole("heading", { name: SETUP.healthDetails, level: 1 })
        .waitFor({ timeout: 30_000 });
      await page.waitForTimeout(500);
      await measure(page, "health-gate", width, found);
      await page.getByRole("button", { name: "Not now", exact: true }).click();
      await page.waitForTimeout(500);
      await measure(page, "health-gate-declined", width, found);

      // The trial offer that ends setup (A6 call 2), once the account has
      // agreed; on the web build it has nothing to sell.
      await page.getByRole("button", { name: "Go back", exact: true }).click();
      await page
        .getByRole("button", { name: SETUP.agreeHealth, exact: true })
        .click();
      await page
        .getByRole("navigation", { name: /main navigation/i })
        .waitFor({ timeout: 30_000 });
      await page.goto("trial-offer");
      await page
        .getByText(TRIAL_OFFER.kicker, { exact: true })
        .waitFor({ timeout: 20_000 });
      await page.waitForTimeout(500);
      await measure(page, "trial-offer", width, found);

      expect(found).toEqual([]);
    });

    test(`the help and legal pages, signed out, at ${width}px`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await sizeTo(page, { width, height, touch });
      const found: string[] = [];
      for (const route of ["support", "terms", "privacy"]) {
        await page.goto(route);
        await ready(page, page.getByRole("heading", { level: 1 }).first());
        await measure(page, route, width, found);
      }
      expect(found).toEqual([]);
    });

    test(`the Settings pages at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];
      for (const section of SETTINGS_PAGES) {
        await page.goto(`settings/${section}`);
        await ready(page, page.getByRole("heading", { level: 1 }).first());
        await measure(page, `settings-${section}`, width, found);
      }
      // My pantry's food sheet, on the food seed:rich saves.
      await page.goto("settings/pantry");
      await page.getByRole("button", { name: /^Flat white/ }).click();
      await page
        .getByRole("dialog", { name: "Edit food" })
        .waitFor({ state: "visible", timeout: 20_000 });
      await page.waitForTimeout(800);
      await measure(page, "settings-pantry-food", width, found);
      await page.keyboard.press("Escape");
      // Placing a private zone. The browser is not asked where it is, so
      // the map stands on the account's last run, or the page says it has
      // no place to show; Save is never tapped.
      await page.goto("settings/privacy");
      await page.getByRole("button", { name: "Add a zone" }).click();
      await page
        .getByRole("radiogroup", { name: "Hide everything within" })
        .waitFor({ state: "visible", timeout: 20_000 });
      await page.waitForTimeout(800);
      await measureWithSwitch(
        page,
        "settings-privacy-zone",
        width,
        found,
        "Hide everything within"
      );
      expect(found).toEqual([]);
    });

    test(`Social, a Space and a profile at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];
      const nav = page.getByRole("navigation").first();

      await page.goto("social?tab=together");
      await ready(page, nav);
      await settleCommunity(page);
      await measure(page, "social-together", width, found);

      // The inbox over it: its title and buttons, and nothing in it yet.
      await page.getByRole("button", { name: /^Notifications/ }).click();
      await page
        .getByRole("dialog", { name: "Notifications" })
        .waitFor({ state: "visible", timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "social-inbox", width, found);
      await page.keyboard.press("Escape");
      await page
        .getByRole("dialog", { name: "Notifications" })
        .waitFor({ state: "hidden", timeout: 10_000 });

      // A challenge row, opened into its sheet.
      await page
        .getByRole("region", { name: "Together" })
        .locator('li > button[aria-haspopup="dialog"]')
        .first()
        .click();
      await page
        .getByRole("dialog")
        .waitFor({ state: "visible", timeout: 10_000 });
      await measure(page, "social-together-challenge", width, found);
      await page.keyboard.press("Escape");

      // The weekly league's page (Soc15 call 3): for the seeded account,
      // which has not joined, what joining shows and Join.
      await page.goto("league");
      await ready(page, page.getByRole("button", { name: "Join the league" }));
      await measure(page, "league", width, found);

      /* The Feed on Following, the feed's own default for anyone who
         follows someone: its posts or its empty state, then the week card
         under them past its spinner. */
      await page.goto("social?tab=feed&feed=following");
      await ready(
        page,
        page
          .getByText("Nobody you follow has posted yet")
          .or(page.getByText("You don’t follow anyone yet"))
          .or(
            page
              .getByRole("button", {
                name: /^(Add a comment|View comments|[\d,.\s]+ comments?)$/,
              })
              .first()
          )
      );
      await expect(
        page.locator(
          'main [class*="animate-pulse"]:visible, main [aria-label="Loading trajectory"]:visible'
        )
      ).toHaveCount(0, { timeout: 20_000 });
      await measure(page, "social-feed-following", width, found, wholeSources);

      await page.goto("social?tab=feed&feed=explore");
      await ready(page, page.getByText("Maya Chen").first());
      await measure(page, "social-feed", width, found, wholeSources);

      // The two Spaces the seeded user is in, then the ones to join.
      await page.goto("social?tab=feed&feed=communities");
      await ready(page, page.getByRole("link", { name: /^Open Women/ }));
      await measure(page, "social-feed-spaces", width, found, wholeSources);

      // A Space the seeded user has joined, with posts in it.
      await page.goto("space/womens-running");
      await ready(
        page,
        page.getByRole("heading", { name: "Women's Running", level: 1 })
      );
      await measure(page, "space", width, found);

      // The person's own profile, as others see it.
      await page.goto("settings/profile");
      await page
        .getByRole("button", { name: "See your profile as others do" })
        .click({ timeout: 20_000 });
      await page.waitForURL(/\/user\//);
      await ready(page, page.getByRole("heading", { level: 1 }));
      await measure(page, "profile", width, found);

      // Its counts open the person's own followers and following.
      for (const list of ["followers", "following"] as const) {
        await page.goto(list);
        await ready(page, page.getByRole("heading", { level: 1 }));
        await page.waitForTimeout(1500);
        await measure(page, list, width, found);
      }

      expect(found).toEqual([]);
    });

    test(`the sheets at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];
      const dialog = page.getByRole("dialog").first();

      const weight = page.getByRole("button", { name: /^Weight\b/ }).first();
      await page.goto("");
      await ready(page, weight);
      await weight.click();
      await dialog.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "weight-sheet", width, found);
      // Closed through history: gone before the next goto, or they race.
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      const bell = page.getByRole("button", { name: /^Notifications/ });
      await page.goto("social");
      await ready(page, bell);
      await bell.click();
      await dialog.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "notifications-sheet", width, found);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      const share = page.getByRole("button", { name: "Share" }).first();
      await page.goto("run/rich-r0");
      await ready(page, share);
      await share.click();
      await dialog.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(1500);
      await measure(page, "share-sheet", width, found);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // The same run's options, and the rename sheet they open.
      await page.getByRole("button", { name: "More", exact: true }).click();
      await dialog.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "run-options-sheet", width, found);
      await dialog.getByRole("button", { name: "Rename run" }).click();
      await page
        .getByRole("dialog", { name: "Rename run" })
        .waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "rename-run-sheet", width, found);

      expect(found).toEqual([]);
    });

    test(`the detail screens at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];
      const follow = async (from: string, href: string, screen: string) => {
        await page.goto(from);
        const link = page.locator(`a[href*="${href}"]`).first();
        await link.waitFor({ state: "attached", timeout: 20_000 });
        await link.scrollIntoViewIfNeeded();
        await link.click();
        await page.waitForURL((url) => url.pathname.includes(href));
        await page.waitForTimeout(2000);
        await measureWithSwitch(page, screen, width, found, "Exercise view");
      };

      await follow("history?view=lifting", "/history/exercise/", "exercise");
      // A saved run and a saved workout, by the ids seed:rich gives them.
      for (const [path, screen] of [
        ["run/rich-r0", "run-detail"],
        ["workout/rich-w0", "workout-detail"],
      ] as const) {
        await page.goto(path);
        await ready(page, page.getByRole("heading").first());
        await page.waitForTimeout(1000);
        await measure(page, screen, width, found);
        if (screen !== "run-detail") continue;
        await page.getByRole("button", { name: "3D Flyover" }).click();
        await page.getByRole("slider", { name: "Flyover timeline" }).waitFor();
        await measure(page, "flyover", width, found, offTheFoot);
        await page.keyboard.press("Escape");
      }

      // The recap's first card, not the spinner in front of it: the page's
      // own heading is there from the first frame.
      await page.goto("review");
      await ready(
        page,
        page.getByRole("heading", {
          name: /^(Week \w+|(Last|Your|Your first) week)$/,
        })
      );
      await measure(page, "weekly-review", width, found);
      // Its share sheet: the weekly print, with a switch for the minutes.
      await page.getByRole("button", { name: "Share your week" }).click();
      await page
        .getByRole("button", { name: "Minutes" })
        .waitFor({ timeout: 20_000 });
      await page.waitForTimeout(1_200);
      await measure(
        page,
        "weekly-review-share",
        width,
        found,
        undefined,
        "[role=dialog]"
      );

      // A meal's edit sheet, from yesterday's diary. seed:rich logs meals
      // on the five days up to the one it ran on, so yesterday has them
      // whether or not the run has crossed midnight since it seeded. One
      // that seeded at 23:59 on 7 October 2026 found today's diary empty.
      const yesterday = await page.evaluate(() => {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      });
      await page.goto(`food?date=${yesterday}`);
      const meal = page
        .locator("[data-food-row]")
        .getByRole("button", { name: /\bedit$/ })
        .first();
      await ready(page, meal);
      await meal.click();
      await page.getByRole("dialog").waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "food-edit-sheet", width, found);
      await page.keyboard.press("Escape");

      // The run finish screen, handed a finished run through router
      // state as Run.tsx does (run-finish.capture.spec.ts); nothing is
      // saved.
      await page.evaluate(() => {
        const start = Date.now() - 30 * 60 * 1000;
        const points = Array.from({ length: 61 }, (_, i) => {
          const a = (i / 60) * 2 * Math.PI;
          const lat = 51.5074 + 0.0072 * Math.sin(a);
          const lon = -0.1278 + 0.0115 * Math.cos(a);
          return {
            lat,
            lon,
            rawLat: lat,
            rawLon: lon,
            altitude: 20 + 15 * Math.sin(a * 2),
            accuracy: 5,
            speed: 2.8,
            timestamp: start + i * 30_000,
          };
        });
        const splits = [372, 364, 352, 358, 354].map((paceSeconds, i) => ({
          km: i + 1,
          time: paceSeconds,
          pace: `${Math.floor(paceSeconds / 60)}:${String(paceSeconds % 60).padStart(2, "0")}`,
          paceSeconds,
          elevationGain: 6,
          elevationLoss: 6,
        }));
        history.pushState(
          {
            usr: {
              points,
              distance: 5000,
              elapsed: 1800,
              splits,
              elevationGain: 30,
              runConfig: { activityType: "tempo" },
            },
            key: "e2e-large-text-finish",
            idx: (history.state?.idx ?? 0) + 1,
          },
          "",
          "/Maiin/run-summary"
        );
        window.dispatchEvent(
          new PopStateEvent("popstate", { state: history.state })
        );
      });
      await page
        .getByRole("button", { name: "Save run", exact: true })
        .waitFor({ timeout: 20_000 });
      await page.waitForTimeout(1500);
      await measure(page, "run-summary", width, found);

      expect(found).toEqual([]);
    });

    /* The pages the notification tray opens: one shared session (seed:rich
       gives Maya's push day five props and two comments), whose comments
       are on the page, and one Space post (her "6 weeks in!", with one
       comment), again with its comments open, and a post that is not
       there. */
    test(`the one-post pages at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];
      const dialog = page.getByRole("dialog").first();

      await page.goto("activity/rich-feed-push");
      const props = page.getByRole("button", { name: /props, show list$/ });
      await ready(page, props);
      await props.click();
      await page.getByText("Jordan Reyes").waitFor({ timeout: 20_000 });
      await measure(page, "activity-post", width, found);

      // The session's comments are on its page, with the field in focus.
      await page.goto("activity/rich-feed-push?comments=1");
      await page
        .getByText("Strong session.", { exact: false })
        .waitFor({ timeout: 20_000 });
      await page.waitForTimeout(800);
      await measure(page, "activity-post-comments", width, found);

      await page.goto("space/womens-running/post/seed-maya");
      await ready(page, page.getByRole("link", { name: "Women's Running" }));
      await measure(page, "space-post", width, found);

      await page.goto("space/womens-running/post/seed-maya?comments=1");
      await dialog
        .getByText("Go for it.", { exact: false })
        .waitFor({ timeout: 20_000 });
      await page.waitForTimeout(800);
      await measure(page, "space-post-comments", width, found);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      await page.goto("space/womens-running/post/no-such-post");
      await ready(page, page.getByText("This post isn’t available"));
      await measure(page, "space-post-unavailable", width, found);

      expect(found).toEqual([]);
    });

    // seed:liftreturn's free runner, whose last run was 15 days ago.
    test(`a runner's welcome back at ${width}px`, async ({ page }) => {
      test.setTimeout(120_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page, {
        email: "runreturn-capture@tropos.test",
        password: "test-password-123",
      });
      const found: string[] = [];
      await page
        .getByRole("region", { name: "Welcome back" })
        .getByRole("button", { name: "Start easy run" })
        .waitFor({ timeout: 25_000 });
      await page.waitForTimeout(800);
      await measure(page, "run-return", width, found);
      expect(found).toEqual([]);
    });

    /* The training plan and all sessions: the plan page (with Add
       activity when today is a rest day), its week reset as opened and
       after a heavy week, the Express chooser and the usual-week editor
       the reset opens, Training history, its dates sheet and an empty
       period; then seed:fellbehind's race plan, whose week has runs to
       move, with the move sheet. */
    test(`the plan and all sessions at ${width}px`, async ({ page }) => {
      test.setTimeout(240_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];
      const dialog = page.getByRole("dialog").first();

      await page.goto("program/plan");
      await ready(page, page.getByRole("heading", { name: "Your plan" }));
      await page
        .getByRole("region", { name: "This week’s plan" })
        .getByRole("listitem")
        .first()
        .waitFor({ timeout: 20_000 });
      await measure(page, "training-plan", width, found);
      if (
        !(await page
          .getByText("Add activity:")
          .isVisible()
          .catch(() => false))
      )
        test.info().annotations.push({
          type: "skipped-surface",
          description: "plan-add-activity: today is not a rest day",
        });

      await page.goto("program/plan?reset=1");
      const layout = page.getByRole("button", {
        name: "Change usual weekly layout",
      });
      // A fresh account's plan can still be settling from the first visit.
      await layout.waitFor({ state: "visible", timeout: 60_000 });
      await ready(page, layout);
      await measure(page, "week-reset", width, found);
      await layout.click();
      await dialog.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "layout-sheet", width, found);
      // One lifting day made a rest day, so there is a change to review and
      // the plan stays valid.
      await dialog
        .getByRole("button", { name: /: Lift$/ })
        .first()
        .click({ timeout: 10_000 });
      await dialog
        .getByRole("radio", { name: "Rest", exact: true })
        .click({ timeout: 10_000 });
      await page.waitForTimeout(500);
      await measure(page, "layout-changed", width, found);
      await dialog
        .getByRole("button", { name: "Review changes" })
        .click({ timeout: 10_000 });
      await dialog
        .getByRole("heading", { name: "Your new week" })
        .waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "layout-review", width, found);
      await page.keyboard.press("Escape");

      // The reset as the weekly review opens it after "a bit much": the
      // dose comes first. The router reads the feel from history state.
      await page.goto("program/plan?reset=1");
      await layout.waitFor({ state: "visible", timeout: 60_000 });
      await page.evaluate(() => {
        const state = window.history.state as { idx?: number } | null;
        const next = {
          usr: { resetFeel: "a_bit_much" },
          key: "large-text",
          idx: (state?.idx ?? 0) + 1,
        };
        window.history.pushState(next, "", window.location.href);
        window.dispatchEvent(new PopStateEvent("popstate", { state: next }));
      });
      await page
        .getByText("You said last week felt like a bit much.")
        .waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "week-reset-heavy", width, found);
      const express = page.getByRole("button", {
        name: "Use this week’s Express session",
      });
      if (await express.isVisible().catch(() => false)) {
        await express.click();
        await page
          .getByRole("dialog")
          .getByText("How do you want to train today?")
          .waitFor({ timeout: 20_000 });
        await page.waitForTimeout(800);
        await measure(page, "reset-express", width, found);
        await page.keyboard.press("Escape");
      } else {
        test.info().annotations.push({
          type: "skipped-surface",
          description: "reset-express: no lift left this week",
        });
      }

      await page.goto("history/sessions");
      const dates = page.locator('button[aria-haspopup="dialog"]').first();
      await ready(page, dates);
      await page
        .getByRole("region", { name: "Saved sessions" })
        .getByRole("link")
        .first()
        .waitFor({ timeout: 20_000 });
      await measure(page, "training-history", width, found);
      await dates.click();
      await dialog.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await measure(page, "history-dates", width, found);
      await page.keyboard.press("Escape");

      // A period with nothing in it offers the last session.
      await page.goto("history/sessions?from=2099-01-01&to=2099-01-31");
      const jump = page.getByRole("button", {
        name: "Jump to your last session",
      });
      await jump.waitFor({ timeout: 20_000 });
      await ready(page, jump);
      await measure(page, "history-empty", width, found);

      expect(found).toEqual([]);
    });

    test(`a race plan's week and its run move at ${width}px`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page, {
        email: "fellbehind-capture@tropos.test",
        password: "test-password-123",
      });
      const found: string[] = [];
      const dialog = page.getByRole("dialog").first();
      await page.goto("program/plan");
      await ready(page, page.getByRole("heading", { name: "Your plan" }));
      await measure(page, "race-plan", width, found);
      // A week whose runs have all passed (late on a Sunday) has none to
      // move; the plan page above still measured.
      const move = page.getByRole("button", { name: "Move a run" });
      if (await move.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await move.click();
        await dialog.waitFor({ timeout: 10_000 });
        await page.waitForTimeout(800);
        await measure(page, "move-run", width, found);
      } else {
        test.info().annotations.push({
          type: "skipped-surface",
          description: "move-run: no run left to move this week",
        });
      }

      // A run's own page (TrainWk1 call 2), from the ⋯ on the Run tab's
      // card: the day's run, or the week's next one. A week with none
      // left to start has no ⋯; the plan page above still measured.
      await page.goto("program?tab=run");
      const manage = page.getByRole("button", {
        name: "Manage session",
        exact: true,
      });
      if (
        await manage.waitFor({ state: "visible", timeout: 20_000 }).then(
          () => true,
          () => false
        )
      ) {
        await manage.click();
        await ready(page, page.getByText("Manage run", { exact: true }));
        // "Count Monday’s run for this" names the day of the run it would
        // count, so the word it has to fit changes with today. It is
        // measured at the longest of the seven.
        await page
          .getByRole("button", { name: /^Count .+’s run for this$/ })
          .evaluateAll((buttons) => {
            for (const node of buttons.flatMap((b) => [...b.childNodes]))
              if (node.nodeType === Node.TEXT_NODE && node.textContent)
                node.textContent = node.textContent.replace(
                  /\w+day/,
                  "Wednesday"
                );
          });
        await measure(page, "run-session", width, found);
      } else {
        test.info().annotations.push({
          type: "skipped-surface",
          description: "run-session: no run left to start this week",
        });
      }

      expect(found).toEqual([]);
    });

    // seed:circles: a Circle of two whose code works for another day,
    // in the sheet its card opens.
    test(`a Circle's invite code at ${width}px`, async ({ page }) => {
      test.setTimeout(180_000);
      await sizeTo(page, { width, height, touch });
      const found: string[] = [];
      const dialog = page.getByRole("dialog");

      await signInAsTestUser(page, {
        email: "circles-capture@tropos.test",
        password: "test-password-123",
      });
      await page.goto("social?tab=together");
      await page
        .getByRole("button", { name: /autumn strength crew/i })
        .click({ timeout: 20_000 });
      await dialog
        .getByText(/^Works until /)
        .waitFor({ state: "visible", timeout: 20_000 });
      await page.waitForTimeout(800);
      await measure(page, "circle-code-live", width, found);
      expect(found).toEqual([]);
    });

    // And a Circle of one whose code has expired: its invite sheet, then
    // its own sheet, each offering only a new code.
    test(`an expired Circle invite code at ${width}px`, async ({ page }) => {
      test.setTimeout(180_000);
      await sizeTo(page, { width, height, touch });
      const found: string[] = [];
      const dialog = page.getByRole("dialog");

      await signInAsTestUser(page, {
        email: "circles-expired-capture@tropos.test",
        password: "test-password-123",
      });
      await page.goto("social?tab=together");
      await page
        .getByRole("button", { name: "Invite someone", exact: true })
        .click({ timeout: 20_000 });
      await dialog
        .getByRole("button", { name: "Make a new code", exact: true })
        .waitFor({ state: "visible", timeout: 20_000 });
      await page.waitForTimeout(800);
      await measure(page, "circle-invite-expired", width, found);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      await page
        .getByRole("button", { name: /lunchtime lifters/i })
        .click({ timeout: 20_000 });
      await dialog
        .getByRole("button", { name: "Make a new code", exact: true })
        .waitFor({ state: "visible", timeout: 20_000 });
      await page.waitForTimeout(800);
      await measure(page, "circle-detail-expired", width, found);

      expect(found).toEqual([]);
    });

    /* A workout left open, as the app keeps it: started, one set done and
       closed, which leaves its draft on the phone. First the day's own
       programme workout, which Home's and Train's day cards show in
       Start's place; then a saved routine's (seed:rich saves Maya's push
       day), newer, which they show on its own above the day. */
    test(`a workout in progress at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];

      // The warm-ups first, then the first working set, which is what the
      // strip counts.
      const leaveAfterOneSet = async () => {
        // A routine saved from someone's post carries no loads, and a
        // loaded lift can't be logged at 0 kg: give its empty sets one.
        for (let i = 0; i < 4; i++) {
          // The active set row: give an empty loaded set a weight first.
          const weight = page
            .locator('[data-set-active="true"]')
            .getByRole("textbox", { name: /weight$/ });
          await weight.waitFor({ timeout: 20_000 });
          if ((await weight.getAttribute("placeholder")) === "–")
            await weight.fill("20");
          const next = page.getByRole("button", {
            name: /^Log (set|warm-up)\b/,
          });
          const name = (await next.textContent())?.replace(/\s+/g, " ").trim();
          await next.click();
          await page.waitForTimeout(500);
          if (name?.startsWith("Log set 1 ")) break;
        }
        await page
          .getByRole("button", { name: "Close workout", exact: true })
          .click();
        await page.waitForURL((url) => url.pathname.endsWith("/program"));
      };
      const strip = (name: RegExp) => page.getByRole("group", { name }).first();

      await page.goto("program");
      const start = page.getByRole("button", {
        name: "Start workout",
        exact: true,
      });
      await ready(page, start);
      await start.click();
      await leaveAfterOneSet();

      await page.goto("");
      await ready(page, strip(/ in progress$/));
      await measure(page, "home-in-progress-programme", width, found);
      await page.goto("program");
      await ready(page, strip(/ in progress$/));
      await measure(page, "train-in-progress-programme", width, found);

      // The day's workout is still unfinished, so this one asks first.
      await page.goto("routine/rich-routine-push");
      const other = page.getByRole("button", { name: "Start Push day" });
      await other.waitFor({ timeout: 20_000 });
      await page.waitForTimeout(900);
      await measure(
        page,
        "start-another",
        width,
        found,
        undefined,
        "[role=dialog]"
      );
      await other.click();
      await leaveAfterOneSet();

      await page.goto("");
      await ready(page, strip(/^Push day in progress$/));
      await measure(page, "home-in-progress-routine", width, found);
      await page.goto("program");
      await ready(page, strip(/^Push day in progress$/));
      await measure(page, "train-in-progress-routine", width, found);

      expect(found).toEqual([]);
    });

    /* An empty workout's review (Mob2 calls 11 and 12): its Name and
       Started rows, and the sheet each opens. Push-ups, so the set needs
       no weight, and Finish after the first working set. */
    test(`an empty workout's review at ${width}px`, async ({ page }) => {
      test.setTimeout(240_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];

      await page.goto("empty-workout");
      const add = page.getByRole("button", {
        name: "Add exercise",
        exact: true,
      });
      await ready(page, add);
      await measure(page, "empty-workout", width, found, () =>
        // Its suggestions' names keep room for their longest word, and the
        // line between two rows starts where the names do.
        page
          .getByRole("button", { name: /^Add (?!exercise$)/ })
          .evaluateAll((rows) =>
            rows.flatMap((row) => {
              const name = row.querySelector<HTMLElement>(".break-words")!;
              name.style.overflowWrap = "normal";
              const cut = name.scrollWidth - name.clientWidth;
              name.style.overflowWrap = "";
              const li = row.closest("li")!;
              const line =
                li.getBoundingClientRect().left +
                parseFloat(getComputedStyle(li, "::after").left);
              const off = Math.round(line - name.getBoundingClientRect().left);
              return [
                ...(cut > 1
                  ? [`"${name.textContent}" breaks a word, ${cut}px short`]
                  : []),
                ...(li.nextElementSibling && Math.abs(off) > 1
                  ? [`the line under "${name.textContent}" is ${off}px off`]
                  : []),
              ];
            })
          )
      );
      await add.click();

      // The exercise picker with a kit, a muscle and an exercise picked.
      const picker = page.getByRole("dialog", { name: "Add exercise" });
      await picker
        .getByRole("combobox", { name: "Filter by equipment" })
        .selectOption("Dumbbells");
      const chest = picker.getByRole("button", { name: "Chest", exact: true });
      await chest.click();
      await picker.getByRole("checkbox").first().click();
      await picker
        .getByRole("button", { name: "Add 1 exercise", exact: true })
        .waitFor({ timeout: 10_000 });
      await page.waitForTimeout(600);
      // It covers the whole screen, so what is under it is not on show.
      const under = (visibility: string) =>
        page.evaluate((v) => {
          document.getElementById("root")!.style.visibility = v;
        }, visibility);
      await under("hidden");
      await measure(page, "exercise-picker", width, found, async () => {
        const cut = await chest.evaluate(
          (chip) =>
            chip.getBoundingClientRect().height -
            chip.parentElement!.clientHeight
        );
        return cut > 1
          ? [`the muscles' row cuts its chips by ${Math.round(cut)}px`]
          : [];
      });
      await under("");
      await picker.getByRole("button", { name: "Clear selection" }).click();
      await picker
        .getByRole("combobox", { name: "Filter by equipment" })
        .selectOption("Any kit");

      await page
        .getByRole("textbox", { name: "Search exercises" })
        .fill("Push-Ups");
      await page
        .getByRole("checkbox", { name: "Push-Ups", exact: true })
        .first()
        .click();
      await page.getByRole("button", { name: /^Add \d+ exercises?$/ }).click();
      for (let i = 0; i < 4; i++) {
        const next = page.getByRole("button", { name: /^Log (set|warm-up)\b/ });
        await next.waitFor({ timeout: 20_000 });
        const name = (await next.textContent())?.replace(/\s+/g, " ").trim();
        await next.click();
        await page.waitForTimeout(500);
        if (name?.startsWith("Log set 1 ")) break;
      }
      await page
        .getByRole("button", { name: "Finish workout", exact: true })
        .first()
        .click();
      const started = page.getByRole("button", { name: /^Started: / });
      await started.waitFor({ timeout: 20_000 });
      await page.waitForTimeout(800);
      await measure(page, "workout-review", width, found);

      await started.click();
      await page
        .getByRole("dialog", { name: "When you started" })
        .waitFor({ timeout: 10_000 });
      await page.waitForTimeout(600);
      await measure(page, "start-time-sheet", width, found);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.waitForTimeout(600);

      await page.getByRole("button", { name: /^Name: / }).click();
      await page
        .getByRole("dialog", { name: "Name this workout" })
        .waitFor({ timeout: 10_000 });
      await page.waitForTimeout(600);
      await measure(page, "rename-sheet", width, found);

      expect(found).toEqual([]);
    });

    /* Circuit mode (Circ1), on a clock the spec moves on
       (helpers/circuit.ts). Nothing is saved. */
    test(`a circuit at ${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];

      await openCircuit(page);
      await ready(page, page.getByRole("heading", { name: "Circuit" }));
      await measure(page, "circuit-picker", width, found);

      await page.getByRole("button", { name: TEN_MINUTE_CIRCUIT }).click();
      await runCircuitUntil(page, page.getByText("Work", { exact: true }));
      await measure(page, "circuit-work", width, found);
      await runCircuitUntil(page, page.getByText("Rest", { exact: true }));
      await measure(page, "circuit-rest", width, found);

      await page.getByRole("button", { name: "End circuit" }).click();
      const ask = page.getByRole("alertdialog");
      const keepGoing = ask.getByRole("button", { name: "Keep going" });
      await keepGoing.waitFor({ state: "visible", timeout: 10_000 });
      await page.waitForTimeout(600);
      await measure(page, "circuit-end-question", width, found);
      await keepGoing.click();
      await expect(ask).toHaveCount(0, { timeout: 10_000 });

      // On past the circuit's 10 minutes: it finishes by itself.
      await runCircuitClock(page, 600);
      await page
        .getByText("How did it feel?")
        .waitFor({ state: "visible", timeout: 20_000 });
      await page.waitForTimeout(600);
      await measure(page, "circuit-finish", width, found);

      expect(found).toEqual([]);
    });

    test(`the Pro page at ${width}px`, async ({ page }) => {
      test.setTimeout(120_000);
      await sizeTo(page, { width, height, touch });
      await signInAsTestUser(page);
      const found: string[] = [];

      await page.goto("upgrade?from=onboarding");
      await page
        .getByRole("heading", { name: /your plan is ready/i })
        .waitFor({ timeout: 15_000 });
      await measure(page, "pro-offer", width, found);
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page
        .getByRole("heading", { name: /choose your plan/i })
        .waitFor({ timeout: 10_000 });
      await measure(page, "pro-plans", width, found);

      expect(found).toEqual([]);
    });
  }
});
