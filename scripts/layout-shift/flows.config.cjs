// What people do on the main screens, for the shifts that come after a tap.
// A shift that follows a tap at once is the page answering; one that comes
// when a read lands a second later is not (report.cjs shows which).
//
//   ONLY   comma-separated flow names, to run a few
//   FLOWS  signed-out runs the sign-in form's flows, with no session
//   HALF   1 or 2: every other flow, so two runs can share the machine
//
// Each step is written to out/layout-shift/flow-steps-<PORT>.log as done or
// MISSED, so a report can say which were really driven.
const fs = require("fs");
const path = require("path");
const common = require("./common.cjs");

const stepLog = path.join(
  process.cwd(),
  "out",
  "layout-shift",
  `flow-steps-${common.port}.log`
);
const stepsFor = (flow) => async (name, action) => {
  let result = "done";
  try {
    await action();
  } catch (error) {
    result = `MISSED\t${String(error.message).split("\n")[0].slice(0, 140)}`;
  }
  fs.mkdirSync(path.dirname(stepLog), { recursive: true });
  fs.appendFileSync(stepLog, `${flow}\t${name}\t${result}\n`);
};
const wait = (page, ms = 2500) => page.waitForTimeout(ms);
const loaded = (page) => common.ready(page).catch(() => {});
const within = { timeout: 8000 };
const tab = (page, name) =>
  page
    .getByRole("navigation")
    .getByRole("link", { name, exact: true })
    .click(within);
const radio = (page, name) =>
  page.getByRole("radio", { name, exact: true }).first().click(within);

const flows = {
  // Home: open a day, another, close it, the Left and Logged switch, water.
  "home-peek-water": {
    route: "/Maiin/",
    steps: async (page) => {
      const step = stepsFor("home-peek-water");
      await step("open Wednesday", () =>
        page
          .getByRole("button", { name: /^Wednesday / })
          .first()
          .click(within)
      );
      await wait(page);
      await step("open Friday", () =>
        page
          .getByRole("button", { name: /^Friday / })
          .first()
          .click(within)
      );
      await wait(page);
      await step("close the day", () =>
        page
          .getByRole("button", { name: /^Friday / })
          .first()
          .click(within)
      );
      await wait(page);
      await step("Left to Logged", () =>
        page.getByRole("button", { name: "Logged", exact: true }).click(within)
      );
      await wait(page, 1500);
      await step("add water", () =>
        page
          .getByRole("button", { name: /^Add \d+ ml$/ })
          .first()
          .click(within)
      );
      await wait(page, 3500);
    },
  },
  // Train: Lift to Run and back.
  "train-tabs": {
    route: "/Maiin/program",
    steps: async (page) => {
      const step = stepsFor("train-tabs");
      await step("Run", () => radio(page, "Run"));
      await loaded(page);
      await step("Lift", () => radio(page, "Lift"));
      await wait(page, 4000);
    },
  },
  // Social: Feed, props on the first post, back to Together.
  "social-tabs-props": {
    route: "/Maiin/social",
    steps: async (page) => {
      const step = stepsFor("social-tabs-props");
      await step("Feed", () => radio(page, "Feed"));
      await loaded(page);
      await step("give props", () =>
        page
          .getByRole("button", { name: /^(Give props|Props given)$/ })
          .first()
          .click(within)
      );
      await wait(page, 3000);
      await step("Together", () => radio(page, "Together"));
      await wait(page, 5000);
    },
  },
  // Progress: change the range twice.
  "progress-range": {
    route: "/Maiin/history",
    steps: async (page) => {
      const step = stepsFor("progress-range");
      await step("3M", () => radio(page, "3M"));
      await wait(page, 5000);
      await step("1W", () => radio(page, "1W"));
      await wait(page, 5000);
    },
  },
  // Saved sessions: filter to runs and back.
  "sessions-filter": {
    route: "/Maiin/history/sessions",
    steps: async (page) => {
      const step = stepsFor("sessions-filter");
      await step("Runs", () => radio(page, "Runs"));
      await wait(page, 4000);
      await step("All", () => radio(page, "All"));
      await wait(page, 4000);
    },
  },
  // Food: the left and logged switch, both ways.
  "food-switch": {
    route: "/Maiin/food",
    steps: async (page) => {
      const step = stepsFor("food-switch");
      await step("Logged", () =>
        page
          .getByRole("button", { name: /logged/i })
          .first()
          .click(within)
      );
      await wait(page, 3000);
      await step("Left", () =>
        page
          .getByRole("button", { name: /remaining|left/i })
          .first()
          .click(within)
      );
      await wait(page, 3000);
    },
  },
  // The tab bar: each tab, and Home again once it has been read.
  "tabs-home-food-home": {
    route: "/Maiin/",
    steps: async (page) => {
      const step = stepsFor("tabs-home-food-home");
      await step("Food", () => tab(page, "Food"));
      await loaded(page);
      await step("Home", () => tab(page, "Home"));
      await wait(page, 4000);
      await step("Progress", () => tab(page, "Progress"));
      await loaded(page);
      await step("Social", () => tab(page, "Social"));
      await loaded(page);
      await step("Train", () => tab(page, "Train"));
      await loaded(page);
      await step("Home again", () => tab(page, "Home"));
      await wait(page, 4000);
    },
  },
  // Settings: a switch that shows a time under it.
  "settings-notifications": {
    route: "/Maiin/settings/notifications",
    steps: async (page) => {
      const step = stepsFor("settings-notifications");
      await step("first switch on", () =>
        page.getByRole("switch").first().click(within)
      );
      await wait(page, 3000);
      await step("first switch back", () =>
        page.getByRole("switch").first().click(within)
      );
      await wait(page, 3000);
    },
  },
  // The workout: start it and log the first set, which starts the rest.
  "workout-log-set": {
    route: "/Maiin/program/lift/0",
    steps: async (page) => {
      const step = stepsFor("workout-log-set");
      await step("Start workout", () =>
        page
          .getByRole("button", { name: "Start workout", exact: true })
          .first()
          .click(within)
      );
      await wait(page, 5000);
      await step("log the first set", () =>
        page
          .getByRole("button", { name: /^Log (set|warm-up)\b/ })
          .first()
          .click(within)
      );
      await wait(page, 5000);
      await step("log the next set", () =>
        page
          .getByRole("button", { name: /^Log (set|warm-up)\b/ })
          .first()
          .click(within)
      );
      await wait(page, 4000);
    },
  },
};

