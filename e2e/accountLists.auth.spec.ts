/**
 * What a person adds for themselves follows them to another phone: exercises
 * they made, rides and swims, interval workouts and their shoes' roles.
 *
 * One account on three phones, each a browser context with its own web
 * storage. A holds one of each as the app kept them before 30 December 2026,
 * in web storage alone. B is new and empty. C was away, with an old list of
 * its own and one exercise deleted since. The app's own writes, the real SDK
 * and firestore.rules, against the emulators.
 */
import {
  test,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { signInAsTestUser, TEST_USER } from "./helpers/auth";
import { emulatorActive } from "./helpers/emulator";
import { emulatorAdmin } from "./helpers/realCallables";

const DAY_MS = 86_400_000;
const dayKey = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * DAY_MS).toISOString().slice(0, 10);

const BAR = "custom-zercher-hold-lq1a";
const BAND = "custom-band-drag-lq1b";
const SLED = "custom-sled-drag-lq1c";
const exercise = (id: string, name: string, equipment: string) => ({
  id,
  name,
  category: "Legs",
  muscleGroup: "Quadriceps & Glutes",
  equipment,
  caloriesPerMinute: 6.5,
  custom: true,
  createdAtMs: Date.now() - 9 * DAY_MS,
});
/** Phone A's lists, as the app wrote them to web storage. */
const PHONE_A = {
  "tropos.lifting.customExercises": [
    exercise(BAR, "Zercher Hold", "Barbell"),
    exercise(BAND, "Band Drag", "Machine"),
  ],
  "tropos.running.crossTraining": [
    {
      id: "xt-swim-mfx0abcd-q9z8",
      date: dayKey(1),
      sport: "swim",
      durationMin: 40,
      effort: "moderate",
      distanceM: 1500,
      createdAtMs: Date.now() - DAY_MS,
    },
  ],
  "tropos.running.customIntervals": [
    {
      id: "iv-mfx0abcd-x1y2",
      name: "Track 12 × 400",
      builtIn: false,
      spec: { reps: 12, workDistance: 400, restDuration: 60 },
    },
  ],
  "tropos.running.shoeRoles": { peg: "race" },
};

/** The phone's signal. The app and the SDK go by `navigator.onLine` and its
 *  events; the emulator is unreachable as well, for a page opened offline. */
const FIRESTORE = /127\.0\.0\.1:8080|localhost:8080/;
async function signal(page: Page, on: boolean) {
  if (on) await page.context().unroute(FIRESTORE);
  else await page.context().route(FIRESTORE, (route) => route.abort());
  await page.evaluate((online) => {
    sessionStorage.setItem("tropos-e2e-offline", online ? "" : "1");
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, on);
}

async function phone(
  browser: Browser,
  uid: string,
  kept: Record<string, unknown> = {}
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 1,
    timezoneId: "UTC",
    reducedMotion: "reduce",
  });
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "onLine", {
      configurable: true,
      get: () => !sessionStorage.getItem("tropos-e2e-offline"),
    });
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = ".firebase-emulator-warning{display:none !important}";
      document.head.appendChild(style);
    });
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.evaluate(
    ([owner, lists]) => {
      for (const [key, list] of Object.entries(lists))
        localStorage.setItem(`${owner}:${key}`, JSON.stringify(list));
    },
    [uid, kept] as const
  );
  return { context, page };
}
const storage = (page: Page, uid: string, key: string) =>
  page.evaluate((k) => localStorage.getItem(k), `${uid}:${key}`);

async function openPicker(page: Page) {
  await page.goto("/Maiin/empty-workout");
  await page.getByRole("button", { name: "Add exercise" }).first().click();
  await expect(page.getByLabel("Search exercises")).toBeVisible();
}
async function customExercise(page: Page, name: string) {
  await openPicker(page);
  await page.getByLabel("Search exercises").fill(name);
  await page.getByRole("button", { name: `${name} details` }).click();
  await page.getByRole("button", { name: "Edit custom exercise" }).click();
}
async function openIntervals(page: Page) {
  await page.goto("/Maiin/run");
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("button", { name: /^Selected run type/ }).click();
  await page
    .getByRole("dialog", { name: "Choose run type" })
    .getByRole("button", { name: /^Intervals/ })
    .click();
  await page.getByRole("button", { name: "Customise", exact: true }).click();
}

