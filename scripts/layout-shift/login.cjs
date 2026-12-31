// Signs the emulator's fixture account in through the app's own form, as
// e2e/helpers/auth.ts does, and saves the session for the configs here.
//
//   node scripts/layout-shift/login.cjs        (PORT picks the preview)
//
// The account is the one seed:e2e makes on the local Auth emulator, and its
// email and password are read from e2e/helpers/auth.ts, their one home. It
// is not anyone's sign-in, and this refuses any address but localhost.
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");
const { withoutFirestoreCopy } = require("./session.cjs");
const {
  baseURL,
  firstVisitSession: sessionFile,
  uidFile,
} = require("./common.cjs");

const fixture = fs.readFileSync(
  path.join(__dirname, "..", "..", "e2e", "helpers", "auth.ts"),
  "utf8"
);
const field = (name) =>
  new RegExp(`TEST_USER = \\{[^}]*?${name}: "([^"]+)"`, "s").exec(fixture)?.[1];
const email = field("email");
const password = field("password");

(async () => {
  if (new URL(baseURL).hostname !== "localhost")
    throw new Error("the rig signs in on localhost only");
  if (!email || !password)
    throw new Error("TEST_USER not found in e2e/helpers/auth.ts");

  const listed = await fetch(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-tropos/accounts:batchGet?maxResults=500",
    { headers: { Authorization: "Bearer owner" } }
  ).then((response) => response.json());
  const account = (listed.users || []).find((user) => user.email === email);
  if (!account)
    throw new Error(
      `${email} is not on the Auth emulator: run the seed chain first`
    );

  const browser = await chromium.launch({
    channel: process.env.CHROME_PATH ? undefined : "chrome",
    executablePath: process.env.CHROME_PATH || undefined,
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    bypassCSP: true,
    colorScheme: "dark",
  });
  const page = await context.newPage();
  await page.goto(baseURL);
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  const emailField = page.locator("#login-email");
  await signIn
    .or(emailField)
    .first()
    .waitFor({ state: "visible", timeout: 30000 });
  if (!(await emailField.isVisible())) await signIn.first().click();
  await emailField.fill(email);
  await page.fill("#login-password", password);
  await page.locator('button[type="submit"]').first().click();
  await page
    .locator("nav")
    .first()
    .waitFor({ state: "visible", timeout: 30000 });
  await page.waitForTimeout(1500);

  fs.mkdirSync(path.dirname(sessionFile), { recursive: true });
  const session = await context.storageState({ indexedDB: true });
  await browser.close();
  // A session is tied to its address, port included: one login per PORT.
  fs.writeFileSync(sessionFile, JSON.stringify(withoutFirestoreCopy(session)));
  fs.writeFileSync(uidFile, account.localId);
  console.log(
    `signed in; session saved to ${path.relative(process.cwd(), sessionFile)}`
  );
})().catch((error) => {
  console.error(String(error.message).split("\n")[0]);
  process.exit(1);
});