// Signed out: the sign-in form's messages. FLOWS=signed-out runs these.
const signedOutFlows = {
  "sign-in-errors": {
    route: "/Maiin/",
    steps: async (page) => {
      const step = stepsFor("sign-in-errors");
      await step("open Sign in", () =>
        page
          .getByRole("button", { name: "Sign in", exact: true })
          .first()
          .click(within)
      );
      await page
        .locator("#login-email")
        .waitFor({ state: "visible", timeout: 20000 })
        .catch(() => {});
      await wait(page, 2000);
      await step("submit it empty", () =>
        page.locator('button[type="submit"]').first().click(within)
      );
      await wait(page, 3000);
      await step("a wrong password", async () => {
        await page.fill("#login-email", "nobody@tropos.test");
        await page.fill("#login-password", "not-the-password");
        await page.locator('button[type="submit"]').first().click(within);
      });
      await wait(page, 6000);
    },
  },
};

const signedOut = process.env.FLOWS === "signed-out";
const set = signedOut ? signedOutFlows : flows;
const names = Object.keys(set);
const only = (process.env.ONLY || "").split(",").filter(Boolean);
const half = Number(process.env.HALF || 0);
const chosen = only.length
  ? names.filter((name) => only.includes(name))
  : names.filter((_, i) => !half || i % 2 === half - 1);

module.exports = {
  ...common,
  storageState: signedOut ? undefined : common.sessionFile,
  widths: { mobile: [390, 844] },
  routes: [],
  flows: Object.fromEntries(chosen.map((name) => [name, set[name]])),
};
