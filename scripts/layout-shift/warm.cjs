// Saves the session of a second visit: opens every signed-in page once
// with the session login.cjs saved, then saves it again with what the app
// keeps on the phone between visits (the heights and facts its
// placeholders are drawn from: DESIGN_GUIDE §10a).
//
//   node scripts/layout-shift/warm.cjs          (after login.cjs; PORT, DAYS_AHEAD)
//   SESSION=warm node scripts/layout-shift/shifts.cjs run … after-warm
//
// A first visit has nothing remembered, so a block whose height is only
// known once it has been drawn moves once on that visit and holds on every
// one after. Measure both: login.cjs's session is the first visit, this
// one every later visit. Home remembers by the day of the week, so run it
// once for each DAYS_AHEAD you measure. Each day has its own saved session:
// a later day starts from today's, as a phone opened the next day would,
// and saves beside it. Run again, it adds to the one it saved before.
const fs = require("fs");
const { chromium } = require("playwright-core");
const common = require("./common.cjs");
const { signedIn } = require("./routes.cjs");
const { withoutFirestoreCopy } = require("./session.cjs");

(async () => {
  if (new URL(common.baseURL).hostname !== "localhost")
    throw new Error("the rig opens localhost only");
  const from = [
    common.warmSession,
    common.todayWarmSession,
    common.firstVisitSession,
  ].find((file) => fs.existsSync(file));
  if (!from) throw new Error("no session yet: run login.cjs first");

  const browser = await chromium.launch({
    channel: process.env.CHROME_PATH ? undefined : "chrome",
    executablePath: process.env.CHROME_PATH || undefined,
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    storageState: from,
    ...common.contextOptions,
  });
  await context.addInitScript(common.initScript, common.initScriptArg);
  const page = await context.newPage();
  for (const route of signedIn) {
    await page.goto(new URL(route, common.baseURL).href, {
      waitUntil: "load",
      timeout: 120000,
    });
    await common.ready(page).catch(() => {});
    // A block's height is stored as it is measured, a moment after it lands.
    await page.waitForTimeout(500);
  }
  const session = await context.storageState({ indexedDB: true });
  await browser.close();
  fs.writeFileSync(
    common.warmSession,
    JSON.stringify(withoutFirestoreCopy(session))
  );
  const kept = session.origins
    .flatMap((origin) => origin.localStorage || [])
    .filter((item) => item.name.includes("tropos")).length;
  console.log(`opened ${signedIn.length} pages; ${kept} things kept`);
})().catch((error) => {
  console.error(String(error.message).split("\n")[0]);
  process.exit(1);
});