test.describe("what a person adds, on every phone they sign in on", () => {
  test.skip(!emulatorActive, "Requires local Firebase emulators.");
  test.setTimeout(240_000);

  test("comes with the account, and stays deleted once deleted", async ({
    browser,
  }) => {
    const { auth, db, Timestamp } = emulatorAdmin();
    const user = await auth.createUser({
      email: `lists-${Date.now()}@tropos.test`,
      password: TEST_USER.password,
      emailVerified: true,
    });
    const me = db.doc(`users/${user.uid}`);
    const creds = { email: user.email!, password: TEST_USER.password };
    const opened: BrowserContext[] = [];
    const open = async (kept?: Record<string, unknown>) => {
      const { context, page } = await phone(browser, user.uid, kept);
      opened.push(context);
      return page;
    };
    const held = async (folder: string) =>
      Object.fromEntries(
        (await me.collection(folder).get()).docs.map((d) => [d.id, d.data()])
      );
    try {
      const seed = db.doc(
        `users/${(await auth.getUserByEmail(TEST_USER.email)).uid}`
      );
      await me.set({ ...(await seed.get()).data(), uid: user.uid });
      const plan = await seed.collection("programState").doc("current").get();
      if (plan.exists)
        await me.collection("programState").doc("current").set(plan.data()!);
      await me
        .collection("shoes")
        .doc("peg")
        .set({
          name: "Pegasus 41",
          brand: "Nike",
          totalKm: 210,
          maxKm: 700,
          isDefault: true,
          retired: false,
          addedAt: Timestamp.fromMillis(Date.now() - 60 * DAY_MS),
          alert85Shown: false,
          alert100Shown: false,
        });
      await me
        .collection("workouts")
        .doc("before")
        .set({
          date: dayKey(3),
          createdAt: Timestamp.fromMillis(Date.now() - 3 * DAY_MS),
          durationMinutes: 40,
          totalCalories: 200,
          totalVolume: 1500,
          source: "free",
          exercises: [
            {
              exerciseId: BAR,
              exerciseName: "Zercher Hold",
              category: "Legs",
              caloriesBurned: 0,
              sets: [1, 2, 3].map((setNumber) => ({
                setNumber,
                reps: 8,
                weightKg: 62.5,
              })),
            },
          ],
        });

      // ── A opens the new app: its four things go to the account, once.
      const a = await open(PHONE_A);
      await signInAsTestUser(a, creds);
      await expect
        .poll(async () => Object.keys(await held("customExercises")).sort())
        .toEqual([BAND, BAR].sort());
      expect((await held("customExercises"))[BAR]).toEqual({
        name: "Zercher Hold",
        category: "Legs",
        muscleGroup: "Quadriceps & Glutes",
        equipment: "Barbell",
        caloriesPerMinute: 6.5,
        createdAtMs: PHONE_A["tropos.lifting.customExercises"][0].createdAtMs,
      });
      await expect
        .poll(async () => (await held("customIntervals"))["iv-mfx0abcd-x1y2"])
        .toMatchObject({
          name: "Track 12 × 400",
          spec: { reps: 12, workDistance: 400, restDuration: 60 },
        });
      await expect
        .poll(
          async () => (await held("crossTraining"))["xt-swim-mfx0abcd-q9z8"]
        )
        .toMatchObject({ sport: "swim", durationMin: 40, distanceM: 1500 });
      await expect
        .poll(async () => (await held("shoes")).peg)
        .toMatchObject({ role: "race", totalKm: 210 });
      for (const key of Object.keys(PHONE_A))
        await expect
          .poll(() => storage(a, user.uid, key), { message: key })
          .toBeNull();

      // ── B is a new phone: all four are there.
      const b = await open();
      await signInAsTestUser(b, creds);
      await b.goto("/Maiin/empty-workout");
      await b.getByRole("button", { name: "Add Zercher Hold" }).click();
      // Known as a barbell lift, with last time's weights to use.
      await expect(b.getByText(/a side/).first()).toBeVisible();
      await expect(
        b.getByRole("button", { name: /^Last time 62\.5 × 8/ }).first()
      ).toBeVisible();
      await b.goto("/Maiin/settings/shoes");
      await expect(
        b
          .getByRole("group", { name: "Rotation role for Pegasus 41" })
          .getByRole("button", { name: /^Race/ })
      ).toHaveAttribute("aria-pressed", "true");
      await openIntervals(b);
      await expect(
        b.getByRole("button", { name: "Track 12 × 400", exact: true })
      ).toBeVisible();
      await b.goto("/Maiin/program");
      await b.getByRole("button", { name: "Quick start" }).first().click();
      await b.getByRole("button", { name: /^Cross-training/ }).click();
      await expect(
        b.getByRole("button", { name: /^Delete Swim.* session/ })
      ).toBeVisible();

      // ── A loses its signal and changes the exercise B deletes meanwhile.
      await a.goto("/Maiin/empty-workout");
      await signal(a, false);
      await a.reload();
      await a.getByRole("button", { name: "Add exercise" }).first().click();
      await a.getByLabel("Search exercises").fill("Band Drag");
      await a.getByRole("button", { name: "Band Drag details" }).click();
      await a.getByRole("button", { name: "Edit custom exercise" }).click();
      await a.getByLabel("Exercise name").fill("Band Drag Wide");
      await a.getByRole("button", { name: "Save changes" }).click();
      await a.getByLabel("Search exercises").fill("Band Drag Wide");
      await expect(
        a.getByRole("button", { name: "Band Drag Wide details" })
      ).toBeVisible();
      expect((await held("customExercises"))[BAND].name).toBe("Band Drag");

      await customExercise(b, "Band Drag");
      await b.getByRole("button", { name: "Delete custom exercise" }).click();
      await b.getByRole("button", { name: "Remove", exact: true }).click();
      await expect
        .poll(async () => Object.keys((await held("customExercises"))[BAND]))
        .toEqual(["deletedAt"]);
      await openIntervals(b);
      await b
        .getByRole("button", { name: "Delete saved workout Track 12 × 400" })
        .click();
      await expect
        .poll(async () =>
          Object.keys((await held("customIntervals"))["iv-mfx0abcd-x1y2"])
        )
        .toEqual(["deletedAt"]);

      // ── Back online: A's late change is refused, and both stay gone.
      await signal(a, true);
      await expect
        .poll(() => storage(a, user.uid, "tropos.list.customExercises"), {
          timeout: 60_000,
        })
        .not.toContain("Band Drag");
      await a.reload();
      await a.getByRole("button", { name: "Add exercise" }).first().click();
      await a.getByLabel("Search exercises").fill("Band Drag");
      await expect(
        a.getByRole("button", { name: /^Create “Band Drag”/ })
      ).toBeVisible();
      await expect(
        a.getByRole("button", { name: /^Band Drag.* details$/ })
      ).toHaveCount(0);
      await openIntervals(a);
      await expect(
        a.getByRole("button", { name: "Save current" })
      ).toBeVisible();
      await expect(
        a.getByRole("button", { name: "Track 12 × 400", exact: true })
      ).toHaveCount(0);
      expect(Object.keys((await held("customExercises"))[BAND])).toEqual([
        "deletedAt",
      ]);

      // ── C was away since before the change: it has the deleted exercise,
      //    one of its own, and other ideas about the shoes.
      const c = await open({
        "tropos.lifting.customExercises": [
          exercise(BAND, "Band Drag", "Machine"),
          exercise(SLED, "Sled Drag", "Machine"),
        ],
        "tropos.running.shoeRoles": { peg: "daily", gone: "trail" },
      });
      await signInAsTestUser(c, creds);
      await expect
        .poll(async () => Object.keys(await held("customExercises")).sort())
        .toEqual([BAND, BAR, SLED].sort());
      expect(Object.keys((await held("customExercises"))[BAND])).toEqual([
        "deletedAt",
      ]);
      await expect
        .poll(() => storage(c, user.uid, "tropos.running.shoeRoles"))
        .toBeNull();
      expect((await held("shoes")).peg.role).toBe("race");
      expect(Object.keys(await held("shoes"))).toEqual(["peg"]);
      await openPicker(c);
      await c.getByLabel("Search exercises").fill("Drag");
      await expect(
        c.getByRole("button", { name: "Sled Drag details" })
      ).toBeVisible();
      await expect(
        c.getByRole("button", { name: "Band Drag details" })
      ).toHaveCount(0);

      // And A has C's.
      await openPicker(a);
      await a.getByLabel("Search exercises").fill("Drag");
      await expect(
        a.getByRole("button", { name: "Sled Drag details" })
      ).toBeVisible();
    } finally {
      for (const context of opened) await context.close();
      await db.recursiveDelete(me);
      await auth.deleteUser(user.uid);
    }
  });
});
